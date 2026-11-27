/**
 * <shu-post-timeline>: a social timeline of posts, newest first, as a tree of replies or flat. Each post shows its author, the origin that
 * serves the author, its group, its time, its text, its access level, its replies and its tallies. A reader reacts to a post, undoes
 * their own reaction, reacts with an emoji, and replies, each through the step its timeline names. The view reads the first page again
 * after each call, and reads older pages before the last post shown.
 */
import { html, css, type TemplateResult } from "lit";
import { z } from "zod";
import { PostTimelineSchema, type TPostTally, type TPostTimeline, type TPostTimelineEntry } from "../../domains/post-timeline.js";
import { SHU_TAG } from "../../domains/elements.js";
import { SHU_TEST_IDS } from "../../domains/test-ids.js";
import type { TPageRefusal } from "../domains/refusal.js";
import type { TLink } from "../domains/links.js";
import { defineElement } from "../controllers/element-controller.js";
import { followLink } from "../controllers/read-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import { refusalOf } from "../derivations/refusal.js";
import { formatInstant, readerZone } from "../derivations/time-format.js";
import type { TReplyBranch } from "../derivations/reply-tree.js";
import {
	olderAppended,
	pageLink,
	readingOf,
	replyLink,
	shownTallies,
	tallyLink,
	timelineCollection,
	timelineFlat,
	timelineTree,
	postHeaderOf,
	type TTimelineReading,
} from "../derivations/post-timeline.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { shuBaseStyles, shuSegmentedStyles } from "./styles.js";
import { threadStyles } from "./thread-styles.js";
import { originLink, recordRef } from "./shu-ref.js";
import { loadRenders, refusalTpl } from "./load-renders.js";
import { emptyState, readAgainControl } from "./empty-state.js";
import "./shu-field.js";

const IDS = SHU_TEST_IDS.POST_TIMELINE;

/** What the reads of the timeline state to the conduit's reports. */
const WHY = "the posts of the timeline";

/** The ways the timeline lays out its posts: a tree of replies, or flat in the order of time. */
const MODE = { tree: "tree", flat: "flat" } as const;
const POST_TIMELINE_MODES = [MODE.tree, MODE.flat] as const;
const MODE_LABEL: Record<(typeof POST_TIMELINE_MODES)[number], string> = { tree: "Tree", flat: "Flat" };

const PostTimelineStateSchema = z.object({ mode: z.enum(POST_TIMELINE_MODES) });

/** The text field of the reply form and of the emoji form. */
const FORM_TEXT = "text";

export class ShuPostTimeline extends ShuElement<typeof PostTimelineStateSchema> {
	static persistFields = ["mode"] as const;

	static styles = [
		shuBaseStyles,
		shuSegmentedStyles,
		threadStyles,
		css`
			:host { display: flex; flex-direction: column; height: 100%; overflow: hidden; font-family: var(--shu-font-family); font-size: var(--shu-font-md); }
			.text { margin-top: var(--shu-space-1); white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
			.actions { display: flex; flex-wrap: wrap; gap: var(--shu-space-3); align-items: center; margin-top: var(--shu-space-2); font-size: var(--shu-font-sm); color: var(--shu-fg-muted); }
			.actions form { display: inline-flex; gap: var(--shu-space-1); align-items: center; }
			.actions input { width: 3em; font: inherit; }
			button.plain { padding: 1px var(--shu-space-3); border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); cursor: pointer; font: inherit;
				font-size: var(--shu-font-sm); background: var(--shu-bg); color: var(--shu-fg); }
			.reply-form { display: flex; gap: var(--shu-space-2); align-items: flex-end; margin-top: var(--shu-space-2); }
			.reply-form shu-field { flex: 1; }
			.reply-form textarea { flex: 1; min-height: 3em; font: inherit; }
			.older { display: block; margin: var(--shu-space-2) auto; }
			.failure { padding: var(--shu-space-2) var(--shu-space-4); user-select: text; }
		`,
	];

	/** The timeline the view shows: the page it was given, or its first page read again. */
	readonly #timeline = new LoadController<TPostTimeline>(this, () => followLink(pageLink(this.reading(), undefined), WHY, PostTimelineSchema));

