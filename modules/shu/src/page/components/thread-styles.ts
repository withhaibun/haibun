/**
 * The styles of a view of replies: its toolbar and mode buttons, its list, its cards, and the indent of a reply under its parent. The thread
 * column and the post timeline share them.
 */
import { css, unsafeCSS } from "lit";
import { SHU_ACCENT_CONTROL_CSS } from "./styles.js";

// The badge's background is a theme surface, so its text is the ordinary foreground. A type-colour swatch is dark in both themes.
export const threadStyles = css`
	.toolbar { display: flex; gap: var(--shu-space-3); align-items: center; padding: var(--shu-space-2) var(--shu-space-4); flex: 0 0 auto; font-size: var(--shu-font-md);
		background: var(--shu-bg-soft); border-bottom: var(--shu-border-w) solid var(--shu-border); }
	.toolbar button { padding: 1px var(--shu-space-3); border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); cursor: pointer;
		font-size: var(--shu-font-sm); background: var(--shu-bg); }
	.toolbar button.active { ${unsafeCSS(SHU_ACCENT_CONTROL_CSS)} }
	.toolbar .count { margin-left: auto; color: var(--shu-fg-muted); }
	.thread-list { flex: 1; overflow: auto; padding: var(--shu-space-2); }
	.thread-card { padding: var(--shu-space-3) var(--shu-space-4); margin: var(--shu-space-1) 0; border-radius: var(--shu-radius); border: var(--shu-border-w) solid var(--shu-border); }
	.thread-card .type-badge { display: inline-block; font-size: var(--shu-font-sm); color: var(--shu-fg); background: var(--shu-bg-soft); border: var(--shu-border-w) solid var(--shu-border);
		border-radius: var(--shu-radius); padding: 0 var(--shu-space-2); margin-bottom: var(--shu-space-1); }
	.thread-card .meta { display: flex; flex-wrap: wrap; gap: var(--shu-space-4); font-size: var(--shu-font-sm); color: var(--shu-fg-muted); }
	.thread-card .sender { color: var(--shu-fg); font-weight: 500; }
	.thread-card .edited { font-style: italic; }
	.indent { margin-left: 20px; border-left: 2px solid var(--shu-border); padding-left: var(--shu-space-2); }
	.empty { padding: var(--shu-space-6); color: var(--shu-fg-muted); text-align: center; }
`;
