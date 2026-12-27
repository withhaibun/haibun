/**
 * The order a graph states itself in, for a reader who is not looking at it.
 *
 * A reader's question about a graph concerns the node they are on and the nodes it connects. The scene holds that node,
 * so it states those statements first and the rest in the order it drew them. The harvest sets how many of them travel,
 * and the window sets how many reach a model; both keep what arrives first, so this sets the order and the harvest and
 * the window don't depend on what a graph is.
 */
import { RPC_METHOD } from "../../../domains/elements.js";
import { reads, type TLink } from "../../domains/links.js";
import type { TTimeWindow } from "@haibun/core/lib/records/domains/time-window.js";
import { sampleSelecting } from "../../../domains/graph-view.js";
import type { AccessQueryLevel } from "@haibun/core/lib/domains/resources.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { REFUSAL_CAUSE, type TRefusalCause } from "@haibun/core/lib/domains/refusal.js";
import { counted, statedRecords } from "@haibun/core/lib/domains/hypermedia.js";
import { accessScopeText, type TAccessScope } from "../../derivations/access.js";
import type { GraphSceneChangedDetail } from "../domains/scene-model.js";
import type { TDrawing } from "../domains/drawing.js";
import type { TReadSoFar } from "./snapshot-parts.js";

/** What the refusal of a step the sample holds without its label names as the holder of the labelled steps. */
const LABELLED_SAMPLE = "the labelled sample";

type TStated = Pick<TQuad, "subject" | "object">;

/** The statements about `on` first, then the rest in the order they were drawn. */
export function statedAboutFirst<T extends TStated>(stated: readonly T[], on: string | null): T[] {
	if (on === null) return [...stated];
	const about: T[] = [];
	const rest: T[] = [];
	for (const one of stated) (one.subject === on || one.object === on ? about : rest).push(one);
	return [...about, ...rest];
}

/** The call that reads every statement a graph draws, as the view read them: a reader carrying part of a graph asks for
 *  the rest rather than answering from a part it cannot tell is partial. */
export const readsEveryStatement = ({ perTypeLimit, accessLevel, window }: { perTypeLimit: number; accessLevel: AccessQueryLevel; window: TTimeWindow | undefined }): TLink =>
	reads(RPC_METHOD.CLUSTERED_QUADS, { perTypeLimit, ...sampleSelecting(accessLevel, {}, window) }, "every statement this graph draws");

/** The latest step the visible quads hold, as the status line states it: its display label, or null where the step type isn't shown or
 *  its sample is empty, or the refusal of a sample that holds the step without its label, which a read of the sample again remedies. */
export type TLatestStep = { label: string | null } | { refused: TRefusalCause };

/** The latest step of the SeqPath quads `visibleQuads` holds, by its timestamp, labelled as the step type's cluster in `clusters` labels it. */
export function latestStep(clusters: readonly TCluster[], visibleQuads: readonly TQuad[]): TLatestStep {
	const steps = clusters.find((c) => c.type === SEQ_PATH_LABEL);
	if (steps === undefined || steps.sampledSubjects.length === 0) return { label: null };
	const sampled = new Set(steps.sampledSubjects);
	let latest: { subject: string; timestamp: number } | undefined;
	for (const q of visibleQuads)
		if (q.namedGraph === SEQ_PATH_LABEL && sampled.has(q.subject) && (latest === undefined || q.timestamp > latest.timestamp))
			latest = { subject: q.subject, timestamp: q.timestamp };
	if (latest === undefined) return { label: null };
	const label = steps.displayLabels[latest.subject];
	return label === undefined ? { refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: SEQ_PATH_LABEL, id: latest.subject }, holder: LABELLED_SAMPLE } } : { label };
}

/** A statement the visible graph draws, as the system's own statement projection states it. */
type TDrawnStatement = Pick<TQuad, "subject" | "predicate" | "object" | "namedGraph">;

/** The visible graph as one JSON-LD node, which a copy and a summary for a model both read, so what a person copies and what the model
 *  reads are the same data. Its members are the statement projection that getClusteredQuads serves and a chat's batching reads. */