	/** How the view reads pages, from the timeline it was given. */
	#reading: TTimelineReading | undefined;
	/** The refusal of the last call, where it was refused. */
	#failure: TPageRefusal | undefined;
	/** The post whose reply form is open, where one is. */
	#replying: string | undefined;

	constructor() {
		super(PostTimelineStateSchema, { mode: MODE.tree });
	}

	/** The timeline as an ordered collection of the posts it shows. */
	summarizeForContext(): TLinkedData | null {
		const page = this.#timeline.page;
		return page === undefined ? null : timelineCollection(page.entries);
	}

	/** Shows the page of the timeline a column pane gives, as a step's products open the view in a column. */
	set products(products: Record<string, unknown>) {
		this.openProducts(products);
	}

	/** Shows a page of the timeline a step returned, as a product view gives it. A page of another shape is shown as its refusal. */
	openProducts(products: Record<string, unknown>): void {
		try {
			const timeline = this.productsAs(PostTimelineSchema, products);
			this.#reading = readingOf(timeline);
			this.#failure = undefined;
			this.#timeline.hold(timeline);
		} catch (err) {
			this.fail(refusalOf(err));
		}
	}

	private reading(): TTimelineReading {
		if (this.#reading === undefined) throw new Error(`<${SHU_TAG.POST_TIMELINE}> reads its pages by the controls of a timeline it is given, and wasn't given one`);
		return this.#reading;
	}

	private fail(refusal: TPageRefusal): void {
		this.#failure = refusal;
		this.requestUpdate();
	}

	/** Reads the first page, or the page before `before`, which it appends to the posts shown. */
	private async readPage(before: string | undefined): Promise<void> {
		const read = await followLink(pageLink(this.reading(), before), WHY, PostTimelineSchema);
		if (!read.ok) return this.fail(read.refusal);
		this.#failure = undefined;
		const shown = this.#timeline.page;
		this.#timeline.hold(before === undefined || shown === undefined ? read.value : olderAppended(shown, read.value));
	}

	/** Follows `link`, and reads the first page again once the call succeeds. */
	private async follow(link: TLink, why: string): Promise<void> {
		const done = await followLink(link, why, z.unknown());
		if (!done.ok) return this.fail(done.refusal);
		this.#replying = undefined;
		await this.readPage(undefined);
	}

	private onMode = (mode: (typeof POST_TIMELINE_MODES)[number]) => (): void => this.setState({ mode });

	private onTally = (entry: TPostTimelineEntry, tally: TPostTally) => (): void =>
		void this.follow(tallyLink(this.reading().controls, entry, tally), `${tally.mine === undefined ? "react with" : "undo"} ${tally.label} on ${entry.id}`);

	/** The text a form's field holds, trimmed, and the form cleared. */
	private formText(e: SubmitEvent): string {
		e.preventDefault();
		const form = e.currentTarget as HTMLFormElement;
		const text = new FormData(form).get(FORM_TEXT);
		if (typeof text !== "string") throw new Error(`<${SHU_TAG.POST_TIMELINE}>'s form doesn't hold its text field, ${FORM_TEXT}`);
		form.reset();
		return text.trim();
	}

	private onEmoji =
		(entry: TPostTimelineEntry) =>
		(e: SubmitEvent): void => {
			const kind = this.formText(e);
			if (kind) void this.follow(tallyLink(this.reading().controls, entry, { kind }), `react with ${kind} on ${entry.id}`);
		};

	private onReply =
		(entry: TPostTimelineEntry) =>
		(e: SubmitEvent): void => {
			const prompt = this.formText(e);
			if (prompt) void this.follow(replyLink(this.reading().controls, entry, prompt), `reply to ${entry.id}`);
		};

	private onReplyOpen = (entry: TPostTimelineEntry) => (): void => {
		this.#replying = this.#replying === entry.id ? undefined : entry.id;
		this.requestUpdate();
	};

	render(): TemplateResult {
		return html`<div class="root" data-testid=${IDS.ROOT}>
			${this.#timeline.render({ ...loadRenders(html`Reading the timeline`, this.#timeline), completed: (timeline) => this.timelineTpl(timeline) })}
			${this.#failure === undefined ? "" : html`<div class="failure" data-testid=${IDS.FAILURE}>${refusalTpl(this.#failure, { run: () => this.readPage(undefined) })}</div>`}
		</div>`;
	}

	private timelineTpl(timeline: TPostTimeline): TemplateResult {
		const { mode } = this.state;
		const branches = mode === MODE.tree ? timelineTree(timeline.entries) : timelineFlat(timeline.entries);
		return html`
			<div class="toolbar">
				<span class="group" role="group" aria-label="Layout">
					${POST_TIMELINE_MODES.map((shown) => html`<button type="button" data-testid=${IDS.MODE} data-mode=${shown} aria-pressed=${mode === shown} @click=${this.onMode(shown)}>${MODE_LABEL[shown]}</button>`)}
				</span>
				<span class="count">${timeline.entries.length} posts</span>
			</div>
			<div class="thread-list">
				${timeline.entries.length === 0 ? emptyState({ message: "The timeline doesn't hold a post.", next: readAgainControl(() => void this.readPage(undefined)) }) : this.branchesTpl(branches)}
				${timeline.before === undefined ? "" : html`<button type="button" class="plain older" data-testid=${IDS.OLDER} @click=${() => void this.readPage(timeline.before)}>Older</button>`}
			</div>
		`;
	}

	/** The posts of `branches`, each with its replies indented under it. An author opens its record where the post names its record type. */
	private branchesTpl(branches: TReplyBranch<TPostTimelineEntry>[]): TemplateResult {
		return html`${branches.map(({ item, replies }) => html`${this.entryTpl(item)}${replies.length > 0 ? html`<div class="indent">${this.branchesTpl(replies)}</div>` : ""}`)}`;
	}

	private entryTpl(entry: TPostTimelineEntry): TemplateResult {
		const { id, author, published, updated, text, replies, replyTo } = entry;
		const header = postHeaderOf(entry);
		const authorTpl = header.author === undefined ? author.name : recordRef(header.author, author.name, IDS.AUTHOR);
		return html`<article class="thread-card" data-testid=${IDS.ENTRY} data-id=${id}>
			<div class="meta">
				<span class="sender">${authorTpl}</span>
				<span class="origin">${originLink(author.origin)}</span>
				${header.group === undefined ? "" : html`<span class="group-name">in ${recordRef(header.group.address, header.group.name)}</span>`}
				<span title=${published}>${recordRef(header.post, formatInstant(published, new Date(), readerZone()))}</span>
				${updated === undefined ? "" : html`<span class="edited" title=${updated}>edited</span>`}
				<span class="type-badge">${header.level}</span>
			</div>
			<div class="text">${text}</div>
			<div class="actions">
				<span>${replies === 1 ? "1 reply" : `${replies} replies`}</span>
				<span class="group" role="group" aria-label="Reactions">
					${shownTallies(entry.tallies).map(
						(tally) =>
							html`<button type="button" data-testid=${IDS.TALLY} data-kind=${tally.kind} aria-pressed=${tally.mine !== undefined} @click=${this.onTally(entry, tally)}>${tally.label} ${tally.count}</button>`,
					)}
				</span>
				<form @submit=${this.onEmoji(entry)}>
					<shu-field label="emoji"><input name=${FORM_TEXT} data-testid=${IDS.EMOJI} autocomplete="off" /></shu-field>
					<button type="submit" class="plain" data-testid=${IDS.EMOJI_SEND}>React</button>
				</form>
				${replyTo === undefined ? "" : html`<button type="button" class="plain" data-testid=${IDS.REPLY} aria-expanded=${this.#replying === id} @click=${this.onReplyOpen(entry)}>Reply</button>`}
			</div>
			${
				this.#replying === id
					? html`<form class="reply-form" @submit=${this.onReply(entry)}>
						<shu-field label="reply"><textarea name=${FORM_TEXT} data-testid=${IDS.REPLY_TEXT}></textarea></shu-field>
						<button type="submit" class="plain" data-testid=${IDS.REPLY_SEND}>Send</button>
					</form>`
					: ""
			}
		</article>`;
	}
}

defineElement(SHU_TAG.POST_TIMELINE, ShuPostTimeline);
