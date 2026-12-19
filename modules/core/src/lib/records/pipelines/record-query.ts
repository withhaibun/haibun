/**
 * Reads the records a caller's query states: its class expression compiles to the filters a store's index runs, and where a part
 * needs entailment, the reasoner reads the members it entails and the read narrows to them. The page states where each part ran.
 */
import { proverOf, type TWorld } from "../../actuality/domains/world.js";
import { counted } from "../../domains/hypermedia.js";
import { errorDetail } from "../../domains/util.js";
import {
	DensityQuerySchema,
	GraphQuerySchema,
	type TDensityQuery,
	type TDensityRequest,
	type TGraphQuery,
	type TGraphQueryResult,
	type TRan,
	type TRecordQuery,
} from "../../steps/domains/quad-types.js";
import { allOf, manchesterOf } from "../domains/class-expression.js";
import { parseClassExpression } from "../derivations/class-expression.js";
import { compiledExpression } from "../derivations/compiled-expression.js";
import { filterableOf, readDeclarationsOf, recordKeyOf } from "../derivations/read-records.js";
import { readIdOf } from "../derivations/record-iri.js";
import { curieOf, NODE_KEY, referenceTo } from "../domains/unit.js";
import { TASK_STATES_FIELD, TASK_UNRESOLVED_FIELD, TASK_WAITS_FOR_FIELD, type TTaskReadRefusal } from "../domains/task-state.js";
import { itemAt } from "../../domains/item-at.js";
import { readTaskStates, taskTypes, type TTaskStatesPorts } from "./task-states.js";
import { recordsWithEdges, type TUnitWithEdges } from "./record-reads.js";
import { rowsWithStale } from "./stale-reads.js";
import { correctionsOfRecords } from "./corrections.js";
import { CORRECTED_FIELD, correctionRead, EDGES_FIELD } from "../domains/individual-with-edges.js";

/** A store's read of a compiled query: its page, or why the store refuses it. */
type TRecordRead = (query: TGraphQuery) => Promise<TGraphQueryResult | { refused: string }>;

/** Returns the parts of `expression` as the world's declarations compile them within `label`, or why it doesn't read. */
function compiledIn(world: TWorld, expression: string, label: string | undefined): ReturnType<typeof compiledExpression> | { refused: string } {
	try {
		return compiledExpression(parseClassExpression(expression), label, filterableOf(readDeclarationsOf(world.domains, world.runtime.records)));
	} catch (caught) {
		return { refused: errorDetail(caught) };
	}
}

/** Returns the count `request` states with its expression compiled to the filters a store's index counts by, or why it doesn't
 *  compile: a count reads the index alone, so a part the reasoner entails is refused. */
export function compiledDensity(world: TWorld, request: TDensityRequest): TDensityQuery | { refused: string } {
	const { expression, ...stated } = request;
	if (expression === undefined) return DensityQuerySchema.parse(stated);
	const compiled = compiledIn(world, expression, stated.label);
	if ("refused" in compiled) return compiled;
	if (compiled.entailed !== undefined)
		return {
			refused: `a count reads only the store's index and can't use the reasoner, which \`${compiled.ran.reasoner}\` needs. Count the members that \`individuals of\` returns instead.`,
		};
	return DensityQuerySchema.parse({ ...stated, filters: compiled.filters });
}

/** A caller's query compiled to a store's read: the read, where each part of its expression ran, and whether the members the
 *  reasoner entails are a floor; or that the members the reasoner entails are empty; or why it doesn't compile. */
type TCompiledRead = { query: TGraphQuery; ran?: TRan; floor: boolean } | { none: TRan } | { refused: string };

/** The refusal of a read narrowed by `expression`, which needs the reasoner, that names no type of record to return. */
export const unlabelledEntailmentRefusal = (expression: string): string =>
	`\`${expression}\` needs the reasoner, and this read doesn't say which type of record to return. Name the type of the records in label, or read them with \`individuals of\`.`;

/** Returns `query` compiled to a store's read: its expression's index part as filters, and a part that needs entailment as the
 *  members the reasoner entails, which needs a type. */
export async function compiledRead(world: TWorld, query: TRecordQuery): Promise<TCompiledRead> {
	const { expression, ...stated } = query;
	if (expression === undefined) return { query: GraphQuerySchema.parse(stated), floor: false };
	const compiled = compiledIn(world, expression, stated.label);
	if ("refused" in compiled) return compiled;
	const { label, filters, entailed, ran } = compiled;
	const narrowed = { ...stated, ...(label === undefined ? {} : { label }), filters };
	if (entailed === undefined) return { query: GraphQuerySchema.parse(narrowed), ran, floor: false };
	if (label === undefined) return { refused: unlabelledEntailmentRefusal(manchesterOf(entailed)) };
	const { members, truncated } = await proverOf(world).entailed(world, manchesterOf(allOf([{ named: label }, entailed])));
	const named = members.filter(({ persistedAs }) => persistedAs === label).map(({ id }) => id);
	// The reasoner's reads stopped at its ceiling, so the members it entails are a floor and so is the count.
	return named.length === 0 ? { none: ran } : { query: GraphQuerySchema.parse({ ...narrowed, named }), ran, floor: truncated.length > 0 };
}

