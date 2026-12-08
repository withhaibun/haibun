/**
 * The threads and tallies of a concern: the edges that thread a record under another of its type, the records a card counts, the
 * types whose changes change a card, and the checks of a type's tallies and index view against the catalog.
 */
import { HAS_BODY_EDGE, INDEX_LAYOUT, isReplyEdge, isSubPropertyOf, RESOURCE_LABEL, isWaypointOffer, waypointInputOf, type TIncomingTally } from "./resources.js";
import type { THypermediaConcern } from "./hypermedia.js";

/** An outgoing edge of a concern, as the catalog states it. */
type TEdgeConcern = THypermediaConcern["edges"][string];

/** Returns whether the edge `edge` of the type `label` reaches a record of that type, under which a record of it threads. */
/** Whether `edge` reaches a record of the type `label`: it names the type, or reaches a record of any type. */
export const reachesItsType = (label: string, edge: Pick<TEdgeConcern, "targets">): boolean => edge.targets.includes(label) || edge.targets.includes(RESOURCE_LABEL);

/** The order of a threaded type's page by thread, which a read names as its sort: each thread's records together, the threads
 *  ordered by the latest time among their records, newest first, and a thread's records by their own time, oldest first. */
export const THREAD_ORDER = "lastReplyAt";

/** Returns the edges that thread a record of `concern`'s type under another of its type: the edges its index declares, else each of its
 *  reply edges (`isReplyEdge`) that reaches a record of the type. */
export function threadEdgesOf(concern: { label: string; index?: THypermediaConcern["index"]; edges: Readonly<Record<string, Pick<TEdgeConcern, "rel" | "targets">>> }): string[] {
	const declared = concern.index?.threadEdges;
	if (declared !== undefined) return [...declared];
	return Object.entries(concern.edges).flatMap(([field, edge]) => (isReplyEdge(edge.rel) && reachesItsType(concern.label, edge) ? [field] : []));
}

/** Returns the fields a type's index declares for the slots of a card's header: the actor, the scope and the headline, each present where declared.
 *  Every reader of a card's slots, the check of the declaration and a page's card, reads them here. */
// X-DECISION: the card slots are declared once, in the index view (`TIndexView.cardSlots`), and read through this function, as the thread edges are read through `threadEdgesOf`.
export const cardSlotsOf = (concern: { index?: THypermediaConcern["index"] }): NonNullable<NonNullable<THypermediaConcern["index"]>["cardSlots"]> => concern.index?.cardSlots ?? {};

/** The label of the tally of a type's replies, which the index counts where a type threads by a reply edge. */
export const REPLIES_TALLY_LABEL = "Replies";

/** Returns the edges of `from` that a tally over `tally.edgeRel` counts: each edge of that rel, and each of a rel below it, since an
 *  edge of a sub-property is an edge of the property it is below (`rdfs:subPropertyOf`), as every other match of a rel reads it. */
export function tallyEdgesOf(from: Pick<THypermediaConcern, "edges">, tally: Pick<TIncomingTally, "edgeRel">): string[] {
	return Object.entries(from.edges).flatMap(([field, edge]) => (edge.rel === tally.edgeRel || isSubPropertyOf(edge.rel, tally.edgeRel) ? [field] : []));
}

/** Returns the edges of `from` that a tally counts and that reach a record of the type `label`, so a count joins those edges alone. */
export function tallyEdgesReaching(from: Pick<THypermediaConcern, "edges">, tally: Pick<TIncomingTally, "edgeRel">, label: string): string[] {
	return tallyEdgesOf(from, tally).filter((field) => {
		const edge = from.edges[field];
		return edge !== undefined && reachesItsType(label, edge);
	});
}

/** Returns the tallies a card of `concern`'s type counts: the ones it declares, and a tally of the records of its type that thread
 *  under it for each rel of its thread edges that a declared tally of its type doesn't count. Thread edges of one rel take one tally,
 *  named by the first of them. */
export function talliesOf(concern: Pick<THypermediaConcern, "label" | "edges" | "index" | "incomingTallies">): TIncomingTally[] {
	const declared = concern.incomingTallies;
	const counted = new Set(declared.filter(({ fromLabel }) => fromLabel === concern.label).flatMap((tally) => tallyEdgesOf(concern, tally)));
	const threads = threadEdgesOf(concern);
	const rels = new Set<string>();
	const threading = Object.entries(concern.edges).flatMap(([field, edge]) => {
		if (!threads.includes(field) || counted.has(field) || rels.has(edge.rel)) return [];
		rels.add(edge.rel);
		return [{ id: field, fromLabel: concern.label, edgeRel: edge.rel, label: isReplyEdge(edge.rel) ? REPLIES_TALLY_LABEL : field }];
	});
	return [...declared, ...threading];
}

/** Returns the types whose records a card of `concern`'s type reads: the type's own, the bodies its records hold, the records its tallies
 *  count, and the types whose changes its links state they follow. A change to a record of any of them changes a card. */
export function cardReadsOf(concern: Pick<THypermediaConcern, "label" | "edges" | "index" | "incomingTallies" | "links">): string[] {
	const bodies = Object.values(concern.edges).flatMap((edge) => (edge.rel === HAS_BODY_EDGE ? edge.targets : []));
	const changing = Object.values(concern.links).flatMap((link) => (link.changedBy === undefined ? [] : link.changedBy));
	return [...new Set([concern.label, ...bodies, ...talliesOf(concern).map(({ fromLabel }) => fromLabel), ...changing])];
}

/** Throws where a tally of `concern`'s type names a type, an edge or a property the catalog doesn't hold, a link the type doesn't
 *  offer, or an id another of its tallies holds, the replies `talliesOf` adds among them. */
