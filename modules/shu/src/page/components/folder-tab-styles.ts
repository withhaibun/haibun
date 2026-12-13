import { css, type CSSResult } from "lit";

/** The classes of a folder tab: the control that opens a body, and the body it opens. */
export const FOLDER_TAB = { tab: "folder-tab", body: "folder-body" } as const;

/** A control whose body is open draws as the body's tab: one border in the tab's colour (`--folder-color`) runs round the tab and its body, and
 *  the tab reaches down over the gap (`--folder-gap`) to the body, so the body reads as the tab's. Where the body opens is the host's place: a
 *  chip row gives it the grid row below its own, so opening a body moves nothing beside the tab. */
export const shuFolderTabStyles: CSSResult = css`
	.folder-tab, .folder-body { --folder-line: calc(2 * var(--shu-border-w)); border: var(--folder-line) solid var(--folder-color, var(--shu-fg-muted)); }
	.folder-tab {
		position: relative; z-index: 1; border-bottom-color: transparent; border-radius: var(--shu-radius) var(--shu-radius) 0 0;
		margin-bottom: calc(-1 * (var(--folder-gap) + var(--folder-line))); padding-bottom: calc(var(--shu-space-1) + var(--folder-gap) + var(--folder-line));
	}
	.folder-body { border-radius: 0 var(--shu-radius) var(--shu-radius) var(--shu-radius); padding: var(--shu-space-2); background: color-mix(in srgb, var(--folder-color, var(--shu-fg-muted)) 12%, var(--shu-bg)); }
`;