/** Returns the page of the records `query` states, read through `read`, with where each part of its expression ran, or why it
 *  doesn't read. Each record that an invalidation states stale to the caller carries it under `STALE_FIELD`, read through `ports` over
 *  the page's records. Each record of a type that states an actionStatus carries its task states under `TASK_STATES_FIELD`, read through
 *  `ports` in one bounded read of the page's tasks, and each prerequisite it states that the store doesn't hold under
 *  `TASK_UNRESOLVED_FIELD`, or the page is refused with the read's refusal. A query that
 *  states `corrections` reads each record's held correction through `ports` in one bounded read of the page's claims, and each record
 *  carries it under `CORRECTED_FIELD`. */
export async function readRecordQuery(
	world: TWorld,
	query: TRecordQuery,
	read: TRecordRead,
	ports: TTaskStatesPorts,
): Promise<TGraphQueryResult | { refused: string } | TTaskReadRefusal> {
	const compiled = await compiledRead(world, query);
	if ("refused" in compiled) return compiled;
	if ("none" in compiled) return { vertices: [], ...counted(0), ran: compiled.none };
	const { corrections, withEdges, ...stated } = compiled.query;
	const page = await read(stated);
	if ("refused" in page) return page;
	const stale = await rowsWithStale(ports, page.vertices);
	const rows = corrections === true ? await withCorrections(ports, stale) : stale;
	const withStates = await withTaskStates(ports, rows);
	if ("refused" in withStates) return withStates;
	const vertices = withEdges === undefined ? withStates : await withOutgoingEdges(ports, withStates, withEdges, stated.accessLevel);
	if ("refused" in vertices) return vertices;
	return { ...page, vertices, ...(compiled.floor ? { saturated: true } : {}), ...(compiled.ran === undefined ? {} : { ran: compiled.ran }) };
}

/** The refusal of a record a page read that the store no longer holds at the page's access level. */
export const pageRecordGoneRefusal = (label: string, id: string): string =>
	`withEdges: the ${label} ${id} was on the page, but it could no longer be read from the store at the page's access level. Read the page again.`;
/** Returns `vertices`, the first `count` of them each with its outgoing edges under `EDGES_FIELD`, read in one read of their records, or why
 *  the records hold more edges than one read follows, or that the store doesn't hold one of them at the page's level. */
async function withOutgoingEdges(
	ports: TTaskStatesPorts,
	vertices: TGraphQueryResult["vertices"],
	count: number,
	accessLevel: TGraphQuery["accessLevel"],
): Promise<TGraphQueryResult["vertices"] | { refused: string }> {
	const named = vertices.slice(0, count).map((vertex) => ({ label: String(vertex[NODE_KEY.type]), id: readIdOf(vertex) }));
	try {
		const held = await recordsWithEdges(ports.store, named, accessLevel);
		const edges: TUnitWithEdges["edges"][] = [];
		for (const { label, id } of named) {
			const unit = held.get(recordKeyOf(label, id));
			if (unit === undefined) return { refused: pageRecordGoneRefusal(label, id) };
			edges.push(unit.edges);
		}
		return vertices.map((vertex, n) => (n < count ? { ...vertex, [EDGES_FIELD]: itemAt(edges, n) } : vertex));
	} catch (caught) {
		return { refused: `withEdges: ${errorDetail(caught)}` };
	}
}

/** Returns `vertices`, each with its held correction under `CORRECTED_FIELD`. */
async function withCorrections(ports: TTaskStatesPorts, vertices: TGraphQueryResult["vertices"]): Promise<TGraphQueryResult["vertices"]> {
	const named = vertices.map((vertex) => ({ label: String(vertex[NODE_KEY.type]), id: readIdOf(vertex) }));
	const held = await correctionsOfRecords(ports, named);
	return vertices.map((vertex, n) => ({ ...vertex, [CORRECTED_FIELD]: correctionRead(held.get(curieOf(itemAt(named, n)))) }));
}

/** Returns `vertices`, each of a type that states an actionStatus with its task states under `TASK_STATES_FIELD`, a reference to each
 *  prerequisite it waits for under `TASK_WAITS_FOR_FIELD`, and its unresolved prerequisites, or the refusal of their read. A record of
 *  another type holds no task, and is returned as the store read it. */
export async function withTaskStates(ports: TTaskStatesPorts, vertices: TGraphQueryResult["vertices"]): Promise<TGraphQueryResult["vertices"] | TTaskReadRefusal> {
	const tasks = taskTypes(ports.domains);
	const addressOf = (vertex: TGraphQueryResult["vertices"][number]) => ({ persistedAs: String(vertex[NODE_KEY.type]), id: readIdOf(vertex) });
	const named = vertices.map(addressOf).filter(({ persistedAs }) => tasks.has(persistedAs));
	if (named.length === 0) return vertices;
	const read = await readTaskStates(ports, named);
	if ("refused" in read) return read;
	const statesOf = new Map(read.tasks.map((task) => [curieOf({ label: task.persistedAs, id: task.id }), task]));
	return vertices.map((vertex) => {
		const { persistedAs, id } = addressOf(vertex);
		const task = statesOf.get(curieOf({ label: persistedAs, id }));
		if (task === undefined) return vertex;
		const references = task.waitsFor.map((waited) => referenceTo(waited.persistedAs, waited.id));
		return { ...vertex, [TASK_STATES_FIELD]: task.states, [TASK_WAITS_FOR_FIELD]: references, [TASK_UNRESOLVED_FIELD]: task.unresolved };
	});
}
