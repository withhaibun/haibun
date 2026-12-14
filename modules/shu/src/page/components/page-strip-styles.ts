/**
 * The page strip's styles: the strip, its status, its breadcrumb, its corner controls and the popover they open.
 */
import { css, unsafeCSS, type CSSResultGroup } from "lit";
import { SHU_METADATA_CSS, shuBaseStyles, shuIconButtonStyles } from "./styles.js";
import { shuSegmentedStyles } from "./segmented-styles.js";

// The page's chrome along the bottom, in the app's flow below the columns. A docked pane stands above it.
// One line in the strip, since the strip is one line, and a control, because a message a reader cannot read in full is a
// message they cannot act on: it opens the whole of it, which they can select and copy.
// Corner controls are shared pane-icon chips, same box + accent-inverse-when-open as an active column view control. The
// text toggles (now / access) size to their label instead of the icon's square; the gear keeps the square.
// The one corner-popover surface (a native top-layer popover): floats just above its corner toggle. Position (bottom,
// right edge over its control) is set at show time.
// display only in the open state: an unconditional display would override the UA's [popover] hidden rule (author origin
// beats UA origin), leaving a closed popover centred over the page intercepting clicks.
// The type the search reads stands beside what the search found, at the strip's reading end.
// The negative margin cancels the strip's vertical padding so the buttons take the strip's full height.
// A text toggle sizes to its label; the compound selector outweighs pane-icon's fixed square width.
// The indicator carries the count so what awaits is seen before the panel is opened; the panel holds the alert.
const STYLES = css`
	:host { display: block; flex: none; position: relative; z-index: 21; background: var(--shu-bg-soft); }
	.page-strip {
		display: flex; align-items: center; gap: var(--shu-space-3); padding: var(--shu-space-2) var(--shu-space-4);
		min-height: var(--shu-row-h);
		border-top: var(--shu-border-w) solid var(--shu-border);
	}
	.status-area {
		${unsafeCSS(SHU_METADATA_CSS)} padding: 0 var(--shu-space-2); cursor: pointer;
		max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
		background: none; border: 0; font-family: inherit; text-align: left;
	}
	.status-full { margin: 0; max-width: 32rem; max-height: 40vh; overflow: auto; user-select: text; white-space: pre-wrap; display: flex; gap: var(--shu-space-2); align-items: flex-start; }
	.corner-popover {
		width: auto; max-width: calc(100vw - var(--shu-space-4) * 2); cursor: default;
		display: none;
		padding: var(--shu-space-2) var(--shu-space-3);
		background: var(--shu-bg-elevated); color: var(--shu-fg);
		border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius);
		box-shadow: 0 1px 4px var(--shu-shadow);
		overflow: auto;
	}
	.corner-popover:popover-open { display: inline-flex; flex-wrap: wrap; align-items: flex-start; }
	.view-settings { display: flex; flex-wrap: wrap; align-items: center; gap: var(--shu-space-3); min-width: 0; max-width: 100%; }
	shu-breadcrumb { flex: 1; font-size: var(--shu-font-md); min-width: 0; overflow: hidden; }
	.corner-controls {
		display: inline-flex; align-items: stretch; gap: var(--shu-space-1); flex-shrink: 0;
		align-self: stretch; margin: calc(-1 * var(--shu-space-2)) 0;
	}
	.tap-actions, .tap-actions-toolbar { display: inline-flex; align-items: stretch; gap: var(--shu-space-1); }
	.tap-actions-toolbar { flex-wrap: wrap; min-width: 0; }
	/* The column's controls hold the first row, and each group of steps (acts, reads) is a list under them, one step to a line. */
	.tap-actions-menu { display: flex; flex-direction: column; align-items: stretch; gap: var(--shu-space-2); max-width: 36em; min-width: 0; }
	.tap-actions-menu > fieldset { display: flex; flex-direction: column; align-items: stretch; gap: var(--shu-space-1); min-width: 0; margin: 0; }
	.tap-actions-menu > fieldset > button { text-align: start; white-space: normal; }
	.tap-notice { align-self: center; font-size: var(--shu-font-xs); }
	.corner-controls .pane-icon { height: auto; }
	.corner-controls .corner-toggle { width: auto; padding: 0 var(--shu-space-2); }
	.access-indicator, .time-offset { font-size: var(--shu-font-xs); flex-shrink: 0; }
	.access-indicator.awaiting { border-color: var(--shu-accent); }
	.access-indicator .awaiting-count { margin-left: var(--shu-space-1); padding: 0 var(--shu-space-1); border-radius: 999px; background: var(--shu-accent); color: var(--shu-bg); font-weight: 700; }
`;

export const PAGE_STRIP_STYLES: CSSResultGroup = [shuBaseStyles, shuIconButtonStyles, shuSegmentedStyles, STYLES];
