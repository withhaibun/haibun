import { refusalTpl } from "../../components/load-renders.js";
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import { PageRefusalSchema } from "../../domains/refusal.js";
import { pageConcern, SHU_CONCERNS, type TPageConcern } from "../../../domains/concern-targets.js";
import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { disclosure, SHU_METADATA_CSS } from "../../components/styles.js";
import { property } from "lit/decorators.js";
import { guard } from "lit/directives/guard.js";
import * as z from "zod";
import { refContext } from "../../controllers/catalog-controller.js";
import { ShuElement, type TLinkedData } from "../../components/shu-element.js";
import { waitingStagesTpl } from "../../components/empty-state.js";
import { STAGE_STATUS, type TStage, type TStageStatus } from "../../domains/stage.js";
import { inTurn } from "../../derivations/stages.js";
import { dispatchSubjectEvent } from "../../controllers/subject-controller.js";
import { SCOPE } from "../../domains/current-subject.js";
import { allowedBySaid, deniedSaid, needsPermissionSaid, SHU_ATTR, SHU_TAG, ChatRoleSchema, type TChatRole } from "../../../domains/elements.js";
import { defineElement } from "../../controllers/element-controller.js";
import { MarkdownRendererController } from "../../controllers/markdown-renderer-controller.js";
import { labelOf, paneHref } from "../../derivations/pane-kinds.js";
import { deepLinkOf } from "../../controllers/pane-controller.js";
import { ShownLinksController } from "../../controllers/shown-link-controller.js";
import { recordSaid } from "../../derivations/record-said.js";
import { authorityLinkTpl } from "../../components/authority-link.js";
import { linkTpl } from "../../components/ref-navigation.js";
import { actionRef, patternRef, recordRef, relationRef, stepRef } from "../../components/shu-ref.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { PHRASE, type TPhraseKey } from "../../../domains/guide.js";
import { phraseTpl } from "../../components/phrase.js";
import { pageKey } from "../../controllers/authority-controller.js";
import { joined } from "../../components/joined.js";
import { IndividualAddressSchema, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { LinkRelations, principalAddress } from "@haibun/core/lib/domains/resources.js";
import { CalledSchema, NotAllowableSchema, type TCalled, type TNotAllowable } from "@haibun/core/lib/domains/called.js";
import { STATUS } from "@haibun/core/lib/domains/protocol.js";
import { StepMethodSchema, type TStepMethod } from "@haibun/core/lib/steps/domains/step-method.js";
import { BundleSchema, ChatMessageViewSchema, type TBundle, type TTurnPart } from "../../../domains/schemas.js";
import { grantRef } from "./shu-permission-request.js";
import { ChatStatusSchema, UNVERIFIED_TURN } from "@haibun/core/lib/conversation/domains/turn-status.js";
import { safeHTML } from "../../derivations/safe-html.js";
import type { TCopied } from "../../ports.js";
import { jsonTpl } from "../../components/json-disclosure.js";
import { readerZone } from "../../derivations/time-format.js";
import { callSaid, callSymbol, promptSaid } from "../derivations/turn-calls.js";
import { SHU_SYMBOLS } from "../../../domains/symbols.js";

/** Styles for a light-DOM chat message, exported for the shadow scope that hosts the activity history: the message
 *  renders in light DOM, so the scope that contains it declares the rules. */
// The message the reader is on: the same mark a page gives the current item of any list.
// The records the question carries and the turn it replies to stand on one line, each a link.
// What the turn was made of, the context it sent, the calls it made and its authority, stand as disclosures on one line. Each has its own
// column, which it keeps whether or not the others are there, so a part that arrives while a reply streams moves none. At most one is open, and
// what it holds takes the whole width below them.
// X-DECISION: the parts are the browser's disclosures in one named group (HTML, the `name` attribute of `details`:
// https://html.spec.whatwg.org/multipage/interactive-elements.html#attr-details-name), which assistive technology reads as disclosures of which
// one is open at a time, and not a tab list. The tabs pattern of the WAI-ARIA Authoring Practices (https://www.w3.org/WAI/ARIA/apg/patterns/tabs/)
// always shows one panel and needs the roles `tablist`, `tab` and `tabpanel` with arrow keys handled in script, and HTML has no element that
// states them. Every part of a message is closed until its reader opens one, which a disclosure states and a tab list can't. The browser
// provides the roles, the open state, the exclusivity and the keys (Tab to a part's line, Enter or Space to open and close it).
/** The label of the control that opens another branch from a turn, which states how many other branches continue from it. */
export const otherBranchesSaid = (count: number): string => (count === 1 ? "another branch continues from here" : `${count} other branches continue from here`);

export const chatMessageStyles = css`
	shu-chat-message { display: block; }
	shu-chat-message .msg { cursor: pointer; }
	shu-chat-message[aria-current="true"] .msg { outline: 1px solid var(--shu-accent); outline-offset: 2px; border-radius: var(--shu-radius); }
	shu-chat-message .msg { display: grid; grid-template-columns: var(--shu-control-target) minmax(0, 1fr); column-gap: var(--shu-space-2); padding-inline: var(--shu-space-2); }
	shu-chat-message .msg-label {
		${unsafeCSS(SHU_METADATA_CSS)}
		display: flex; flex-direction: column; align-items: center; gap: var(--shu-space-2);
		padding-block: var(--shu-space-3); user-select: text;
	}
	shu-chat-message[data-role="user"] { background: var(--shu-bg-elevated); border-top: var(--shu-border-w) solid var(--shu-border); }
	shu-chat-message[data-role="llm"] { background: var(--shu-bg-soft); }
	shu-chat-message .msg-content { display: flex; flex-direction: column; gap: var(--shu-space-2); min-width: 0; padding-block: var(--shu-space-3); }
	shu-chat-message .turn-decisions { list-style: none; margin: 0; padding: 0; }
	shu-chat-message .chat-prompt { font-weight: 600; white-space: pre-wrap; }
	shu-chat-message .chat-meta { display: flex; flex-wrap: wrap; gap: var(--shu-space-1) var(--shu-space-4); ${unsafeCSS(SHU_METADATA_CSS)} }
	shu-chat-message .chat-meta > span { display: flex; flex-wrap: wrap; gap: var(--shu-space-2); }
	shu-chat-message .chat-text { font-size: inherit; overflow-wrap: break-word; word-break: break-word; }
	shu-chat-message .chat-text > :first-child { margin-top: 0; }
	shu-chat-message .chat-text > :last-child { margin-bottom: 0; }
	shu-chat-message .chat-text p { margin: var(--shu-space-2) 0; }
	shu-chat-message .chat-text ul, shu-chat-message .chat-text ol { margin: var(--shu-space-2) 0; padding-left: var(--shu-space-6); }
	shu-chat-message .chat-text code, shu-chat-message .chat-text pre {
		background: var(--shu-bg-input); padding: var(--shu-space-1) var(--shu-space-2);
		border-radius: var(--shu-radius); font-size: inherit;
	}
	shu-chat-message .chat-text pre { padding: var(--shu-space-2) var(--shu-space-3); overflow-x: auto; }
	shu-chat-message .chat-stopped { color: var(--shu-fg-muted); font-size: inherit; white-space: pre-wrap; }
	shu-chat-message .shu-disclosure ol { ${unsafeCSS(SHU_METADATA_CSS)} margin: var(--shu-space-2) 0 0; padding-inline-start: var(--shu-space-5); }
	shu-chat-message .turn-parts { display: grid; grid-template-columns: repeat(var(--turn-parts), minmax(0, 1fr)); column-gap: var(--shu-space-3); }
	shu-chat-message .turn-parts > .shu-disclosure { display: contents; }
	shu-chat-message .turn-parts > .turn-part-absent { grid-row: 1; }
	shu-chat-message .turn-parts > .shu-disclosure > summary { grid-row: 1; border-bottom: calc(2 * var(--shu-border-w)) solid var(--shu-border); }
	shu-chat-message .turn-parts > .shu-disclosure[open] > summary { border-bottom-color: var(--shu-accent); color: var(--shu-fg); }
	shu-chat-message .turn-parts > .shu-disclosure::details-content { grid-row: 2; grid-column: 1 / -1; min-width: 0; }
	/* A closed part's content box would otherwise stretch over the open one and take its presses. */
	shu-chat-message .turn-parts > .shu-disclosure:not([open])::details-content { display: none; }
	shu-chat-message .shu-disclosure li { white-space: pre-wrap; overflow-wrap: anywhere; }
`;

/** One half of a conversation turn. `turn` names the turn by its question's record. `id` is the keyed-render identity (never reused). The wait, the status and the error are of a response alone. */
export const ChatMessageSchema = z.object({
	id: z.string(),
	role: ChatRoleSchema,
	text: z.string(),
	status: ChatStatusSchema.optional(),
	turn: z.string().optional(),
	/** What the turn is doing now, in the words it reports; unset for a turn that isn't under way. */
	doing: z.string().optional(),
	/** The lines of what the turn sent: its model and window, the records it carried and the context it read. */
	context: z.array(z.string()),
	/** The calls the turn made, each with the record of the call. */
	calls: z.array(CalledSchema),
	/** Each step the turn needed its reader's permission for, with the actions it requires, the steps whose calls were refused for want of it, whether the reader decided, the permission they gave, which a declined one lacks, and why they can't allow it, where they can't. */
	needed: z.array(
		z.object({
			step: StepMethodSchema,
			actions: z.array(ActionSchema),
			calledBy: z.array(StepMethodSchema),
			decided: z.boolean(),
			grant: IndividualAddressSchema.optional(),
			notAllowable: NotAllowableSchema.optional(),
		}),
	),
	/** Why the turn failed or stopped; unset for a turn that hasn't failed. */
	error: z.string().optional(),
	/** The refusal that ended the turn, with its cause and its remedy, where the page holds it. */
	refusal: PageRefusalSchema.optional(),
	/** The handles the response states that the context its turn was sent doesn't hold; unset where the turn is verified. */
	unverified: z.array(z.string()).optional(),
	/** The id of the note actuality recorded for this message. Selecting the message selects that note. */
	recordId: z.string().optional(),
	/** The type of the records actuality records the conversation's messages as, which the transcript states. */
	recordType: z.string(),
	/** The context the turn carried, which selecting the message makes active again. */
	bundle: BundleSchema,
	/** The question record of the turn this message's turn replies to; unset for the turn that starts a session. */
	inReplyTo: z.string().optional(),
	/** Where another branch of the conversation leaves the branch shown at this reply: that branch's latest message, and
	 *  how many branches leave here. Set by the transcript for the message it shows. */
	otherBranch: z.object({ recordId: z.string(), turn: z.string(), bundle: BundleSchema, count: z.number().int().min(1) }).optional(),
});
export type TChatMessage = z.infer<typeof ChatMessageSchema>;

/** The label of what an agent may do: in its settings for the next turns, and in a message for the turn it responds in. */
export const AUTHORITY_LABEL = "Authority";

/** What the page calls the permissions of its own key where a step needs one that they don't include. */
export const OWN_PERMISSIONS_SAID = "the permissions here";

/** A step a turn needed, as its message holds it. */
type TDecision = TChatMessage["needed"][number];
/** The phrase of the guide that explains why the reader can't allow a step, by the reason. */
const NOT_ALLOWABLE_PHRASE = { lacks: "notAllowable", unread: "unreadInTurn" } as const satisfies Record<TNotAllowable["because"], TPhraseKey>;
/** What a turn states first of a step that its reader can't allow. */
export const notAllowableHereSaid = (step: string, { because }: Pick<TNotAllowable, "because">): string => `${step} ${PHRASE[NOT_ALLOWABLE_PHRASE[because]].said}`;
/** What a turn's reader decided of a step it needed: that it's allowed, that they declined it, that it still needs permission, or that it isn't theirs to decide. */
const decisionSaid = ({ step, decided, grant, notAllowable }: TDecision): string =>
	notAllowable !== undefined ? notAllowableHereSaid(step, notAllowable) : (grant !== undefined ? allowedBySaid : decided ? deniedSaid : needsPermissionSaid)(step);
/** Where a call stands that was refused for want of a permission, by what its reader decided: it waits, the agent makes it again, or it isn't made. */
const decisionStatus = ({ decided, grant, notAllowable }: TDecision): TStageStatus =>
	grant !== undefined ? STAGE_STATUS.completed : decided || notAllowable !== undefined ? STAGE_STATUS.failed : STAGE_STATUS.pending;
/** The line of a step a turn needed: what its reader decided, as the link to the permission where there is one, with how many calls used it, or as the step with the actions it requires. */
const decisionTpl = (decision: TDecision, used: number): TemplateResult =>
	decision.notAllowable !== undefined ? notAllowableTpl(decision.step, decision.notAllowable) : decidedTpl(decision, used);
/** The line of a step that the reader can't allow, each part of the reason a link: the step, the paragraph of the guide on the rule, each action that is missing, and the graph of where the permissions here come from. */
function notAllowableTpl(step: TStepMethod, notAllowable: TNotAllowable): TemplateResult {
	const key = pageKey();
	const own = key === undefined ? undefined : authorityLinkTpl("key", principalAddress(key), { said: OWN_PERMISSIONS_SAID });
	return html`<li data-concern=${SHU_CONCERNS["turn-decision"]} data-concern-key=${step}>${stepRef(step)} ${phraseTpl(NOT_ALLOWABLE_PHRASE[notAllowable.because])}${
		notAllowable.because === "lacks"
			? html`. It requires ${joined(notAllowable.actions.map((action) => actionRef(action)))}, which ${own ?? OWN_PERMISSIONS_SAID} don't include.`
			: "."
	}</li>`;
}
const decidedTpl = (decision: TDecision, used: number): TemplateResult =>
	html`<li data-concern=${SHU_CONCERNS["turn-decision"]} data-concern-key=${decision.step}>${
		decision.grant === undefined
			? html`${stepRef(decision.step, decisionSaid(decision))}, which requires ${joined(decision.actions.map((action) => actionRef(action)))}`
			: html`${grantRef(decision.grant, decisionSaid(decision))}${used === 0 ? nothing : `, used for ${used === 1 ? "1 call" : `${used} calls`}`} ${authorityLinkTpl("turn", decision.grant)}`
	}</li>`;
/** Whether nothing is left for the reader to decide of a step: they decided, or it isn't theirs to. */
const settled = ({ decided, notAllowable }: TDecision): boolean => decided || notAllowable !== undefined;
/** What the link to a grant states of the calls of a turn that ran under it. */
export const grantUsedSaid = (calls: number): string => (calls === 1 ? "permission for 1 call" : `permission for ${calls} calls`);

/** What the message of each role is, which names the link to its record. */
const ROLE_SAID: Record<TChatRole, string> = { user: SHU_SYMBOLS.reader.label, llm: "response" };

/** The controls inside a message that act for themselves: a link, a reference, a button, a disclosure's summary and a field. */
const NESTED_CONTROLS = "a, button, shu-ref, summary, input, textarea, select";

// U-DECISION: a message activates from the keyboard as from a press, and a press or a key on a control inside it (a reference, a
// disclosure) acts for that control alone, so a nested link doesn't activate the message as well.
/** Whether `e` reached the message through a control inside it, which acts for itself. */
function activatesNested(e: Event): boolean {
	const container = e.currentTarget;
	for (const target of e.composedPath()) {
		if (target === container) return false;
		if (target instanceof Element && target.matches(NESTED_CONTROLS)) return true;
	}
	return false;
}

/** Activate a record of the conversation in the actions bar's scope, with the bundle that its turn carried. */
function activateRecord(label: string, id: string, turn: string, bundle: TBundle): void {
	dispatchSubjectEvent({ type: "activate", scope: SCOPE.actionsBar, entry: { record: { id, label }, turn, bundle } });
}

/** The remedy of a turn that failed and states no refusal, as a turn read from its record does. */
const SEND_AGAIN = instructed("send the question again");

export class ShuChatMessage extends ShuElement<typeof ChatMessageViewSchema> {
	static override persistFields = ["openPart"];

	protected override get persistKey(): string | null {
		return this.message?.turn === undefined ? null : JSON.stringify([this.message.recordType, this.message.id]);
	}

	/** The markdown renderer the message renders its text with; the text reads as it is until it loads. */
	readonly #markdown = new MarkdownRendererController(this);
	/** The addresses steps returned for views, which a call of the turn offers as a link. */
	readonly #shownLinks = new ShownLinksController(this);

	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	override copied(): Promise<TCopied | null> {
		return Promise.resolve(this.message === undefined ? null : { text: this.message.text });
	}

	protected override get copyable(): boolean {
		return this.message !== undefined;
	}

	/** The message this element shows. The history sets it before the element renders. */
	@property({ attribute: false }) accessor message: TChatMessage | undefined;

	/** The turn of the message this element shows, by its question's record, which a badge inside the message discusses as a reply to. */
	get turn(): string | undefined {
		return this.message?.turn;
	}

	/** The message set on this element. An element rendered without one is a fault in the view that renders it. */
	private get shown(): TChatMessage {
		if (this.message === undefined) throw new Error(`<${SHU_TAG.CHAT_MESSAGE}> rendered without a message. Set its message property where the history renders it.`);
		return this.message;
	}

	constructor() {
		super(ChatMessageViewSchema, { openPart: "" });
	}

	/** One part of the response as a disclosure of the message's group: opening it closes the one open before. */
	private turnPart(part: Exclude<TTurnPart, "">, name: string, inner: TemplateResult, options: { count: number; latest: string; concern: TPageConcern }): TemplateResult {
		return disclosure(name, inner, this.state.openPart === part, {
			...options,
			group: `turn-part:${this.shown.id}`,
			onToggle: (open) => {
				if (open) this.setState({ openPart: part });
				else if (this.state.openPart === part) this.setState({ openPart: "" });
			},
		});
	}

	/** Light DOM: parent column selectors must reach this element's children. */
	createRenderRoot(): HTMLElement {
		return this;
	}

	/** Follow the other branch that leaves at this reply: its latest message becomes the conversation's active note,
	 *  and the transcript shows that branch. */
	private onOtherBranch = (e: Event): void => {
		e.stopPropagation(); // the click is on the control, not a selection of this message
		const other = this.shown.otherBranch;
		if (!other) return;
		activateRecord(this.shown.recordType, other.recordId, other.turn, other.bundle);
	};

	/** Activate the note this message was recorded as, with the bundle that its turn carried, in the actions bar's
	 *  scope. The graph follows that note, and the next question replies to its turn. A message without a recorded
	 *  note doesn't activate a note. */
	private onSelect = (e: Event): void => {
		if (activatesNested(e)) return;
		const m = this.shown;
		if (!m.recordId || !m.turn) return;
		activateRecord(m.recordType, m.recordId, m.turn, m.bundle);
	};

	/** Enter or Space on the message activates it, as a click does. */
	private onKeydown = (e: KeyboardEvent): void => {
		if (e.key !== "Enter" && e.key !== " ") return;
		if (activatesNested(e)) return;
		e.preventDefault();
		this.onSelect(e);
	};

	/** `glyph` as the link to the note this message was recorded as, or alone before it is recorded. */
	private recordLink(glyph: string): TemplateResult | string {
		const { recordId: id, recordType: persistedAs, role } = this.shown;
		if (!id) return glyph;
		return linkTpl(paneHref({ paneType: "entity", persistedAs, id }), glyph, {
			concern: pageConcern("chat-record"),
			label: `${ROLE_SAID[role]}: ${recordSaid({ persistedAs, id })}`,
		});
	}

	/** The link to the view a call's step returned an address for, by the view's title, or nothing where the step returned none. A press follows it as
	 *  any link to a pane, whether the page followed the address as the step ended or left its view where its reader had it. */
	private shownTemplate(recordId: string): TemplateResult | typeof nothing {
		const href = this.#shownLinks.of(recordId);
		const pane = href === undefined ? null : deepLinkOf(href)?.pane;
		return href === undefined || pane == null ? nothing : linkTpl(href, labelOf(pane), { concern: pageConcern("chat-call-shows") });
	}

	/** One call of the turn: the step it called or the request it sent its model, each linked to its record and to the agent that performed
	 *  it. A request states the tokens its prompt took and the shape of what it posted. */
	private callTemplate(call: TCalled): TemplateResult {
		const { name, record, performer, request } = call;
		const said = `${callSymbol(call).glyph} ${name}`;
		const by = recordRef(performer, undefined, pageConcern("chat-call-performer"));
		if (request === undefined)
			return html`<li>${stepRef(StepMethodSchema.parse(name), said, pageConcern("chat-call-step", name))} ${recordRef(record, "call record")} ${by} ${this.shownTemplate(record.id)}</li>`;
		return html`<li data-concern=${SHU_CONCERNS["chat-call-request"]}>${said} ${recordRef(record)} ${by} ${promptSaid(request, readerZone().locale) ?? ""}${jsonTpl(JSON.parse(request.shape), "posted", false)}</li>`;
	}

	/** What the reader decided of each step the turn needed, in the open, since it is what they did in the turn. */
	// U-DECISION: a step they haven't decided is stated by the card that asks for it and, once its turn has ended, with the turn's authority.
	private decisionsTemplate(): TemplateResult | typeof nothing {
		const used = this.grantsUsed();
		const decided = this.shown.needed.filter(settled);
		if (decided.length === 0) return nothing;
		return html`<ul class="turn-decisions">${decided.map((each) => decisionTpl(each, used.find(({ grant }) => grant.id === each.grant?.id)?.calls ?? 0))}</ul>`;
	}

	/** What the turn was made of, each part on a line that states the latest of what it holds: the context it sent, the calls it made and
	 *  its authority: each permission its calls ran under that the reader gave before it, and each step that still needs one. They read before the response, since a reader weighing the response reads them first. */
	private partsTemplate(): TemplateResult | string {
		const m = this.shown;
		const renderer = this.#markdown.renderer;
		const sent = m.context.at(-1);
		const called = m.calls.at(-1);
		// What the reader decided in the turn stands in the open, so it isn't repeated here.
		const grants = this.grantsUsed().filter(({ grant }) => !m.needed.some((each) => each.grant?.id === grant.id));
		const decisions = m.needed.filter((each) => !settled(each));
		const under = grants.at(-1);
		const decided = decisions.at(-1);
		const latest = decided === undefined ? under && grantUsedSaid(under.calls) : decisionSaid(decided);
		const parts = [
			sent !== undefined &&
				this.turnPart(
					"context",
					"Context",
					html`<ol>${guard([m.context.join("\n"), renderer], () => m.context.map((line) => html`<li>${renderer === undefined ? line : safeHTML(renderer.renderRefProse(line, refContext))}</li>`))}</ol>`,
					{ count: m.context.length, latest: renderer === undefined ? sent : renderer.proseText(sent, refContext), concern: pageConcern("chat-context") },
				),
			called !== undefined &&
				this.turnPart("calls", "Calls", html`<ol>${m.calls.map((call) => this.callTemplate(call))}</ol>`, {
					count: m.calls.length,
					latest: callSaid(called, readerZone().locale),
					concern: pageConcern("chat-calls"),
				}),
			latest !== undefined &&
				this.turnPart(
					"authority",
					AUTHORITY_LABEL,
					html`<ol>${grants.map(({ grant, calls }) => html`<li data-concern=${SHU_CONCERNS["turn-grant"]}>${grantRef(grant, grantUsedSaid(calls))} ${authorityLinkTpl("turn", grant)}</li>`)}${decisions.map((each) => decisionTpl(each, 0))}</ol>`,
					{ count: grants.length + decisions.length, latest, concern: pageConcern("turn-held") },
				),
		];
		return parts.some(Boolean)
			? html`<div class="turn-parts" style=${`--turn-parts: ${parts.length}`}>${parts.map((part) => part || html`<span class="turn-part-absent"></span>`)}</div>`
			: "";
	}

	/** Each grant the turn's calls ran under, in the order first used, with how many ran under it. */
	private grantsUsed(): { grant: TIndividualAddress; calls: number }[] {
		const used = new Map<string, { grant: TIndividualAddress; calls: number }>();
		for (const { grant } of this.shown.calls) if (grant !== undefined) used.set(grant.id, { grant, calls: (used.get(grant.id)?.calls ?? 0) + 1 });
		return [...used.values()];
	}

	/** What the turn under way does now, `doing`, with the calls it made, in turn. */
	private doingTemplate(calls: readonly TCalled[], doing: string): TemplateResult {
		const stages = calls.map(({ name, ok, lacks }): Omit<TStage, "after"> => {
			// A call refused for want of a permission stands where its reader's decision puts it, and isn't a failure of the step.
			const decision = lacks === undefined ? undefined : this.shown.needed.filter(({ calledBy }) => calledBy.some((caller) => caller === name)).at(-1);
			if (decision !== undefined) return { what: name, said: decisionSaid(decision), status: decisionStatus(decision) };
			return { what: name, status: ok === undefined ? STAGE_STATUS.running : ok ? STAGE_STATUS.completed : STAGE_STATUS.failed };
		});
		return waitingStagesTpl(doing, inTurn(stages));
	}

	/** What a question carries and the turn it replies to. */
	private metaTemplate(): TemplateResult | string {
		const m = this.shown;
		if (m.role !== "user" || (m.bundle.patterns.length === 0 && m.inReplyTo === undefined)) return "";
		return html`<div class="chat-meta">
			${m.bundle.patterns.length > 0 ? html`<span data-concern=${SHU_CONCERNS["chat-carries"]}>about ${m.bundle.patterns.map(patternRef)}</span>` : ""}
			${m.inReplyTo === undefined ? "" : html`<span data-concern=${SHU_CONCERNS["chat-replies-to"]}>${relationRef(LinkRelations.IN_REPLY_TO.rel)} ${recordRef({ persistedAs: m.recordType, id: m.inReplyTo })}</span>`}
		</div>`;
	}

	render(): TemplateResult {
		const m = this.shown;
		const renderer = this.#markdown.renderer;
		// Host attributes reflect the message on each render, so a page reader selects a message by its state.
		const reflected: Array<[string, string | undefined]> = [
			[SHU_ATTR.DATA_ROLE, m.role],
			[SHU_ATTR.DATA_STATUS, m.status],
			[SHU_ATTR.DATA_RECORD, m.recordId],
		];
		for (const [name, value] of reflected) {
			if (value) this.setAttribute(name, value);
			else this.removeAttribute(name);
		}
		return html`
			<div class="msg" tabindex="0" @click=${this.onSelect} @keydown=${this.onKeydown}>
				<span class="msg-label">
					<span class="role" title=${m.role === "user" ? SHU_SYMBOLS.reader.title : "The response"}>${this.recordLink(m.role === "user" ? SHU_SYMBOLS.reader.glyph : SHU_SYMBOLS.agent.glyph)}</span>
				</span>
				<div class="msg-content">
					${m.role === "user" ? html`<div class="chat-prompt">${m.text}</div>` : ""}
					${this.metaTemplate()}
					${m.doing === undefined ? "" : this.doingTemplate(m.calls, renderer === undefined ? m.doing : renderer.proseText(m.doing, refContext))}
					${this.decisionsTemplate()}
					${this.partsTemplate()}
					${m.role === "llm" && m.text ? html`<div class="chat-text" data-concern=${SHU_CONCERNS["chat-text"]}>${renderer === undefined ? m.text : safeHTML(renderer.renderRefAnswer(m.text, refContext))}</div>` : ""}
					${m.error === undefined ? "" : m.status === STATUS.stopped ? html`<div class="chat-stopped">${m.error}</div>` : refusalTpl(m.refusal ?? { error: m.error, remedy: SEND_AGAIN })}
					${m.unverified !== undefined && m.unverified.length > 0 ? html`<div class="chat-unverified">${UNVERIFIED_TURN}: ${m.unverified.join(", ")}</div>` : ""}
					${
						m.otherBranch
							? html`<button class="other-branch" data-concern=${SHU_CONCERNS["chat-other-branch"]} @click=${this.onOtherBranch}>
									${otherBranchesSaid(m.otherBranch.count)}
								</button>`
							: ""
					}
				</div>
			</div>
		`;
	}
}

defineElement(SHU_TAG.CHAT_MESSAGE, ShuChatMessage);
