/**
 * A stated entry: one thing a view lists, on one line, with its state badge where it holds a state, its subject as a link or a control,
 * the line that states why it holds its state, and its detail under it where the entry is open. An entry's edge takes the colour of
 * its state, beside the badge's mark and word, and the line keeps one size and colour, a markdown description's included. A section that lists goals, waypoints, watched statements, tasks, features or findings
 * states each of them as one, so each reads the same way.
 */
import { html, nothing, type TemplateResult } from "lit";
import type { TPageConcern } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import type { TBadgeState } from "@haibun/core/lib/domains/state-badge.js";
import { stateBadgeTpl, type TBadgeShown } from "./state-badge.js";
import { STATE_BADGE_CSS, STATE_TOKEN } from "./styles.js";
import { pointedAt } from "./pointed.js";

/** An entry as a view states it: its page target, its badge where it holds a state, its subject, why it holds its state, its detail where
 *  it is open, whether the reader selected it, and what the view previews while a reader points at it, with the call that shows or ends it. */
export type TStatedEntry = {
	readonly concern?: TPageConcern;
	readonly badge?: TBadgeShown;
	readonly subject: TemplateResult | string;
	readonly said?: TemplateResult | string;
	/** What a reader can do with the subject: links and buttons, on the entry's line. */
	readonly operations?: TemplateResult;
	readonly detail?: TemplateResult;
	readonly selected?: boolean;
	readonly preview?: { readonly of: string; readonly show: (pointed: boolean) => void };
};

/** The styles of a stated entry, which a view that lists entries includes in its sheet. */
export const STATED_ENTRY_CSS = `
	${STATE_BADGE_CSS}
	.stated-entry { padding: var(--shu-space-2) var(--shu-space-3); border-left: calc(var(--shu-border-w) * 3) solid var(--shu-border); }
	.stated-entry + .stated-entry { margin-top: var(--shu-space-1); }
	.stated-entry[data-selected] { background: var(--shu-bg-info-soft); }
	.stated-line { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--shu-space-1) var(--shu-space-3); }
	.stated-subject { min-width: 0; overflow-wrap: anywhere; }
	.stated-operations { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--shu-space-1) var(--shu-space-3); margin-left: auto; font-size: var(--shu-font-sm); }
	.stated-said { color: var(--shu-fg-muted); font-size: var(--shu-font-sm); overflow-wrap: anywhere; }
	.stated-said > ${SHU_TAG.MARKDOWN} { font-size: inherit; color: inherit; }
	.stated-detail { margin-top: var(--shu-space-2); }
	${Object.entries(STATE_TOKEN)
		.map(([state, token]) => `.stated-entry[data-state="${state}"] { border-left-color: var(${token}); }`)
		.join("\n")}
`;

/** Returns the markup of `entry`. */
export const statedEntryTpl = ({ concern, badge, subject, said, operations, detail, selected, preview }: TStatedEntry): TemplateResult =>
	html`<div class="stated-entry" data-state=${badge?.badge.state ?? nothing} ?data-selected=${selected === true} data-concern=${concern?.concern ?? nothing} data-concern-key=${concern?.key ?? nothing} ${pointedAt(preview?.of, preview?.show)}>
		<div class="stated-line">${badge === undefined ? nothing : stateBadgeTpl(badge)}<span class="stated-subject">${subject}</span>${operations === undefined ? nothing : html`<span class="stated-operations">${operations}</span>`}</div>
		${said === undefined ? nothing : html`<div class="stated-said">${said}</div>`}
		${detail === undefined ? nothing : html`<div class="stated-detail">${detail}</div>`}
	</div>`;

/** The tally of `states` a section's label states, each state once with its count, in the order the states first occur. */
export const stateTally = (states: readonly TBadgeState[]): string => [...new Set(states)].map((state) => `${states.filter((held) => held === state).length} ${state}`).join(", ");