export function assertTallies(concern: THypermediaConcern, persisted: Readonly<Record<string, THypermediaConcern>>): void {
	const seen = new Set<string>();
	for (const { id } of talliesOf(concern)) {
		if (seen.has(id)) throw new Error(`the tally ${id} of ${concern.label} has the id of another of its tallies, or of the replies it threads by`);
		seen.add(id);
	}
	for (const tally of concern.incomingTallies) {
		const where = `the tally ${tally.id} of ${concern.label}`;
		const from = persisted[tally.fromLabel];
		if (from === undefined) throw new Error(`${where} counts ${tally.fromLabel} records, a type the catalog doesn't hold`);
		if (tallyEdgesReaching(from, tally, concern.label).length === 0)
			throw new Error(`${where} counts ${tally.fromLabel} records by ${tally.edgeRel}, and ${tally.fromLabel} doesn't declare an edge of it to ${concern.label}`);
		const groupEdge = tally.groupBy === undefined ? undefined : from.edges[tally.groupBy];
		if (tally.groupBy !== undefined && from.properties[tally.groupBy] === undefined && groupEdge?.functional !== true)
			throw new Error(`${where} groups by ${tally.groupBy}, which isn't a property or a functional edge of ${tally.fromLabel}`);
		if (tally.actorEdgeRel !== undefined && tallyEdgesOf(from, { edgeRel: tally.actorEdgeRel }).length === 0)
			throw new Error(`${where} names the actor edge ${tally.actorEdgeRel}, which ${tally.fromLabel} doesn't declare`);
		const unoffered = [tally.actLink, tally.undoLink].filter((link): link is string => link !== undefined && concern.links[link] === undefined);
		if (unoffered.length > 0) throw new Error(`${where} names the link ${unoffered.join(", ")}, which ${concern.label} doesn't offer`);
		assertTallyInputs(where, concern, tally);
	}
}

/** Throws where a tally's act link doesn't take the value the tally sends, or its undo link doesn't take the caller's own record. An
 *  act sends `actValue`, or the group's value where the tally groups. A waypoint's call takes a value where its outcome leaves an input
 *  open; another call's step takes the value in its open input, so a tally that names it states the value. */
function assertTallyInputs(where: string, concern: Pick<THypermediaConcern, "links">, tally: TIncomingTally): void {
	const act = tally.actLink === undefined ? undefined : concern.links[tally.actLink];
	const sends = tally.actValue !== undefined || tally.groupBy !== undefined;
	if (act !== undefined && isWaypointOffer(act) && sends !== (waypointInputOf(act) !== undefined))
		throw new Error(
			`${where} ${sends ? "sends a value to" : "doesn't send a value to"} the waypoint "${act.waypoint}", whose call ${sends ? "doesn't leave" : "leaves"} an input open`,
		);
	if (act !== undefined && !isWaypointOffer(act) && !sends) throw new Error(`${where} names actLink, and states the value its act sends in actValue, or groups by it`);
	const undo = tally.undoLink === undefined ? undefined : concern.links[tally.undoLink];
	if (undo !== undefined && isWaypointOffer(undo) && waypointInputOf(undo) === undefined)
		throw new Error(`${where} undoes through the waypoint "${undo.waypoint}", whose call doesn't leave an input open for the caller's own record`);
}

/** Throws where the index declaration of the type `label` names a thread edge or a card slot the type doesn't declare, a thread edge
 *  that doesn't reach a record of the type, or a thread default without a thread edge. */
export function assertIndexView(concern: Pick<THypermediaConcern, "label" | "domainKey" | "edges" | "properties" | "index">): void {
	const { label, domainKey, index } = concern;
	if (index === undefined) return;
	for (const field of index.threadEdges === undefined ? [] : index.threadEdges) {
		const edge = concern.edges[field];
		if (edge === undefined) throw new Error(`persisted domain "${label}" (${domainKey}) threads by "${field}", which isn't one of its edges`);
		if (!reachesItsType(label, edge))
			throw new Error(`persisted domain "${label}" (${domainKey}) threads by "${field}", which reaches ${edge.targets.join(", ")} and not a ${label}`);
	}
	if (index.defaultLayout === INDEX_LAYOUT.thread && threadEdgesOf(concern).length === 0)
		throw new Error(`persisted domain "${label}" (${domainKey}) opens its index as a thread, and doesn't have an edge that reaches a ${label}: declare one in index.threadEdges`);
	for (const field of Object.values(cardSlotsOf(concern)))
		if (concern.properties[field] === undefined && concern.edges[field] === undefined)
			throw new Error(`persisted domain "${label}" (${domainKey}) shows "${field}" on its cards, which isn't one of its properties or edges`);
	const record = index.record === undefined ? [] : index.record;
	for (const field of record)
		if (concern.properties[field] === undefined && concern.edges[field] === undefined)
			throw new Error(`persisted domain "${label}" (${domainKey}) shows "${field}" first in its record pane, which isn't one of its properties or edges`);
	if (new Set(record).size < record.length) throw new Error(`persisted domain "${label}" (${domainKey}) names a field twice in index.record; name each field once`);
}

/** Returns the properties and edges a record pane of `concern`'s type shows first, in order: the fields its index states in `record`,
 *  or, where it doesn't state them, every property and then every edge in the order the type declares them. */
export const primaryFieldsOf = (concern: Pick<THypermediaConcern, "properties" | "edges" | "index">): readonly string[] =>
	concern.index?.record === undefined ? [...Object.keys(concern.properties), ...Object.keys(concern.edges)] : concern.index.record;
