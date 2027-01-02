/**
 * The look of a declaration wherever the page shows one, in a record, a type and a view's settings, and how a view arrives.
 *
 * - A relation is in the relation colour (`--shu-pred`), named before its value. In a view's settings the two are one tile, whose name stands on a tint of that colour.
 * - A value is in the colour of text, and one that can be changed stands over the accent's line.
 * - A type has one colour in the graph and on its chip. The accent states what the page shows now and what a press does, and a state's colour states a verdict alone.
 */
/** The line that states a relation, and that what is beside it stands beneath another thing. */
export const RELATION_LINE = "var(--shu-border-w) solid var(--shu-pred)";

/** The line under a value that a reader can change, which a value that is only stated lacks. */
export const CHANGEABLE_LINE = "inset 0 -2px 0 var(--shu-accent)";

/** The styles of a declaration's relation, in a record and in a type: its name in the relation colour, and the line from it to its value. A name in a column of names
 *  (`relation-cell`) stands without its line, which a column of them would repeat as rules: the line shows as the name arrives and while it is pointed at. */
export const RELATION_NAME_CSS = `
	.relation-cell { --shu-link: var(--shu-pred); color: var(--shu-pred); font-size: var(--shu-font-sm); white-space: nowrap; }
	.relation-cell { background: linear-gradient(var(--shu-pred) 0 0) 0 50% / 0 calc(var(--shu-border-w) * 2) no-repeat; }
	.relation-cell > * { background-color: var(--shu-bg); padding-inline-end: var(--shu-space-2); }
`;

/** The pace of an arrival: fast at first and settling at its end. */
const SETTLING = "cubic-bezier(0.2, 0.8, 0.2, 1)";

/** How a view arrives, in every pane, which states what it holds in the order it is read. A declaration is written out: its name is swept in the relation colour, its line is drawn from the name to the value,
 *  and the value comes up as the line reaches it, one declaration after another. A pane comes out of the pane it was opened from, its edge drawn down its side. What a reader must not miss, a verdict or a count of what awaits them, is ringed once. A line that is pointed at runs from its name to its value, which is the direction of the relation.
 *
 *  The whole takes under a second, and a text is readable from the first frame, so nothing is waited for. An element moves as it is added to the page and not as it changes, and not at all where a reader's
 *  system asks for reduced motion (`SHU_REDUCED_MOTION_CSS`). */
export const ARRIVAL_CSS = `
	@keyframes name-swept { from { background-color: color-mix(in oklch, var(--shu-pred) 35%, transparent); } }
	@keyframes relation-drawn { 0% { background-size: 0 calc(var(--shu-border-w) * 2); } 50% { background-size: 100% calc(var(--shu-border-w) * 2); background-position-x: 0; } 51% { background-position-x: 100%; } 100% { background-size: 0 calc(var(--shu-border-w) * 2); background-position-x: 100%; } }
	@keyframes value-comes { from { opacity: 0.35; translate: calc(-1 * var(--shu-space-3)); } }
	@keyframes line-runs { to { background-position-x: var(--shu-space-4); } }
	@keyframes unfolds { from { opacity: 0.35; translate: 0 calc(-1 * var(--shu-space-3)); } }
	@keyframes pane-comes { from { opacity: 0.5; translate: calc(-1 * var(--shu-space-6)); } }
	@keyframes edge-drawn { from { transform: scaleY(0); } }
	@keyframes ringed { from { box-shadow: 0 0 0 0 currentColor; } to { box-shadow: 0 0 0 0.7em transparent; } }
	.relation-cell, .relation-cell > *, .relation-cell + * { animation: relation-drawn 420ms ${SETTLING} backwards; }
	.relation-cell > * { animation-name: name-swept; }
	.relation-cell + * { animation-name: value-comes; }
	@supports (order: sibling-index()) {
		tr:has(> .relation-cell), dt.relation-cell, .relation-cell + dd { animation-delay: min(sibling-index() * 18ms, 320ms); }
		tr > .relation-cell, tr > .relation-cell + *, .relation-cell > * { animation-delay: inherit; }
	}
	:is(tr, dl):hover > .relation-cell:is(tr:hover > *, :hover, :has(+ :hover)) {
		background-image: repeating-linear-gradient(to right, var(--shu-pred) 0 60%, transparent 0 100%); background-size: var(--shu-space-4) calc(var(--shu-border-w) * 2); background-repeat: repeat-x;
		animation: line-runs 420ms linear infinite;
	}
	.shu-disclosure[open] > :not(summary) { animation: unfolds 240ms ${SETTLING}; }
	.state-badge button.badge, .awaiting-count { animation: ringed 700ms ease-out 1; }
`;
