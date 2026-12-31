/**
 * What the graph scene shows, derived from what it is given: the visible model, and the hash of the inputs that model and
 * its placement read. A repaint compares the hash before it builds a model, so a batch that leaves the visible set as it
 * was doesn't build one (PF31).
 */
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import type { GraphModel, TNodeNotes } from "../../../domains/graph-model.js";
import { buildGraphModelFromQuads } from "../../../derivations/graph-model.js";
import { REFERENCE_MARK } from "@haibun/core/lib/records/domains/unit.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { REFERENCE_CAUSE_FIELD } from "../../derivations/reference.js";
import type { TUnresolved } from "../../derivations/task-states.js";
import { recordsAbout, type TGraphAbout } from "./about.js";
import { stableHash } from "./model-hash.js";

/** What the visible model reads: the quads and clusters, the types and predicates hidden, the prune, and the site. */
type TVisibleModelInput = {
	/** The time-visible slice of the snapshot: the cursor has already hidden what is not yet current. */
	quads: readonly TQuad[];
	clusters: readonly TCluster[];
	/** Node types the person put away: a whole named graph goes, including instrumentation, which is a chip like any other. */
	hiddenGraphs: readonly string[];
	/** Predicates the person put away: a node whose every edge is hidden is edgeless for the prune. */
	hiddenPredicates: readonly string[];
	/** Drop the nodes that links don't connect: a graph of unconnected chips shows less than the connections between them. */
	prune: boolean;
	/** The record the graph is about, where it is about one: the prune then drops what isn't on its way (`recordsAbout`). */
	about: TGraphAbout | undefined;
	site?: string;
	roleRels: readonly string[];
	groupRels: readonly string[];
	/** The records the quads name that the store doesn't hold, which the graph draws as reference nodes beside the records that name them. */
	references: readonly TUnresolved[];
	/** What the view states on its nodes. */
	nodeNotes: TNodeNotes;
};

/** The scene's inputs: what the visible model reads, and what places it, the view, its layout options and the time cursor. */
export type TSceneData = TVisibleModelInput & {
	viewType: string;
	/** The layout options a view reads, each a word or a switch. */
	options: Readonly<Record<string, string | boolean>>;
	timeCursor: number | null;
};

/**
 * Returns `model` with a node for each record of `references` that a held task requires, and an edge from each such task to it. A reference node
 * is typed by its record's type, titled by its id, marked `REFERENCE_MARK`, and holds the cause its read states, from which a view
 * draws the statement of the reference. A reference of a hidden type isn't drawn.
 */
function withReferences(model: GraphModel, references: readonly TUnresolved[], hidden: ReadonlySet<string>): GraphModel {
	const held = new Set(model.nodes.map((node) => node.id));
	const shown = references.filter(({ persistedAs, id }) => !hidden.has(persistedAs) && !held.has(id));
	const edges = shown.flatMap(({ id, requiredBy }) =>
		requiredBy
			.filter((task) => held.has(task.id) && !hidden.has(task.persistedAs))
			.map((task) => ({ from: task.id, to: id, predicate: LinkRelations.INTERVAL_AFTER.rel, graph: task.persistedAs })),
	);
	const pointedAt = new Set(edges.map((edge) => edge.to));
	const nodes = shown
		.filter(({ id }) => pointedAt.has(id))
		.map(({ persistedAs, id, cause }) => ({ id, type: persistedAs, displayLabel: id, properties: { [REFERENCE_MARK]: true, [REFERENCE_CAUSE_FIELD]: cause } }));
	return nodes.length === 0 ? model : { nodes: [...model.nodes, ...nodes], edges: [...model.edges, ...edges] };
}

/** Returns `nodes` with each one of `notes` titled by its note. */
const withNotes = (nodes: GraphModel["nodes"], notes: TNodeNotes): GraphModel["nodes"] =>
	nodes.map((node) => {
		const note = notes.get(node.id);
		return note === undefined ? node : { ...node, displayLabel: note.title, note };
	});

/** Returns whether an edge says more than the note of the node it leads from, which names the records it states by their ids. */
const beyondNotes = (notes: TNodeNotes) => {
	const named = new Map([...notes].map(([id, { names }]) => [id, new Set(names.map(({ record }) => record.id))]));
	return ({ from, to }: GraphModel["edges"][number]): boolean => named.get(from)?.has(to) !== true;
};

