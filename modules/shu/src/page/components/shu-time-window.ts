/**
 * <shu-time-window>: the controls of the page's window of time, which its route states: how long the window is, when it begins and ends, and what places a record
 * in it. Each choice changes the route, which every list, search, count and graph of the page reads its records by.
 */
import { css, html, nothing, type TemplateResult } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { TIME_BASIS, WINDOW_BACKWARD, WINDOW_BY, type TTimeBasis } from "@haibun/core/lib/records/domains/time-window.js";
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { ClockController } from "../controllers/clock-controller.js";
import { defineElement } from "../controllers/element-controller.js";
import { selectWindow } from "../controllers/page-window-controller.js";
import { route } from "../controllers/route-controller.js";
import { statedWindow, windowAt, windowBetween, windowSaid } from "../derivations/page-window.js";
import { localInstant, readerZone } from "../derivations/time-format.js";
import { EVERY_TIME, PageWindowSchema, SPANS } from "../domains/page-window.js";
import { optionTpl } from "./option.js";
import { segmentedGroup } from "./segmented-group.js";
import { shuSegmentedStyles } from "./segmented-styles.js";
import { EmptyStateSchema, ShuElement, type TLinkedData } from "./shu-element.js";
import "./shu-field.js";
import { shuBaseStyles } from "./styles.js";

/** What places a record in the window, as the choice names it. */
const BY_LABEL = { [WINDOW_BY.written]: "written", [WINDOW_BY.accessed]: "read or written", [WINDOW_BY.read]: "read" } as const;
/** The time by which a record is written in the window, named by its term. */
const BASIS_CHOICES = [
	{ value: TIME_BASIS.generated, label: "generated at time", title: LinkRelations.GENERATED_AT_TIME.uri },
	{
		value: TIME_BASIS.valid,
		label: "valid time",
		title: "When what a record records happened, as its type declares, such as when an email was sent. A record that states no such time is placed by when it was generated.",
	},
] as const;

export class ShuTimeWindow extends ShuElement<typeof EmptyStateSchema> {
	readonly #clock = new ClockController(this);
	readonly #from = createRef<HTMLInputElement>();
	readonly #until = createRef<HTMLInputElement>();

	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static override styles = [
		shuBaseStyles,
		shuSegmentedStyles,
		css`
			:host { display: flex; flex-direction: column; align-items: flex-start; gap: var(--shu-space-2); max-width: 100%; user-select: text; }
			p { margin: 0; font-size: var(--shu-font-sm); overflow-wrap: anywhere; }
			.group { flex-wrap: wrap; }
			form, .by { display: flex; flex-wrap: wrap; align-items: center; gap: var(--shu-space-2) var(--shu-space-3); margin: 0; }
		`,
	];

	constructor() {
		super(EmptyStateSchema);
	}

	/** Applies the beginning and the end the reader stated, as one choice of a window. A beginning left empty keeps the window's span. */
	#apply = (e: Event): void => {
		e.preventDefault();
		const instantIn = (input: HTMLInputElement | undefined): number | null => (input === undefined || input.value === "" ? null : new Date(input.value).getTime());
		const [from, until, now] = [instantIn(this.#from.value), instantIn(this.#until.value), this.#clock.now()];
		if (from !== null && from >= (until ?? now)) {
			this.#from.value?.setCustomValidity(WINDOW_BACKWARD);
			this.#from.value?.reportValidity();
			return;
		}
		selectWindow(from === null ? { at: until === null ? null : new Date(until).toISOString() } : windowBetween(from, until, now));
	};

	/** Withdraws the statement of a window that ran backward, as the reader changes one of its ends. */
	#changed = (): void => this.#from.value?.setCustomValidity("");

	override render(): TemplateResult {
		const stated = statedWindow(route());
		const [now, zone] = [this.#clock.now(), readerZone()];
		const fixed = stated.at === null ? undefined : windowAt(stated, now);
		const shown = (at: string | undefined): string => (at === undefined ? "" : localInstant(Date.parse(at), zone.timeZone));
		const spans = SPANS.map((span) => ({
			value: span,
			label: span,
			title: span === EVERY_TIME ? "Records of every time" : `The ${span} before the window's end`,
			concern: pageConcern("time-window-span", span),
		}));
		const bases = BASIS_CHOICES.map((choice) => ({ ...choice, concern: pageConcern("time-window-basis", choice.value) }));
		return html`<p data-concern=${SHU_CONCERNS["time-window-stated"]}>The page shows ${windowSaid(stated, now, zone)}.</p>
			${segmentedGroup(
				"How long the window is",
				spans,
				SPANS.find((span) => span === stated.span),
				(span) => selectWindow({ span }),
			)}
			<form @submit=${this.#apply} @input=${this.#changed}>
				<shu-field label="from"><input type="datetime-local" step="1" ${ref(this.#from)} .value=${shown(fixed?.from)} data-concern=${SHU_CONCERNS["time-window-from"]} /></shu-field>
				<shu-field label="until"><input type="datetime-local" step="1" ${ref(this.#until)} .value=${shown(fixed?.to)} data-concern=${SHU_CONCERNS["time-window-until"]} /></shu-field>
				<button type="submit" data-concern=${SHU_CONCERNS["time-window-apply"]}>Show this window</button>
				<button type="button" ?disabled=${stated.at === null} data-concern=${SHU_CONCERNS["time-window-now"]} @click=${() => selectWindow({ at: null })}>Until now</button>
			</form>
			<div class="by">
				<shu-field label="records"><select data-concern=${SHU_CONCERNS["time-window-by"]} @change=${(e: Event) => selectWindow({ by: PageWindowSchema.shape.by.parse((e.target as HTMLSelectElement).value) })}>
					${Object.values(WINDOW_BY).map((by) => optionTpl(by, stated.by, BY_LABEL[by]))}
				</select></shu-field>
				${stated.by === WINDOW_BY.written ? segmentedGroup<TTimeBasis>("The time a record is written by", bases, stated.basis, (basis) => selectWindow({ basis })) : nothing}
			</div>`;
	}
}

defineElement(SHU_TAG.TIME_WINDOW, ShuTimeWindow);
