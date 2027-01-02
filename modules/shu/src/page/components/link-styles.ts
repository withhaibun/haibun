import { css, type CSSResult } from "lit";

/** The class of a link to a record the store holds only as a reference: an absent target, which a reader follows to the form that creates it. */
export const UNHELD_LINK = "unheld";

export const SHU_LINK_CSS = `a { color: var(--shu-link); text-decoration: none; } a:hover { text-decoration: underline; } a.${UNHELD_LINK} { text-decoration: underline dashed; }`;

/** The sheet of the links a graph marks. Every root that draws links adopts this one sheet by reference, so its one rule marks a record's links in each pane, and a link drawn later. */
export const MARKED_LINK_STYLES: CSSResult = css``;

/** Marks the links that `selectors` match, in place of those marked before. */
export const markLinks = (selectors: readonly string[]): void => {
	const { styleSheet } = MARKED_LINK_STYLES;
	// A view in the light DOM draws its links in the document, which adopts the sheet as a root does.
	if (styleSheet !== undefined && !document.adoptedStyleSheets?.includes(styleSheet)) document.adoptedStyleSheets = [...(document.adoptedStyleSheets ?? []), styleSheet];
	styleSheet?.replaceSync(
		selectors.length === 0
			? ""
			: `${selectors.join(", ")} { background: color-mix(in oklch, var(--shu-accent) 24%, var(--shu-bg)); outline: calc(var(--shu-border-w) * 2) solid var(--shu-accent); text-decoration: none; }`,
	);
};