/** Returns whether an edge is between two of the records of `nodes`: the node that stands for the records a sample leaves out links to records it says nothing of. */
const betweenRecords = (nodes: GraphModel["nodes"]) => {
	const omitted = new Set(nodes.flatMap(({ id, isCluster }) => (isCluster === true ? [id] : [])));
	return ({ from, to }: GraphModel["edges"][number]): boolean => !omitted.has(from) && !omitted.has(to);
};

/** The visible model and how many nodes prune took out of it. */
type TVisibleGraph = { model: GraphModel; pruned: number };

/**
 * The one derivation of what is shown, in the order the filters compose: hidden types out, the reference nodes in, hidden predicates out,
 * then the edges a node's note states, then the prune over what is left. Every consumer reads it (the draw, the sequence mapper, the still image, the
 * JSON-LD, the accessible document), so one filter shows the same graph in every medium.
 */
export function visibleGraph({
	quads,
	clusters,
	hiddenGraphs,
	hiddenPredicates,
	prune,
	about,
	site,
	roleRels,
	groupRels,
	references,
	nodeNotes,
}: TVisibleModelInput): TVisibleGraph {
	const hidden = new Set(hiddenGraphs);
	let built = withReferences(
		buildGraphModelFromQuads(
			quads.filter((q) => !hidden.has(q.namedGraph)),
			{ clusters: clusters.filter((c) => !hidden.has(c.type)), roleRels, groupRels, site },
		),
		references,
		hidden,
	);
	if (hiddenPredicates.length) {
		const hiddenPred = new Set(hiddenPredicates);
		built = { ...built, edges: built.edges.filter((e) => !hiddenPred.has(e.predicate)) };
	}
	// A record depicts itself by an `image` edge to the record that holds its picture, so a presenter reads the depiction
	// from the node's properties beside its own literals. The first such edge wins, as a repeated literal would.
	{
		const byId = new Map(built.nodes.map((node) => [node.id, node]));
		for (const edge of built.edges) {
			if (edge.predicate !== LinkRelations.IMAGE.rel) continue;
			const source = byId.get(edge.from);
			if (source !== undefined && source.properties[edge.predicate] === undefined) source.properties[edge.predicate] = edge.to;
		}
	}
	built = { ...built, nodes: withNotes(built.nodes, nodeNotes) };
	let pruned = 0;
	if (prune) {
		// A record that notes alone link is stated by them, so it takes no node. One that another record links has a node, and each edge to it is then drawn, a note's too.
		const linking = built.edges.filter(beyondNotes(nodeNotes));
		const shown =
			about === undefined
				? new Set([...[...nodeNotes].flatMap(([id, { names }]) => (names.length > 0 ? [id] : [])), ...linking.flatMap(({ from, to }) => [from, to])])
				: recordsAbout(about, linking.filter(betweenRecords(built.nodes)), nodeNotes);
		const kept = built.nodes.filter((n) => shown.has(n.id));
		pruned = built.nodes.length - kept.length;
		built = { nodes: kept, edges: built.edges.filter(({ from, to }) => shown.has(from) && shown.has(to)) };
	}
	return { model: built, pruned };
}

/** The visible model of `visibleGraph`, without the count of the nodes prune took out. */
export const visibleGraphModel = (input: TVisibleModelInput): GraphModel => visibleGraph(input).model;

/** The hash of each quad and cluster hashed so far. A record's statement is never changed in place, so each is written out once and not for every repaint, of which a step of the reader's asks for several. */
const statementHashes = new WeakMap<object, string>();
const statementHash = (statement: TQuad | TCluster): string => {
	const held = statementHashes.get(statement);
	if (held !== undefined) return held;
	const hash = String(stableHash((mix) => mix(JSON.stringify(statement))));
	statementHashes.set(statement, hash);
	return hash;
};

/** The hash of the scene's inputs, over the quads and clusters of the types shown, so a batch that brings only quads of a
 *  hidden type hashes as the scene it leaves unchanged. */
export function sceneDataHash(data: TSceneData): number {
	const hidden = new Set(data.hiddenGraphs);
	return stableHash((mix) => {
		for (const q of data.quads) if (!hidden.has(q.namedGraph)) mix(statementHash(q));
		for (const c of data.clusters) if (!hidden.has(c.type)) mix(statementHash(c));
		mix(
			JSON.stringify([
				data.hiddenGraphs,
				data.hiddenPredicates,
				data.prune,
				data.about,
				data.site,
				data.roleRels,
				data.groupRels,
				data.references,
				[...data.nodeNotes],
				data.viewType,
				data.options,
				data.timeCursor,
			]),
		);
	});
}
