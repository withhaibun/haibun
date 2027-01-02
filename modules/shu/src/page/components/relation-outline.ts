/**
 * A relation outline: a graph a reader walks from any of its nodes. Each node is one row, which the view draws, and a press on the row opens the node's relations beneath it, each a list under its
 * name and its term of the nodes it leads to. Those open the same way, so a reader goes on along any relation, in either direction. What stands beneath a row is beside a line under that row's marker,
 * and the lines over the row pointed at take the accent, so they state the way there. A node that the way to it holds already is listed without a marker.
 *
 * The outline reads no type: a view gives it the relations of a node, the row it draws for one, and which lists are open.
 */
import { html, type TemplateResult } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { leadingOn, trailKey, type TOutlineRelation, type TTrail } from "../derivations/outline.js";
import { type OpenLists, openListTpl } from "./open-lists.js";
import { termRef } from "./shu-ref.js";
import { beneathTpl, DEPTH_CSS, disclosure, MARKER_W } from "./styles.js";

/** What a view gives an outline of its graph. */
export type TOutline = {
	/** The relations of the node at an address, each of which leads to addresses the outline can draw. */
	readonly relationsOf: (address: string) => readonly TOutlineRelation[];
	/** The row of the node at the end of a trail. */
	readonly rowTpl: (trail: TTrail) => TemplateResult;
	/** The tally of the states of the nodes at `addresses`, or undefined where they hold none. */
	readonly tally: (addresses: readonly string[]) => string | undefined;
	/** The lists the reader opened and closed. */
	readonly lists: OpenLists;
};

/** The styles of an outline, which a view that draws one includes in its sheet. */
export const RELATION_OUTLINE_CSS = `
	${DEPTH_CSS}
	.outline { margin: 0; padding: 0; list-style: none; }
	.outline > li > :not(.shu-disclosure) { margin-left: ${MARKER_W}; }
	.outline .shu-disclosure { margin-block: 0; }
	.outline > li > .shu-disclosure > summary { display: grid; grid-template-columns: ${MARKER_W} minmax(0, 1fr); align-items: baseline; font: inherit; color: inherit; }
	/* A summary whose content is a block has no marker of its own, so its column holds the browser's glyph. */
	.outline > li > .shu-disclosure > summary::before { content: counter(list-item, disclosure-closed); color: var(--shu-fg-muted); text-align: center; }
	.outline > li > .shu-disclosure[open] > summary::before { content: counter(list-item, disclosure-open); }
	.outline > li > .shu-disclosure > summary:hover { background: var(--shu-bg-hover); }
	.outline-term { font-weight: normal; }
`;

/** A relation of the node at `trail`, as the list of the nodes it leads to. */
const relationTpl = (outline: TOutline, trail: TTrail, { relation, term, to }: TOutlineRelation): TemplateResult => {
	const key = trailKey(trail, relation);
	const name = term === undefined ? relation : html`${relation} <span class="outline-term">${termRef(term)}</span>`;
	return openListTpl(outline.lists, { key, name, count: to.length, tally: outline.tally(to), concern: pageConcern("outline-relation", key) }, () => outlineTpl(outline, to, trail));
};

/** The node at the end of `trail`: its row, which opens its relations where it leads on. */
function nodeTpl({ relationsOf, rowTpl, lists, ...outline }: TOutline, trail: TTrail): TemplateResult {
	const leads = leadingOn(relationsOf(trail.at(-1) ?? ""), trail);
	if (leads.length === 0) return html`<li>${rowTpl(trail)}</li>`;
	const key = trailKey(trail);
	const open = lists.isOpen(key, false);
	const held = open ? beneathTpl(html`${leads.map((relation) => relationTpl({ relationsOf, rowTpl, lists, ...outline }, trail, relation))}`) : html``;
	return html`<li>${disclosure(rowTpl(trail), held, open, { concern: pageConcern("outline-node", key), onToggle: (opens) => lists.keep(key, opens) })}</li>`;
}

/** Returns the nodes at `addresses` as an outline, beneath the last node of `above` where a reader came from one. */
export const outlineTpl = (outline: TOutline, addresses: readonly string[], above: TTrail = []): TemplateResult =>
	html`<ul class="outline">${repeat(
		addresses,
		(address) => address,
		(address) => nodeTpl(outline, [...above, address]),
	)}</ul>`;
