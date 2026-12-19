/**
 * A stated entry: one thing a view lists, on one line, with its state badge where it holds a state, its subject as a link or a control,
 * the line that states why it holds its state, and its detail under it where the entry is open. An entry's edge takes the colour of
 * its state, beside the badge's mark and word, and the line keeps one size and colour, a markdown description's included. A section that lists goals, waypoints, watched statements, tasks, features or findings
 * states each of them as one, so each reads the same way.
 */
import { html, nothing, type TemplateResult } from "lit";
import { BADGE_STATE, type TBadgeState } from "@haibun/core/lib/domains/state-badge.js";
import type { TPageConcern } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { stateBadgeTpl, type TBadgeShown } from "./state-badge.js";

/** An entry as a view states it: its page target, its badge where it holds a state, its subject, why it holds its state, its detail where
 *  it is open, whether the reader selected it, and what the view previews while the pointer is on it. */
export type TStatedEntry = {
	readonly concern: TPageConcern;
	readonly badge?: TBadgeShown;
	readonly subject: TemplateResult | string;
	readonly said?: TemplateResult | string;
	readonly detail?: TemplateResult;
	readonly selected?: boolean;
	readonly onPoint?: (pointed: boolean) => void;
};

/** The colour token of each state an entry's edge shows. */
const STATE_TOKEN: Record<TBadgeState, string> = {
	[BADGE_STATE.proved]: "--shu-success",
	[BADGE_STATE.refuted]: "--shu-error",
	[BADGE_STATE.unknown]: "--shu-info",
	[BADGE_STATE.contradiction]: "--shu-error",
	[BADGE_STATE.assumed]: "--shu-warn",
	[BADGE_STATE.stale]: "--shu-warn",
	[BADGE_STATE.revoked]: "--shu-error",
};

/** The styles of a stated entry, which a view that lists entries includes in its sheet. */
export const STATED_ENTRY_CSS = `
	.stated-entry { padding: var(--shu-space-2) var(--shu-space-3); border-left: calc(var(--shu-border-w) * 3) solid var(--shu-border); }
	.stated-entry + .stated-entry { margin-top: var(--shu-space-1); }
	.stated-entry[data-selected] { background: var(--shu-bg-info-soft); }
	.stated-line { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--shu-space-1) var(--shu-space-3); }
	.stated-subject { min-width: 0; overflow-wrap: anywhere; }
	.stated-said { color: var(--shu-fg-muted); font-size: var(--shu-font-sm); overflow-wrap: anywhere; }
	.stated-said > ${SHU_TAG.MARKDOWN} { font-size: inherit; color: inherit; }
	.stated-detail { margin-top: var(--shu-space-2); }
	${Object.entries(STATE_TOKEN)
		.map(([state, token]) => `.stated-entry[data-state="${state}"] { border-left-color: var(${token}); }`)
		.join("\n")}
`;

/** Returns the markup of `entry`. */
export const statedEntryTpl = ({ concern, badge, subject, said, detail, selected, onPoint }: TStatedEntry): TemplateResult =>
	html`<div class="stated-entry" data-state=${badge?.badge.state ?? nothing} ?data-selected=${selected === true} data-concern=${concern.concern} data-concern-key=${concern.key ?? nothing} @mouseenter=${onPoint === undefined ? nothing : () => onPoint(true)} @mouseleave=${onPoint === undefined ? nothing : () => onPoint(false)}>
		<div class="stated-line">${badge === undefined ? nothing : stateBadgeTpl(badge)}<span class="stated-subject">${subject}</span></div>
		${said === undefined ? nothing : html`<div class="stated-said">${said}</div>`}
		${detail === undefined ? nothing : html`<div class="stated-detail">${detail}</div>`}
	</div>`;

/** The tally of `states` a section's label states, each state once with its count, in the order the states first occur. */
export const stateTally = (states: readonly TBadgeState[]): string => [...new Set(states)].map((state) => `${states.filter((held) => held === state).length} ${state}`).join(", ");
