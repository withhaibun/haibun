import { css, unsafeCSS, type CSSResult } from "lit";
import { SHU_ACCENT_CSS } from "./styles.js";

/** A row of buttons of which one is pressed, as the theme and window size switches show it. */
export const shuSegmentedStyles: CSSResult = css`
	.group {
		display: inline-flex;
		border: var(--shu-border-w) solid var(--shu-border-strong);
		border-radius: var(--shu-radius);
		overflow: hidden;
	}
	.group > button {
		padding: var(--shu-space-1) var(--shu-space-3);
		background: transparent;
		color: var(--shu-fg-muted);
		border: none;
		border-left: var(--shu-border-w) solid var(--shu-border);
		cursor: pointer;
		font: inherit;
		font-size: var(--shu-font-sm);
		min-width: var(--shu-control-target);
		min-height: var(--shu-control-target);
	}
	.group > button:first-child { border-left: none; }
	.group > button[aria-pressed="true"] { ${unsafeCSS(SHU_ACCENT_CSS)} }
	.group > button:hover:not([aria-pressed="true"]) { background: var(--shu-bg-hover); color: var(--shu-fg); }
`;
