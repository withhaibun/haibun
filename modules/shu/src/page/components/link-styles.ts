/** The class of a link to a record the store holds only as a reference: an absent target, which a reader follows to the form that creates it. */
export const UNHELD_LINK = "unheld";

export const SHU_LINK_CSS = `a { color: var(--shu-link); text-decoration: none; } a:hover { text-decoration: underline; } a.${UNHELD_LINK} { text-decoration: underline dashed; }`;
