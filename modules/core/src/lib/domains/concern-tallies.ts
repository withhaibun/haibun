/**
 * The threads and tallies of a concern: the edges that thread a record under another of its type, the records a card counts, the
 * types whose changes change a card, and the checks of a type's tallies and index view against the catalog.
 */
import { HAS_BODY_EDGE, INDEX_LAYOUT, isReplyEdge, isSubPropertyOf, RESOURCE_LABEL, isWaypointOffer, waypointInputOf, type TIncomingTally } from "./resources.js";
import type { THypermediaConcern } from "./hypermedia.js";
import type { TLinkedFrom } from "./index-view.js";
import { persistedDomainNamed } from "./context-terms.js";

/** An outgoing edge of a concern, as the catalog states it. */
type TEdgeConcern = THypermediaConcern["edges"][string];

/** What a card of a type reads of its concern: its edges, its properties, what titles its records, how its index shows it and its tallies. A store states them of
 *  each type it reads, and a catalog's concern states them among the rest. */
export type TCardConcern = Pick<THypermediaConcern, "label" | "index" | "incomingTallies" | "displayLabel"> & {
	edges: Readonly<Record<string, Pick<TEdgeConcern, "rel" | "targets">>>;
	properties: Readonly<Record<string, unknown>>;
};

/** Whether `edge` reaches a record of the type `label`: it names the type, or reaches a record of any type. */
export const reachesItsType = (label: string, edge: Pick<TEdgeConcern, "targets">): boolean => edge.targets.includes(label) || edge.targets.includes(RESOURCE_LABEL);

/** The order of a threaded type's page by thread, which a read names as its sort: each thread's records together, the threads
 *  ordered by the latest time among their records, newest first, and a thread's records by their own time, oldest first. */
export const THREAD_ORDER = "lastReplyAt";

/** Returns the edges that thread a record of `concern`'s type under another of its type: the edges its index declares, else each of its
 *  reply edges (`isReplyEdge`) that reaches a record of the type. */
export function threadEdgesOf(concern: Pick<TCardConcern, "label" | "index" | "edges">): string[] {
	const declared = concern.index?.threadEdges;
	if (declared !== undefined) return [...declared];
	return Object.entries(concern.edges).flatMap(([field, edge]) => (isReplyEdge(edge.rel) && reachesItsType(concern.label, edge) ? [field] : []));
}

/** Returns the fields a type's index declares for the slots of a card's header: the actor, the scope and the headline, each present where declared.
 *  Every reader of a card's slots, the check of the declaration and a page's card, reads them here. */
// X-DECISION: the card slots are declared once, in the index view (`TIndexView.cardSlots`), and read through this function, as the thread edges are read through `threadEdgesOf`.
export const cardSlotsOf = (concern: { index?: THypermediaConcern["index"] }): NonNullable<NonNullable<THypermediaConcern["index"]>["cardSlots"]> => concern.index?.cardSlots ?? {};

/** The label of the tally of a type's replies, which the index counts where a type threads by a reply edge. */
export const REPLIES_TALLY_LABEL = "Responses";

/** Returns the edges of `from` that a tally over `tally.edgeRel` counts: each edge of that rel, and each of a rel below it, since an
 *  edge of a sub-property is an edge of the property it is below (`rdfs:subPropertyOf`), as every other match of a rel reads it. */
export function tallyEdgesOf(from: Pick<TCardConcern, "edges">, tally: Pick<TIncomingTally, "edgeRel">): string[] {
	return Object.entries(from.edges).flatMap(([field, edge]) => (edge.rel === tally.edgeRel || isSubPropertyOf(edge.rel, tally.edgeRel) ? [field] : []));
}

/** Returns the edges of `from` that a tally counts and that reach a record of the type `label`, so a count joins those edges alone. */
export function tallyEdgesReaching(from: Pick<TCardConcern, "edges">, tally: Pick<TIncomingTally, "edgeRel">, label: string): string[] {
	return tallyEdgesOf(from, tally).filter((field) => {
		const edge = from.edges[field];
		return edge !== undefined && reachesItsType(label, edge);
	});
}

/** Returns the tallies a card of `concern`'s type counts: the ones it declares, and a tally of the records of its type that thread
 *  under it for each rel of its thread edges that a declared tally of its type doesn't count. Thread edges of one rel take one tally,
 *  named by the first of them. */
