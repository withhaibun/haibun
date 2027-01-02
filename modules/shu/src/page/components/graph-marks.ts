/**
 * The look of the parts of a graph, wherever the page shows them: in a graph, a link, a record, a description and a view's settings. A shape states which part it is, as the diagrams of the RDF Primer
 * (https://www.w3.org/TR/rdf11-primer/) draw them, and its colour states one thing more.
 *
 * - A record is round, in the colour its type has in the graph. A type is a ring of that colour. A step, which acts, is square, as PROV draws an activity.
 * - A relation is a line in the relation colour (`--shu-pred`), named by its relation, from what it is of to its value.
 * - A value that isn't a record is a rectangle in the colour of text.
 * - The accent states what the page shows now and what a press does, and a state's colour states a verdict alone.
 *
 * A mark adds nothing to what its text states, so it holds no text and is styled alone.
 */
import { html, nothing, type TemplateResult } from "lit";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import type { TRef } from "../derivations/markdown.js";
import { colorForType } from "../graph/derivations/type-colors.js";

/** The shape of each part a mark draws. */
export const MARK_SHAPE = { record: "record", type: "type", step: "step" } as const;
type TMarkShape = (typeof MARK_SHAPE)[keyof typeof MARK_SHAPE];

/** The line that states a relation, and that what is beside it stands beneath another thing. */
export const RELATION_LINE = "var(--shu-border-w) solid var(--shu-pred)";

/** The line under a value that a reader can change, which a value that is only stated lacks. */
export const CHANGEABLE_LINE = "inset 0 -2px 0 var(--shu-accent)";

/** The styles of a mark. Its rim is the type's hue at a lightness that stands out from the page in each theme. Text whose words are links, as a description is, leaves the marks out (`--shu-ref-mark: none`). */
export const GRAPH_MARK_CSS = `
	.graph-mark { --mark-rim: oklch(from var(--type-color) calc(0.5 + 0.28 * var(--shu-invert)) calc(c * 1.8) h); display: var(--shu-ref-mark, inline-block); box-sizing: border-box; width: 0.7em; height: 0.7em; margin-inline-end: 0.35em; border: calc(var(--shu-border-w) * 1.5) solid var(--mark-rim); background: var(--type-color); border-radius: 999px; }
	.graph-mark[data-shape="${MARK_SHAPE.type}"] { background: transparent; border-width: 0.17em; }
	.graph-mark[data-shape="${MARK_SHAPE.step}"] { --type-color: var(--shu-accent); border-radius: 0.1em; }
`;

/** The styles of a declaration's relation, the same in a record and in a view's settings: its name in the relation colour, and the line from it to its value. A name in a column of names
 *  (`relation-cell`) stands without its line, which a column of them would repeat as rules: the line shows as the name arrives and while it is pointed at. One on a line of its own draws it after itself (`relation-name`). */
export const RELATION_NAME_CSS = `
	.relation-name, .relation-cell { --shu-link: var(--shu-pred); color: var(--shu-pred); font-size: var(--shu-font-sm); white-space: nowrap; }
	.relation-name::after { content: ""; flex: none; width: var(--shu-space-5); margin-inline-start: var(--shu-space-2); border-top: ${RELATION_LINE}; }
	.relation-cell { background: linear-gradient(var(--shu-pred) 0 0) 0 50% / 0 calc(var(--shu-border-w) * 2) no-repeat; }
	.relation-cell > * { background-color: var(--shu-bg); padding-inline-end: var(--shu-space-2); }
`;

/** The pace of an arrival: fast at first and settling at its end. */
const SETTLING = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/** How a view arrives, in every pane, which states what it holds in the order it is read. A declaration is written out: its name is swept in the relation colour, its line is drawn from the name to the value,
 *  and the value comes up as the line reaches it, one declaration after another. A pane comes out of the pane it was opened from, its edge drawn down its side, and the mark of its record appears with one ripple
 *  in its type's colour. What a reader must not miss, a verdict or a count of what awaits them, is ringed once. A line that is pointed at runs from its name to its value, which is the direction of the relation.
 *
 *  The whole takes under a second, and a text is readable from the first frame, so nothing is waited for. An element moves as it is added to the page and not as it changes, and not at all where a reader's
 *  system asks for reduced motion (`SHU_REDUCED_MOTION_CSS`). */