export type TVisibleGraphLd = {
	"@id": string;
	name: string;
	nodeCount: number;
	edgeCount: number;
	totalItems: number;
	typesHeld: { type: string; held: number; drawn: number }[];
	items: TDrawnStatement[];
};

/** Returns the visible graph of `drawn` nodes and edges as JSON-LD: the statements of each graph the view doesn't hide, the counts
 *  of the nodes and edges they project, so a reader has them without deriving them, and how many records the store holds of each
 *  type the graph read beside how many the view draws, since a type drawn in part, or hidden, still has every record it holds. */
export function visibleGraphLd(
	drawn: { nodes: number; edges: number },
	model: { visibleQuads: readonly TQuad[]; hiddenGraphs: readonly string[]; clusters: readonly TCluster[] },
): TVisibleGraphLd {
	const hidden = new Set(model.hiddenGraphs);
	const quads = model.visibleQuads.filter((q) => !hidden.has(q.namedGraph));
	return {
		"@id": "view:graph",
		name: "visible graph",
		nodeCount: drawn.nodes,
		edgeCount: drawn.edges,
		totalItems: quads.length,
		typesHeld: model.clusters.map((c) => ({ type: c.type, held: c.totalCount, drawn: hidden.has(c.type) ? 0 : c.sampledCount })),
		items: quads.map(({ subject, predicate, object, namedGraph }) => ({ subject, predicate, object, namedGraph })),
	};
}

/** What the status line states of what the graph shows: what the graph omits, where it does, since a reader weighs a drawing by what it leaves out; the part
 *  it leads with, which is how many records it has read while its read is in progress, and then its nodes; and the rest, which is its nodes during a read, the references among its nodes
 *  that the store doesn't hold, its edges and their types, how many of its edges the group boxes draw, the nodes that prune removes where
 *  prune is set, and the access of its records, once for the graph. */
export function statedCountParts(
	c: GraphSceneChangedDetail["counts"],
	prune: boolean,
	access: TAccessScope,
	reading?: TReadSoFar,
): { omitted?: string; lead: string; rest: string[] } {
	const nodes = `${c.nodes} nodes`;
	const references = c.references > 0 ? [`${c.references} ${c.references === 1 ? "reference" : "references"}`] : [];
	const levels = accessScopeText(access);
	const rest = [
		...(reading === undefined ? [] : [nodes]),
		...references,
		`${c.edges} edges (${c.relTypes} ${c.relTypes === 1 ? "type" : "types"})`,
		...(c.asGroups > 0 ? [`${c.asGroups} drawn as groups`] : []),
		...(prune ? [`${c.pruned} pruned`] : []),
		...(levels === "" ? [] : [levels]),
	];
	if (reading !== undefined) return { lead: `${statedRecords(counted(reading.of), reading.read)} read`, rest };
	return { ...(c.omitted.total > 0 ? { omitted: `${statedRecords(c.omitted)} omitted` } : {}), lead: nodes, rest };
}

/** The status line's counts as one line, what the graph omits first. */
export function statedCounts(c: GraphSceneChangedDetail["counts"], prune: boolean, access: TAccessScope, reading?: TReadSoFar): string {
	const { omitted, lead, rest } = statedCountParts(c, prune, access, reading);
	return [...(omitted === undefined ? [] : [omitted]), lead, ...rest].join(" · ");
}

/** What the graph's status line states of its drawing: where the browser hands the renderer no adapter, what the browser lacks, since
 *  nothing of the graph reaches the screen to count; where it hands one, the counts of what the scene draws. The two readings differ by
 *  more than their numbers, so a reader and a feature keep a graph that was never drawn apart from one whose store holds nothing. */
export function statedDrawing(drawing: TDrawing, counts: GraphSceneChangedDetail["counts"] | null, prune: boolean, access: TAccessScope, reading?: TReadSoFar): string {
	if (!drawing.draws) return `the browser gives this graph ${drawing.lacks}, so the graph can't be shown`;
	return counts === null ? "" : statedCounts(counts, prune, access, reading);
}
