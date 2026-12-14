/**
 * Scenes: saving a way of looking at the graph, and returning to it.
 *
 * A scene is a named record of the durable options of one or more views, keyed by element tag. Capture and apply are
 * the ShuElement primitives (`captureSceneState` / `applySceneState`), so a scene holds exactly what a view already
 * persists across a reload; this module carries scenes to and from the graph through the ordinary step RPC, the same
 * gate that carries every other write.
 */
import * as z from "zod";
import { AccessLevelSchema, isSubPropertyOf, LinkRelations, RESOURCE_LABEL, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { sceneRecord, sceneType, scenesOf, type TScene, type TSceneState } from "../derivations/scenes.js";
import {
	fromActorEdgeLabels,
	getEdgeRanges,
	getConcernCatalog,
	getFieldRel,
	getPropertyDefinition,
	getTypeRels,
	getTypes,
	containerEdgeLabels,
	instrumentationTypes,
	typeGroups,
	toActorEdgeLabels,
} from "../../controllers/catalog-controller.js";
import { outcomeOf, type TCallOutcome } from "../../pipelines/call-step.js";
import { SHU_TAG } from "../../../domains/elements.js";
import type { ShuElement } from "../../components/shu-element.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";
import { callStep, listRecords } from "../../controllers/read-controller.js";
import { NAMESPACE, PROV_WAS_ASSOCIATED_WITH } from "@haibun/core/lib/domains/vocabularies.js";
import { iriIn, namespacesOfType } from "@haibun/core/lib/domains/context-terms.js";
import { OPEN_ADDRESS, type TPageRefusal } from "../../domains/refusal.js";
import { pageConcern } from "../../../domains/concern-targets.js";
import { VIEW } from "../domains/views.js";
import { MAX_PER_TYPE_LIMIT } from "../domains/snapshot.js";
import { anyOf, hasValue, manchesterOf, type TClassExpression } from "@haibun/core/lib/records/domains/class-expression.js";
import { QUEUED_STATUS } from "@haibun/core/lib/records/domains/queue.js";
import { typesOfGroups } from "../derivations/graph-filter.js";

/** Read the durable options of the given views, keyed by tag: what a scene saves. */
export function captureScene(views: Array<ShuElement<never> | (Element & { captureSceneState(): Record<string, unknown> })>): TSceneState {
	const state: TSceneState = {};
	for (const view of views) state[view.tagName.toLowerCase()] = view.captureSceneState();
	return state;
}

/** Set each view's options from a scene. A view the scene does not name keeps what it has; a view the scene names but the page lacks is an error, not a silent partial restore. */
export function applyScene(views: Array<Element & { applySceneState(fields: Record<string, unknown>): void }>, state: TSceneState): void {
	const byTag = new Map(views.map((view) => [view.tagName.toLowerCase(), view]));
	for (const [tag, fields] of Object.entries(state)) {
		const view = byTag.get(tag);
		if (!view) throw new Error(`scene names the view <${tag}>, which is not on this page`);
		view.applySceneState(fields);
	}
}

/**
 * Returns the level a saved scene states, one its type declares: the type's one level where it declares one, else the level the
 * reader views where the type declares it. Throws where the reader views a level the type doesn't declare, such as `all`, which
 * relaxes the read ceiling and is not a level a record is stored at.
 */
export function storedAccessLevel(viewing: string, declared: readonly AccessLevel[]): AccessLevel {
	const [only, ...others] = declared;
	if (only !== undefined && others.length === 0) return only;
	const level = AccessLevelSchema.safeParse(viewing);
	if (level.success && declared.includes(level.data)) return level.data;
	throw new Error(`a scene is saved at a level its type declares (${declared.join(", ")}), and the page views ${viewing}. View one of those levels to save it.`);
}

/** The step that creates a record of a type it names, which the store's stepper offers for every declared type. */
const CREATE_A_RECORD = "createTyped";

/** Returns the levels the catalog declares for a scene. Throws where the catalog doesn't declare the type. */
function sceneLevels(): readonly AccessLevel[] {
	const concern = getConcernCatalog().persisted[sceneType()];
	if (concern === undefined) throw new Error(`the catalog doesn't declare ${sceneType()}, so a scene can't be saved`);
	return concern.accessLevels;
}

/** Save a scene under `name`, replacing one of that name. Writes through the step RPC, as every write does. */
export async function saveScene(name: string, state: TSceneState, why: string): Promise<TCallOutcome<unknown>> {
	const level = await outcomeOf(async () => storedAccessLevel(appAccessLevel(), sceneLevels()));
	return level.ok ? callStep(CREATE_A_RECORD, sceneRecord(name, state, level.value, new Date().toISOString()), why, z.unknown()) : level;
}

/** The scene every deployment has: what it exchanged with what, and under what authority. */
export const NETWORK_SCENE = "network";

/** The scene every deployment recording actuality traces has: steps, substeps, attachments, and context anchors on a spine. */
export const ACTUALITY_SCENE = "actuality";

/** The scene every deployment with scheduled or dependency-linked task types has: a Gantt timeline hiding other types. */
export const GANTT_SCENE = "tasks-gantt";

/** The vocabulary that marks a type as part of an exchange: who acted, and what they were allowed. `sec:` is the
 *  capability and key vocabulary; `prov:wasAssociatedWith` is the actor of an activity, which is what a request and a
 *  step each name. A type is in by what it declares, so one added later for this purpose is in without an edit here. */
const EXCHANGE_PREFIX: keyof typeof NAMESPACE = "sec";
const EXCHANGE_IRIS = (iri: string): boolean => iri.startsWith(`${EXCHANGE_PREFIX}:`) || iri === PROV_WAS_ASSOCIATED_WITH;

/** The relations the actuality scene's seeds state: the record each follows, or the record of its own type it is part of. */
const SPINE = { follows: LinkRelations.PRECEDED_BY, partOf: LinkRelations.PART_OF } as const;

/** The relations the tasks gantt scene selects by: a start and an end, a status, and an order in time. */
const TASK = { start: LinkRelations.START_TIME, end: LinkRelations.END_TIME, status: LinkRelations.ACTION_STATUS, after: LinkRelations.INTERVAL_AFTER } as const;

/**
 * The types the network scene shows, derived from the site's own declarations.
 *
 * The seed is every type declaring a rel of the exchange vocabulary: a request naming who performed it, a step naming
 * what it required and what allowed it, a principal naming its keys, a capability naming its controller. Then one hop
 * along those types' ACTOR edges only, who a thing came from and what it was directed at, the same edges the sequence
 * view reads as lifelines, so where a request went and who held a capability come with it, while what a record merely
 * carries (its bodies, its selectors) does not. This module doesn't name a type: a deployment's own vocabulary selects them.
 */
export function networkSceneTypes(): string[] {
	const declares = (rels: Record<string, string>): boolean =>
		Object.values(rels).some((rel) => {
			const iri = getPropertyDefinition(rel)?.iri;
			return !!iri && EXCHANGE_IRIS(iri);
		});
	const actorEdges = new Set([...fromActorEdgeLabels(), ...toActorEdgeLabels()]);
	const seed = Object.entries(getTypeRels()).flatMap(([label, rels]) => (declares(rels) ? [label] : []));
	// A seed type without edges doesn't reach another type.
	const reached = seed.flatMap((label) => {
		const edges = getEdgeRanges(label);
		return edges === undefined
			? []
			: Object.entries(edges)
					.filter(([edge]) => actorEdges.has(edge))
					.flatMap(([, ranges]) => ranges);
	});
	return [...new Set([...seed, ...reached])].filter((label) => getTypes().includes(label)).sort();
}

const edgeEntriesOf = (label: string): Array<[string, string[]]> => {
	const ranges = getEdgeRanges(label);
	return ranges === undefined ? [] : Object.entries(ranges);
};

/**
 * The types the built-in actuality scene shows, derived from the site's declarations:
 * 1) instrumentation spine seeds declaring `precededBy` or self-referential `isPartOf`;
 * 2) 1-hop incoming attachments targeting those seeds via `isPartOf` or `wasGeneratedBy`;
 * 3) 1-hop concrete context targets reached directly from the seeds.
 */
export function actualitySceneTypes(): string[] {
	const declaredList = getTypes();
	const declared = new Set(declaredList);
	const inst = instrumentationTypes();
	const seeds = declaredList.filter((label) => {
		if (!inst.has(label)) return false;
		return edgeEntriesOf(label).some(([edgeName, targets]) => {
			const rel = getFieldRel(label, edgeName);
			if (rel === undefined) return false;
			return isSubPropertyOf(rel, SPINE.follows.rel) || (isSubPropertyOf(rel, SPINE.partOf.rel) && targets.includes(label));
		});
	});
	if (seeds.length === 0) return [];
	const seedSet = new Set(seeds);
	const attachments = declaredList.filter((label) =>
		edgeEntriesOf(label).some(([edgeName, targets]) => {
			const rel = getFieldRel(label, edgeName);
			if (rel === undefined) return false;
			const attaches = isSubPropertyOf(rel, SPINE.partOf.rel) || isSubPropertyOf(rel, LinkRelations.WAS_GENERATED_BY.rel);
			return attaches && targets.some((t) => seedSet.has(t));
		}),
	);
	const anchors = seeds.flatMap((seed) =>
		edgeEntriesOf(seed)
			.flatMap(([, targets]) => targets)
			.filter((target) => target !== RESOURCE_LABEL && declared.has(target)),
	);
	return [...new Set([...seeds, ...attachments, ...anchors])].sort();
}

/**
 * The types the built-in tasks Gantt scene shows, derived from the site's declarations: types outside the hidden groups
 * (instrumentation and configuration) with dependency edges beneath `time:intervalAfter`, or with `schema:startTime`+`schema:endTime` alongside
 * `actionStatus`; falls back to any such types with both `schema:startTime` and `schema:endTime` when none declare task state or dependencies.
 */
export function ganttSceneTypes(): string[] {
	const grouped = typesOfGroups(typeGroups());
	const candidates = Object.entries(getTypeRels())
		.filter(([label]) => !grouped.has(label))
		.map(([label, rels]) => {
			const propRels = Object.values(rels);
			const edgeRels = edgeEntriesOf(label)
				.map(([edgeName]) => getFieldRel(label, edgeName))
				.filter((r): r is string => r !== undefined);
			const allRels = [...propRels, ...edgeRels];
			const states = (entry: { rel: string }): boolean => allRels.some((r) => isSubPropertyOf(r, entry.rel));
			const hasStartAndEnd = states(TASK.start) && states(TASK.end);
			const hasDepends = states(TASK.after);
			const hasStatus = states(TASK.status);
			return { label, isTask: hasDepends || (hasStartAndEnd && hasStatus), hasStartAndEnd };
		});
	const taskTypes = candidates.filter((c) => c.isTask).map((c) => c.label);
	if (taskTypes.length > 0) return taskTypes.sort();
	return candidates
		.filter((c) => c.hasStartAndEnd)
		.map((c) => c.label)
		.sort();
}

/** The statuses of a task that isn't ended: the records its working set holds. */
const OPEN_STATUSES = [QUEUED_STATUS.potential, QUEUED_STATUS.active];

// U-DECISION: the working set of a task type is its open records and the records they require, stated as one class expression over the
// type's declared status field and dependency edges, so a long plan draws what remains and a reader shows every record by clearing it.
/** Returns the class expression of the task type's working set: the records whose status field states an open status, and the records
 *  an open one requires through an edge beneath `time:intervalAfter`. Undefined where the type declares no status field. */
export function workingSetOf(type: string): string | undefined {
	const status = Object.entries(getTypeRels()[type] ?? {}).find(([, rel]) => isSubPropertyOf(rel, TASK.status.rel))?.[0];
	if (status === undefined) return undefined;
	const open = anyOf(OPEN_STATUSES.map((value) => hasValue(status, value)));
	const dependencies = edgeEntriesOf(type)
		.map(([edge]) => edge)
		.filter((edge) => {
			const rel = getFieldRel(type, edge);
			return rel !== undefined && isSubPropertyOf(rel, TASK.after.rel);
		});
	return manchesterOf(anyOf([open, ...dependencies.map((property): TClassExpression => ({ property, inverse: true, some: open }))]));
}

/** The working set of each of `types` that states one, by type. */
const workingSets = (types: readonly string[]): Record<string, string> =>
	Object.fromEntries(
		types.flatMap((type) => {
			const x = workingSetOf(type);
			return x === undefined ? [] : [[type, x]];
		}),
	);

const typeOverrides = (types: readonly string[]): Record<string, boolean> => {
	const shown = new Set(types);
	return Object.fromEntries(getTypes().map((type) => [type, shown.has(type)]));
};

/** The scenes a deployment always has, whatever anyone saved. Their state is derived, so it is right for this site. */
export function builtInScenes(): TScene[] {
	const scenes: TScene[] = [];
	const netTypes = networkSceneTypes();
	if (netTypes.length > 0) {
		// Every type is named, the exchange shown and the rest hidden. Naming only what to show leaves whatever is visible
		// by default visible beside it, and the scene reads as the whole graph with the exchange added to it.
		scenes.push({
			id: NETWORK_SCENE,
			state: { [SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: { viewType: VIEW.sequence, nodeLabels: true, edgeLabels: true }, [SHU_TAG.GRAPH_FILTER]: { overrides: typeOverrides(netTypes) } },
		});
	}
	const actTypes = actualitySceneTypes();
	if (actTypes.length > 0) {
		scenes.push({
			id: ACTUALITY_SCENE,
			state: {
				[SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: { viewType: VIEW.spine, nodeLabels: false, edgeLabels: false },
				[SHU_TAG.GRAPH_FILTER]: { overrides: typeOverrides(actTypes), perTypeLimit: MAX_PER_TYPE_LIMIT },
			},
		});
	}
	const ganttTypes = ganttSceneTypes();
	if (ganttTypes.length > 0) {
		// The calendar sections its rows by the record each is part of, where the task types declare an edge to one.
		// It draws in monochrome, so a chart of many labelled bars opens readable; a reader may turn it off, and a scene they save keeps it.
		const partOf = containerEdgeLabels().find((edge) => ganttTypes.some((type) => edgeEntriesOf(type).some(([name]) => name === edge)));
		const sections = partOf === undefined ? {} : { grouped: true, groupBy: partOf };
		scenes.push({
			id: GANTT_SCENE,
			state: {
				[SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: { viewType: VIEW.gantt, nodeLabels: true, edgeLabels: true, monochrome: true, ...sections },
				[SHU_TAG.GRAPH_FILTER]: { overrides: typeOverrides(ganttTypes), queries: workingSets(ganttTypes), perTypeLimit: MAX_PER_TYPE_LIMIT },
			},
		});
	}
	return scenes;
}

/** What the types each built-in scene shows state, by the terms that define it: a page whose types don't state them isn't offered the
 *  scene, and a request for it is refused with the terms, each linked to its definition. */
export const BUILT_IN_TERMS: Record<string, { states: string; terms: string[] }> = {
	[NETWORK_SCENE]: { states: `who acted, by ${PROV_WAS_ASSOCIATED_WITH} or a term of the ${EXCHANGE_PREFIX}: vocabulary`, terms: [PROV_WAS_ASSOCIATED_WITH] },
	[ACTUALITY_SCENE]: { states: `a relation beneath ${SPINE.follows.uri}, or beneath ${SPINE.partOf.uri} to its own type`, terms: [SPINE.follows.uri, SPINE.partOf.uri] },
	[GANTT_SCENE]: {
		states: `a start beneath ${TASK.start.uri} and an end beneath ${TASK.end.uri}, or a relation beneath ${TASK.after.uri}`,
		terms: [TASK.start.uri, TASK.end.uri, TASK.after.uri],
	},
};

/** The refusal of a scene the page doesn't offer under `name`: a built-in one states what its types state and links each term's definition. */
export function sceneUnoffered(name: string): TPageRefusal {
	const builtIn = BUILT_IN_TERMS[name];
	if (builtIn === undefined) return { error: `a scene isn't saved as "${name}"` };
	const served = namespacesOfType({});
	const addresses = builtIn.terms.map((term) => ({ label: term, href: iriIn(served, term), concern: pageConcern("term-definition", term) }));
	return { error: `the ${name} scene shows the types that state ${builtIn.states}, and no type this page reads states them`, remedy: { do: OPEN_ADDRESS, addresses } };
}

/** The scenes saved here, newest first, which a reader picks among. */
export async function listScenes(why: string): Promise<TScene[]> {
	const saved = await savedScenes(why);
	// A saved scene of the same name is the reader's own adjustment of it, so it wins; otherwise the built-in is there
	// whether or not anything was ever saved.
	const named = new Set(saved.map((scene) => scene.id));
	return [...saved, ...builtInScenes().filter((scene) => !named.has(scene.id))];
}

async function savedScenes(why: string): Promise<TScene[]> {
	const result = await listRecords(sceneType(), why);
	return result.ok ? scenesOf(result.value.vertices) : [];
}

/** One saved scene by name, or undefined when a scene isn't saved under it. */
export async function readScene(name: string, why: string): Promise<TScene | undefined> {
	return (await listScenes(why)).find((scene) => scene.id === name);
}