export const ARRIVAL_CSS = `
	@keyframes name-swept { from { background-color: color-mix(in oklch, var(--shu-pred) 35%, transparent); } }
	@keyframes relation-drawn { 0% { background-size: 0 calc(var(--shu-border-w) * 2); } 50% { background-size: 100% calc(var(--shu-border-w) * 2); background-position-x: 0; } 51% { background-position-x: 100%; } 100% { background-size: 0 calc(var(--shu-border-w) * 2); background-position-x: 100%; } }
	@keyframes line-drawn { from { transform: scaleX(0); } }
	@keyframes value-comes { from { opacity: 0.35; translate: calc(-1 * var(--shu-space-3)); } }
	@keyframes line-runs { to { background-position-x: var(--shu-space-4); } }
	@keyframes unfolds { from { opacity: 0.35; translate: 0 calc(-1 * var(--shu-space-3)); } }
	@keyframes pane-comes { from { opacity: 0.5; translate: calc(-1 * var(--shu-space-6)); } }
	@keyframes edge-drawn { from { transform: scaleY(0); } }
	@keyframes mark-arrives { 0% { transform: scale(0); box-shadow: 0 0 0 0 var(--type-color); } 45% { transform: scale(1.6); } 100% { transform: none; box-shadow: 0 0 0 1.4em transparent; } }
	@keyframes ringed { from { box-shadow: 0 0 0 0 currentColor; } to { box-shadow: 0 0 0 0.7em transparent; } }
	.relation-cell, .relation-cell > *, .relation-cell + * { animation: relation-drawn 420ms ${SETTLING} backwards; }
	.relation-cell > * { animation-name: name-swept; }
	.relation-cell + * { animation-name: value-comes; }
	.relation-name::after { transform-origin: left; animation: line-drawn 320ms ${SETTLING} backwards; }
	@supports (order: sibling-index()) {
		tr:has(> .relation-cell), dt.relation-cell, .relation-cell + dd { animation-delay: min(sibling-index() * 18ms, 320ms); }
		tr > .relation-cell, tr > .relation-cell + *, .relation-cell > * { animation-delay: inherit; }
	}
	:is(tr, dl):hover > .relation-cell:is(tr:hover > *, :hover, :has(+ :hover)) {
		background-image: repeating-linear-gradient(to right, var(--shu-pred) 0 60%, transparent 0 100%); background-size: var(--shu-space-4) calc(var(--shu-border-w) * 2); background-repeat: repeat-x;
		animation: line-runs 420ms linear infinite;
	}
	.shu-disclosure[open] > :not(summary) { animation: unfolds 240ms ${SETTLING}; }
	.pane-header .graph-mark { animation: mark-arrives 560ms ${SETTLING}; }
	.state-badge button.badge, .awaiting-count { animation: ringed 700ms ease-out 1; }
`;

/** Returns the mark of `shape`, in the colour of `type` where it is of one. */
export const graphMarkTpl = (shape: TMarkShape, type?: string): TemplateResult =>
	html`<span class="graph-mark" data-shape=${shape} style=${type === undefined ? nothing : `--type-color:${colorForType(type)}`}></span>`;

/** Returns the mark of what `ref` names, or nothing where it names no part of the graph. */
export function markOfRef(ref: TRef | undefined): TemplateResult | typeof nothing {
	if (ref?.kind === REF_DENOTES.individual) return graphMarkTpl(MARK_SHAPE.record, ref.target.persistedAs);
	if (ref?.kind === REF_DENOTES.type) return graphMarkTpl(MARK_SHAPE.type, ref.target.domain);
	return ref?.kind === "step" ? graphMarkTpl(MARK_SHAPE.step) : nothing;
}
