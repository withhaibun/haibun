/** How the page draws a statement of the step language: a waypoint's proof, what a subscriber watches, the line of a path's step. Each view that shows one draws it
 *  through this template, from the statement and not from a finished text. */
import { html, type TemplateResult } from "lit";

/** A statement as a read gives it: its line. */
export type TStatementShown = { readonly line: string };

/** Returns `statement` as the page shows it. */
export const statementTpl = ({ line }: TStatementShown): TemplateResult => html`<code>${line}</code>`;