export function talliesOf(concern: Pick<TCardConcern, "label" | "edges" | "index" | "incomingTallies">): TIncomingTally[] {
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

/** The name of a tally in the messages that refuse it: its id and the type it tallies. */
export const tallyWhere = (id: string, label: string): string => `the tally ${id} of ${label}`;

/** The refusal of a tally id that the type's tallies use twice, which says where the id is held twice. */
export const tallyIdUsedTwiceRefusal = (id: string, label: string): string =>
	`the tally id ${id} is used twice on ${label}: by two of its tallies, or by one tally and the replies tally that its thread adds`;

/** The refusal of a tally that counts records of a type no persisted type is declared as. */
export const tallyTypeUndeclaredRefusal = (where: string, fromLabel: string): string => `${where} counts ${fromLabel} records, and no persisted type ${fromLabel} is declared`;

/** The refusal of a tally whose type declares no edge with the tally's rel to the type the tally counts. */
export const tallyNoEdgeRefusal = (where: string, fromLabel: string, edgeRel: string, label: string): string =>
	`${where} counts ${fromLabel} records by ${edgeRel}, but ${fromLabel} declares no edge with that rel to ${label}`;

/** The refusal of a tally grouped by a field that is neither a property nor a functional edge of the type it counts. */
export const tallyGroupByRefusal = (where: string, groupBy: string, fromLabel: string): string =>
	`${where} groups by ${groupBy}, which isn't a property or a functional edge of ${fromLabel}`;

/** The refusal of a tally whose actor edge the type it counts doesn't declare. */
export const tallyActorEdgeRefusal = (where: string, actorEdgeRel: string, fromLabel: string): string =>
	`${where} uses the actor edge ${actorEdgeRel}, which ${fromLabel} doesn't declare`;

/** The refusal of a tally that names a link the type `label` doesn't declare in its links. */
export const tallyUnofferedLinkRefusal = (where: string, link: string, label: string): string => `${where} uses the link ${link}, which ${label} doesn't declare in its links`;

/** The refusal of an act link a tally names with no value to send, which says how to send one. */
export const tallyActLinkWithoutValueRefusal = (where: string): string =>
	`${where} declares actLink without a value to send. Add actValue, or add groupBy so that the group's value is sent`;

/** The refusal of a tally whose value doesn't fit its waypoint's call, which says whether the call has an input to take it. */
export const waypointValueRefusal = (where: string, sends: boolean, waypoint: string): string =>
	`${where} ${sends ? "sends a value to" : "sends no value to"} the waypoint "${waypoint}", whose call ${sends ? "has no unfilled input to take it" : "has an unfilled input that needs one"}`;

/** The refusal of a thread edge the type doesn't declare among its edges. */
export const threadUnknownEdgeRefusal = (label: string, domainKey: string, field: string): string =>
	`${persistedDomainNamed(label, domainKey)} threads by "${field}", which isn't one of its edges`;

/** The refusal of a thread edge that reaches a type other than the one it threads, which names its targets. */
export const threadNotReachingRefusal = (label: string, domainKey: string, field: string, targets: string): string =>
	`${persistedDomainNamed(label, domainKey)} threads by "${field}", an edge to ${targets}, and a thread edge must link to another ${label}`;

/** The refusal of an index that opens as a thread where the type declares no thread edge. */
export const threadDefaultWithoutEdgeRefusal = (label: string, domainKey: string): string =>
	`${persistedDomainNamed(label, domainKey)} opens its index as a thread but has no edge to another ${label}. Declare one in index.threadEdges`;

/** The refusal of a card slot that names neither a property nor an edge of the type. */
export const cardSlotUnknownRefusal = (label: string, domainKey: string, field: string): string =>
	`${persistedDomainNamed(label, domainKey)} shows "${field}" on its cards, which isn't one of its properties or edges`;

/** The refusal of a record pane field that names neither a property nor an edge of the type. */
export const recordPaneUnknownRefusal = (label: string, domainKey: string, field: string): string =>
	`${persistedDomainNamed(label, domainKey)} shows "${field}" first in its record pane, which isn't one of its properties or edges`;

/** The refusal of a record pane that lists one field twice. */
export const recordFieldTwiceRefusal = (label: string, domainKey: string): string =>
	`${persistedDomainNamed(label, domainKey)} lists a field twice in index.record. List each field once`;

/** Throws where a tally of `concern`'s type names a type, an edge or a property the catalog doesn't hold, an act the type doesn't offer, an
 *  undo the type it counts doesn't offer, or an id another of its tallies holds, the replies `talliesOf` adds among them. */
export function assertTallies(concern: THypermediaConcern, persisted: Readonly<Record<string, THypermediaConcern>>): void {
	const seen = new Set<string>();
	for (const { id } of talliesOf(concern)) {
		if (seen.has(id)) throw new Error(tallyIdUsedTwiceRefusal(id, concern.label));
		seen.add(id);
	}
	for (const tally of concern.incomingTallies) {
		const where = tallyWhere(tally.id, concern.label);
		const from = persisted[tally.fromLabel];
		if (from === undefined) throw new Error(tallyTypeUndeclaredRefusal(where, tally.fromLabel));
		if (tallyEdgesReaching(from, tally, concern.label).length === 0) throw new Error(tallyNoEdgeRefusal(where, tally.fromLabel, tally.edgeRel, concern.label));
		const groupEdge = tally.groupBy === undefined ? undefined : from.edges[tally.groupBy];
		if (tally.groupBy !== undefined && from.properties[tally.groupBy] === undefined && groupEdge?.functional !== true)
			throw new Error(tallyGroupByRefusal(where, tally.groupBy, tally.fromLabel));
		if (tally.actorEdgeRel !== undefined && tallyEdgesOf(from, { edgeRel: tally.actorEdgeRel }).length === 0)
			throw new Error(tallyActorEdgeRefusal(where, tally.actorEdgeRel, tally.fromLabel));
		for (const [link, of] of [[tally.actLink, concern] as const, [tally.undoLink, from] as const])
			if (link !== undefined && of.links[link] === undefined) throw new Error(tallyUnofferedLinkRefusal(where, link, of.label));
		assertActInput(where, concern, tally);
	}
}

/** Throws where a tally's act link doesn't take the value the tally sends: `actValue`, or the group's value where the tally groups. A
 *  waypoint's call takes a value where its outcome leaves an input open; another call's step takes the value in its open input, so a tally
 *  that names it states the value. */
function assertActInput(where: string, concern: Pick<THypermediaConcern, "links">, tally: TIncomingTally): void {
	const act = tally.actLink === undefined ? undefined : concern.links[tally.actLink];
	const sends = tally.actValue !== undefined || tally.groupBy !== undefined;
	if (act !== undefined && isWaypointOffer(act) && sends !== (waypointInputOf(act) !== undefined)) throw new Error(waypointValueRefusal(where, sends, act.waypoint));
	if (act !== undefined && !isWaypointOffer(act) && !sends) throw new Error(tallyActLinkWithoutValueRefusal(where));
}

/** Throws where the index declaration of the type `label` names a thread edge or a card slot the type doesn't declare, a thread edge
 *  that doesn't reach a record of the type, or a thread default without a thread edge. */
export function assertIndexView(concern: Pick<THypermediaConcern, "label" | "domainKey" | "edges" | "properties" | "index">): void {
	const { label, domainKey, index } = concern;
	if (index === undefined) return;
	for (const field of index.threadEdges === undefined ? [] : index.threadEdges) {
		const edge = concern.edges[field];
		if (edge === undefined) throw new Error(threadUnknownEdgeRefusal(label, domainKey, field));
		if (!reachesItsType(label, edge)) throw new Error(threadNotReachingRefusal(label, domainKey, field, edge.targets.join(", ")));
	}
	if (index.defaultLayout === INDEX_LAYOUT.thread && threadEdgesOf(concern).length === 0) throw new Error(threadDefaultWithoutEdgeRefusal(label, domainKey));
	for (const field of Object.values(cardSlotsOf(concern)))
		if (concern.properties[field] === undefined && concern.edges[field] === undefined) throw new Error(cardSlotUnknownRefusal(label, domainKey, field));
	const record = index.record === undefined ? [] : index.record;
	for (const field of record) if (concern.properties[field] === undefined && concern.edges[field] === undefined) throw new Error(recordPaneUnknownRefusal(label, domainKey, field));
	if (new Set(record).size < record.length) throw new Error(recordFieldTwiceRefusal(label, domainKey));
}

/** The refusal of a record pane that lists first the links of an edge the other type doesn't declare to this one. */
export const linkedFromRefusal = (label: string, domainKey: string, { type, edge }: Pick<TLinkedFrom, "type" | "edge">): string =>
	`${persistedDomainNamed(label, domainKey)} lists first the links of ${type}'s edge ${edge}, and ${type} declares no such edge to a ${label}. Name an edge that ${type} declares to ${label} or to ${RESOURCE_LABEL} in index.linkedFrom`;

/** Throws where the index of `concern`'s type lists first the links of an edge that a type of the catalog doesn't declare to it. */
export function assertLinkedFrom({ label, domainKey, index }: THypermediaConcern, persisted: Readonly<Record<string, THypermediaConcern>>): void {
	for (const listed of index?.linkedFrom === undefined ? [] : index.linkedFrom) {
		const edge = persisted[listed.type]?.edges[listed.edge];
		if (edge === undefined || !reachesItsType(label, edge)) throw new Error(linkedFromRefusal(label, domainKey, listed));
	}
}

/** The refusal of a waypoint's call whose input names a record of a type no persisted type is declared as. */
export const inputTypeUndeclaredRefusal = (label: string, link: string, inputType: string): string =>
	`${label}'s link ${link} takes a ${inputType} in its input, and no persisted type ${inputType} is declared. Declare the type, or remove inputType from the link`;

/** Throws where a call that `concern`'s type offers takes, in its input, a record of a type the catalog doesn't hold. */
export function assertInputTypes({ label, links }: THypermediaConcern, persisted: Readonly<Record<string, THypermediaConcern>>): void {
	for (const [link, call] of Object.entries(links))
		if (isWaypointOffer(call) && call.inputType !== undefined && persisted[call.inputType] === undefined) throw new Error(inputTypeUndeclaredRefusal(label, link, call.inputType));
}

/** Returns the properties and edges a record pane of `concern`'s type shows first, in order: the fields its index states in `record`,
 *  or, where it doesn't state them, every property and then every edge in the order the type declares them. */
export const primaryFieldsOf = (concern: Pick<THypermediaConcern, "properties" | "edges" | "index">): readonly string[] =>
	concern.index?.record === undefined ? [...Object.keys(concern.properties), ...Object.keys(concern.edges)] : concern.index.record;
