/**
 * Scenes: saving a way of looking at the graph, and returning to it.
 *
 * A scene is a named record of the durable options of one or more views, keyed by element tag. Capture and apply are
 * the ShuElement primitives (`captureSceneState` / `applySceneState`), so a scene holds exactly what a view already
 * persists across a reload; this module carries scenes to and from the graph through the ordinary step RPC, the same
 * gate that carries every other write.
 */
import { termPage } from "@haibun/core/lib/domains/vocabularies.js";
import { ACCESS_BROADEST_FIRST, AccessLevelSchema, isSubPropertyOf, LinkRelations, moreRestricted, RESOURCE_LABEL, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import * as z from "zod";
import type { TGraphShown } from "../../derivations/graph-shown.js";
import { sceneRecord, sceneType, scenesOf, type TScene, type TSceneState } from "../derivations/scenes.js";
import { catalog } from "../../controllers/catalog-controller.js";
import { outcomeOf, type TCallOutcome } from "../../pipelines/call-step.js";
import { SHU_TAG } from "../../../domains/elements.js";
import type { ShuElement } from "../../components/shu-element.js";
import { appAccessLevel } from "../../controllers/view-query-controller.js";
import { typeRecords } from "../../controllers/read-controller.js";
import { getAvailableSteps, requireStep } from "../../controllers/registry-controller.js";
import { CREATES_A_RECORD } from "../../domains/entity.js";
import { EARL_TEST_CRITERION, NAMESPACE, PROV_AGENT } from "@haibun/core/lib/domains/vocabularies.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import { iriIn, namespacesOfType } from "@haibun/core/lib/domains/context-terms.js";
import { OPEN_ADDRESS, type TPageRefusal } from "../../domains/refusal.js";
import { pageConcern } from "../../../domains/concern-targets.js";
import { VIEW, type ViewType } from "../domains/views.js";
import { DRAG_SCOPE, EDGE_STYLE, LAYERED_PLACEMENT, LAYOUT_SPACING } from "../domains/layout-options.js";
import { anyOf, hasValue, manchesterOf, type TClassExpression } from "@haibun/core/lib/records/domains/class-expression.js";
import { typesOfGroups } from "../derivations/graph-filter.js";
import { UNFINISHED_STATUSES } from "@haibun/core/lib/domains/action-status.js";

// C-DECISION: a scene that a reader hasn't changed reads more of each class than the default, since a timeline of a hundred steps says little, and less than a page
// draws, since it opens before the reader has asked for a size.
/** The records per class of a scene whose types are read in order or by query. */
export const SCENE_PER_TYPE_LIMIT = 1_000;

/** An element whose options a scene states. */
export type TSceneView = Element & Pick<ShuElement<never>, "captureSceneState" | "applySceneState" | "checkSceneState" | "showsChoices" | "returnToChoices" | "savedChoices">;

/** Read the durable options of the given views, keyed by tag: what a scene saves. */
export function captureScene(views: readonly (Element & Pick<TSceneView, "captureSceneState">)[]): TSceneState {
	const state: TSceneState = {};
	for (const view of views) state[view.tagName.toLowerCase()] = view.captureSceneState();
	return state;
}

/** The filter's choices that an address states: which types it draws and each type's query. */
const FilterChoicesSchema = z.looseObject({ overrides: z.record(z.string(), z.boolean()).default({}), queries: z.record(z.string(), z.string()).default({}) });

/** Returns the options that show `shown`: over those of `scene`, whose own queries stay in force beside the stated ones, or over the reader's `saved` choices,
 *  whose queries give way to the stated ones. The types stated are the ones drawn, and where none is stated, the type of a query or of the marked record is
 *  drawn beside the reader's choice. A layout is laid out afresh, so it leaves the places a reader dragged nodes to. A scene about a record is
 *  pruned to that record's way (`recordsAbout`), which the camera frames whole, and any other graph follows the record marked. */
export function shownState({ layout, types, queries, focus }: TGraphShown, from: { scene: TSceneState } | { saved: TSceneState }): TSceneState {
	const base = "scene" in from ? from.scene : from.saved;
	const filter = FilterChoicesSchema.parse(base[SHU_TAG.GRAPH_FILTER] ?? {});
	const drawn = [...Object.keys(queries ?? {}), ...(focus === undefined ? [] : [focus.label])];
	const overrides = types === undefined ? { ...filter.overrides, ...Object.fromEntries(drawn.map((type) => [type, true])) } : typeOverrides(types);
	const narrowed = "scene" in from ? { ...filter.queries, ...queries } : queries === undefined && types === undefined ? filter.queries : { ...queries };
	return {
		...base,
		[SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: {
			...base[SHU_TAG.POLYMORPHIC_GRAPH_VIEW],
			...(layout === undefined ? {} : { viewType: layout, pins: {} }),
			...(focus === undefined ? {} : "scene" in from ? { follow: false, prune: true } : { follow: true }),
		},
		[SHU_TAG.GRAPH_FILTER]: { ...filter, overrides, queries: narrowed },
	};
}

type TAppliedView = Element & Pick<TSceneView, "applySceneState" | "checkSceneState">;

/** Returns each view that a scene names with the options it states of the view, all of which the view takes. Throws where the page lacks a view, or a view doesn't take an option. */
export function checkedScene<V extends TAppliedView>(views: readonly V[], state: TSceneState): (readonly [V, Record<string, unknown>])[] {
	const byTag = new Map(views.map((view) => [view.tagName.toLowerCase(), view]));
	return Object.entries(state).map(([tag, fields]) => {
		const view = byTag.get(tag);
		if (!view) throw new Error(viewNotOnPageRefusal(tag));
		view.checkSceneState(fields);
		return [view, fields] as const;
	});
}

/** Set each view's options from a scene, once every view it names takes them, so a scene is applied whole or not at all. A view the scene does not name keeps what it has. */
export function applyScene(views: readonly TAppliedView[], state: TSceneState): void {
	for (const [view, fields] of checkedScene(views, state)) view.applySceneState(fields);
}

/** The refusal for a scene whose settings name a view that isn't on the page. */
export const viewNotOnPageRefusal = (tag: string): string => `the scene has settings for the view <${tag}>, which isn't on this page`;

/** The refusal for a scene saved at a level its type doesn't declare, such as the all-levels view a record isn't stored at. */
export const unsavableLevelRefusal = (declared: readonly string[], viewing: string): string =>
	`a scene can be saved only at an access level its type declares (${declared.join(", ")}), and the page is viewing ${viewing}. Switch to one of those levels to save it.`;

/**
 * Returns the level a saved scene states, one its type declares: the type's one level where it declares one, else the level the
 * reader views where the type declares it. Throws where the reader views a level the type doesn't declare, such as `all`, which
 * relaxes the read ceiling and is not a level a record is stored at.
 */
export function storedAccessLevel(viewing: string, declared: readonly AccessLevel[], centredLevel?: AccessLevel): AccessLevel {
	const parsed = AccessLevelSchema.safeParse(viewing);
	if (!parsed.success && declared.length > 1) throw new Error(unsavableLevelRefusal(declared, viewing));
	const floor: AccessLevel | undefined = parsed.success ? parsed.data : declared[0];
	if (floor === undefined) throw new Error(unsavableLevelRefusal(declared, viewing));
	const required = centredLevel === undefined ? floor : moreRestricted(floor, centredLevel);
	const leastToMost = [...ACCESS_BROADEST_FIRST].reverse();
	const chosen = leastToMost.find((candidate) => declared.includes(candidate) && moreRestricted(candidate, required) === candidate);
	if (chosen !== undefined) return chosen;
	throw new Error(unsavableLevelRefusal(declared, required));
}

/** Returns the levels the catalog declares for a scene. Throws where the catalog doesn't declare the type. */
function sceneLevels(): readonly AccessLevel[] {
	const concern = catalog().type(sceneType())?.declared;
	if (concern === undefined) throw new Error(`the catalog doesn't declare ${sceneType()}, so a scene can't be saved`);
	return concern.accessLevels;
}

/** Returns the call that saves a scene under `name`, replacing one of that name, or the refusal of the level it would be saved at. */
export const sceneSave = (name: string, state: TSceneState, centredLevel?: AccessLevel): Promise<TCallOutcome<{ method: string; params: Record<string, unknown> }>> =>
	outcomeOf(async () => {
		await getAvailableSteps();
		return { method: requireStep(CREATES_A_RECORD), params: sceneRecord(name, state, storedAccessLevel(appAccessLevel(), sceneLevels(), centredLevel), new Date().toISOString()) };
	});

const edgeEntriesOf = (label: string): Array<[string, { rel: string; targets: string[] }]> => Object.entries(catalog().type(label)?.declared.edges ?? {});

// U-DECISION: the working set of a task type is its open records, stated as one class expression over the type's declared status
// field, so a long plan draws what remains and a reader shows every record by clearing it. What each record waits for is the
// prerequisites its read states (core `task-state.ts`), which the view links, so the set derives no prerequisite of its own.
/** Returns the class expression of the task type's working set: the records whose status field states an open status. Undefined where
 *  the type declares no status field. */
export function workingSetOf(type: string): string | undefined {
	const status = Object.entries(catalog().type(type)?.properties ?? {}).find(([, rel]) => isSubPropertyOf(rel, TASK.status.rel))?.[0];
	return status === undefined ? undefined : manchesterOf(anyOf(UNFINISHED_STATUSES.map((value) => hasValue(status, value))));
}

/** The edges of `type` beneath `relation` that reach a declared type, each as its relation and the declared types it reaches. */
const edgesBeneath = (type: string, relation: TLinkRelation): { property: string; reaches: string[] }[] => {
	const declared = new Set(catalog().labels);
	return edgeEntriesOf(type).flatMap(([, { rel: property, targets }]) => {
		const reaches = targets.filter((target) => declared.has(target));
		return reaches.length === 0 || !isSubPropertyOf(property, relation.rel) ? [] : [{ property, reaches }];
	});
};

/** Returns the class expression of the records of `type` a proof is read from: those that conform to a record through an edge, and those
 *  of the type that one of them waits for. Undefined where the type declares no edge that conforms to a record. */
export function provedSetOf(type: string): string | undefined {
	const conforming = edgesBeneath(type, LinkRelations.CONFORMS_TO).map(
		({ property, reaches }): TClassExpression => ({ property, inverse: false, some: anyOf(reaches.map((named) => ({ named }))) }),
	);
	if (conforming.length === 0) return undefined;
	const waitedFor = edgesBeneath(type, TASK.after)
		.filter(({ reaches }) => reaches.includes(type))
		.map(({ property }): TClassExpression => ({ property, inverse: true, some: anyOf(conforming) }));
	return manchesterOf(anyOf([...conforming, ...waitedFor]));
}

/** The set `setOf` returns of each of `types` that states one, by type. */
const setsOf = (types: readonly string[], setOf: (type: string) => string | undefined): Record<string, string> =>
	Object.fromEntries(
		types.flatMap((type) => {
			const x = setOf(type);
			return x === undefined ? [] : [[type, x]];
		}),
	);

const typeOverrides = (types: readonly string[]): Record<string, boolean> => {
	const shown = new Set(types);
	return Object.fromEntries(catalog().labels.map((type) => [type, shown.has(type)]));
};

/** A standard relation, by its name and its term. */
type TLinkRelation = Pick<(typeof LinkRelations)[keyof typeof LinkRelations], "rel" | "uri">;

/** A term a type states for a scene to select it: a relation beneath a standard relation, toward the type itself where `toSelf` and through
 *  an edge, and not a field's value, where `toRecord`, or any term of a vocabulary, such as `sec:`, the capability and key vocabulary. */
type TSceneTerm = { relation: TLinkRelation; toSelf?: true; toRecord?: true } | { vocabulary: keyof typeof NAMESPACE };

/** The records a scene reaches from the types it selects, one hop: along each edge out of a selected type that `out` admits by its name
 *  or the relation it states, and along each edge into one beneath a relation of `into` (or into `seeds ∪ reachedOut` when `intoReached` is set);
 *  and each type that is a kind of the class `kindOf`. When `filter` is set, reached types must satisfy it. */
type TSceneReach = {
	out?: (edge: string, rel: string | undefined) => boolean;
	into?: readonly TLinkRelation[];
	intoReached?: true;
	kindOf?: string;
	filter?: (label: string) => boolean;
};

/**
 * A built-in scene as one selection rule over the catalog: the types among `among` that state every term of one of `seeds`, or, where
 * none does, of one of `fallback`, and the types `reach` reaches from them. The scene is offered where the rule selects a type, and its
 * refusal states the terms the rule tests, so the text and the selection read one declaration.
 */
type TSceneRule = {
	viewType: ViewType;
	among: (label: string) => boolean;
	seeds: readonly (readonly TSceneTerm[])[];
	fallback?: readonly (readonly TSceneTerm[])[];
	reach: TSceneReach;
	state: (types: string[]) => TSceneState;
};

/** The relations the scenes select by. */
const SPINE = { follows: LinkRelations.PRECEDED_BY, partOf: LinkRelations.PART_OF } as const;
const TASK = { start: LinkRelations.START_TIME, end: LinkRelations.END_TIME, status: LinkRelations.ACTION_STATUS, after: LinkRelations.INTERVAL_AFTER } as const;
/** The relations the proof scene reaches along from a record: the targets it conforms to, the records it waits for, and those it is part of. */
const PROOF_REACH = [LinkRelations.CONFORMS_TO.rel, TASK.after.rel, LinkRelations.PART_OF.rel];
/** The relations the authority scene reaches along from a record: its holder, issuer, parent, derivation, context, credential used, delegation, and equivalence. */
const AUTHORITY_REACH = [
	LinkRelations.TO_ACTOR.rel,
	LinkRelations.CONTROLLER.rel,
	LinkRelations.ATTRIBUTED_TO.rel,
	LinkRelations.WAS_ATTRIBUTED_TO.rel,
	LinkRelations.IN_REPLY_TO.rel,
	LinkRelations.WAS_DERIVED_FROM.rel,
	LinkRelations.CONTEXT.rel,
	LinkRelations.USED.rel,
	LinkRelations.ACTED_ON_BEHALF_OF.rel,
	LinkRelations.SAME_AS.rel,
];
/** The relations pointing into authority seeds or their reached principals/credentials (documents, actors, anchors, delegates). */
const AUTHORITY_INTO: readonly TLinkRelation[] = [LinkRelations.CONTROLLER, LinkRelations.SAME_AS, LinkRelations.TO_ACTOR, LinkRelations.ACTED_ON_BEHALF_OF];
/** Whether a type is not instrumentation, so the authority view stays focused on readable records. */
const nonHiddenAuthority = (label: string): boolean => catalog().type(label)?.declared.instrumentation !== true;

/** Every relation a type's fields and edges declare, by field. */
const relsOf = (label: string): Array<[string, string]> => Object.entries(catalog().type(label)?.fields ?? {});

/** Whether the type `label` states `term` through a field whose relation is `rel`. */
const statesTerm = (label: string, field: string, rel: string, term: TSceneTerm): boolean => {
	if ("vocabulary" in term) return catalog().definitions[rel]?.iri.startsWith(NAMESPACE[term.vocabulary]) === true;
	const range = catalog().type(label)?.targetsOf(field);
	return isSubPropertyOf(rel, term.relation.rel) && (term.toSelf === undefined || (range ?? []).includes(label)) && (term.toRecord === undefined || range !== undefined);
};

/** The types among `labels` that state every term of one of `sets`. */
const stating = (labels: readonly string[], sets: readonly (readonly TSceneTerm[])[]): string[] =>
	labels.filter((label) => {
		const rels = relsOf(label);
		return sets.some((set) => set.every((term) => rels.some(([field, rel]) => statesTerm(label, field, rel, term))));
	});

/** Returns the types `rule` selects from the catalog: its seeds, and the types its reach reaches from them, declared and sorted. */
export function sceneTypes(rule: TSceneRule): string[] {
	const declared = catalog().labels;
	const among = declared.filter((label) => rule.among(label));
	const stated = stating(among, rule.seeds);
	const seeds = stated.length > 0 || rule.fallback === undefined ? stated : stating(among, rule.fallback);
	const seedSet = new Set(seeds);
	const out = rule.reach.out;
	const filter = rule.reach.filter;
	const reachedOutRaw = out === undefined ? [] : seeds.flatMap((seed) => edgeEntriesOf(seed).flatMap(([edge, { rel, targets }]) => (out(edge, rel) ? targets : [])));
	const reachedOut = filter === undefined ? reachedOutRaw : reachedOutRaw.filter(filter);
	const intoTargets = rule.reach.intoReached ? new Set([...seeds, ...reachedOut]) : seedSet;
	const into = rule.reach.into ?? [];
	const reachedIn =
		into.length === 0
			? []
			: declared.filter(
					(label) =>
						(filter === undefined || filter(label)) &&
						catalog()
							.requireType(label)
							.typesAlong(into.map(({ rel }) => rel))
							.some((type) => intoTargets.has(type)),
				);
	const { kindOf } = rule.reach;
	const kindsRaw = seeds.length === 0 || kindOf === undefined ? [] : catalog().typesOfClass(kindOf);
	const kinds = filter === undefined ? kindsRaw : kindsRaw.filter(filter);
	const known = new Set(declared);
	return [...new Set([...seeds, ...reachedOut, ...reachedIn, ...kinds])].filter((label) => label !== RESOURCE_LABEL && known.has(label)).sort();
}

/** The built-in scenes, each as its selection rule. */
export const BUILT_IN_RULES: Record<(typeof BUILT_IN_SCENE)[keyof typeof BUILT_IN_SCENE], TSceneRule> = {
	// A type is part of an exchange where it states who acted, or a term of the capability and key vocabulary: a request naming who performed
	// it, a step naming what allowed it, a principal naming its keys. The scene reaches one hop along the edges a sequence reads as lifelines,
	// who a thing came from and what it was directed at, and not what a record carries, such as its bodies. Every type is named, the exchange
	// shown and the rest hidden, so the scene reads as the exchange rather than the whole graph with the exchange added to it.
	[BUILT_IN_SCENE.network]: {
		viewType: VIEW.sequence,
		among: () => true,
		seeds: [[{ relation: LinkRelations.PERFORMED_BY }], [{ vocabulary: "sec" }]],
		reach: { out: (edge) => catalog().fromActorEdges.has(edge) || catalog().toActorEdges.has(edge) },
		state: (types) => ({ [SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: { nodeLabels: true, edgeLabels: true }, [SHU_TAG.GRAPH_FILTER]: { overrides: typeOverrides(types) } }),
	},
	// The spine is the instrumentation types that follow one another or are part of a record of their own type; the scene reaches the records
	// attached to them and the records they name as context.
	[BUILT_IN_SCENE.actuality]: {
		viewType: VIEW.spine,
		among: (label) => catalog().type(label)?.declared.instrumentation === true,
		seeds: [[{ relation: SPINE.follows }], [{ relation: SPINE.partOf, toSelf: true }]],
		reach: { out: () => true, into: [SPINE.partOf, LinkRelations.WAS_GENERATED_BY, LinkRelations.WAS_STATED_BY] },
		state: (types) => ({
			[SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: { nodeLabels: false, edgeLabels: false },
			[SHU_TAG.GRAPH_FILTER]: { overrides: typeOverrides(types), perTypeLimit: SCENE_PER_TYPE_LIMIT },
		}),
	},
	// A task is a type outside the hidden groups that orders itself after another, or states a start, an end and a status; where none does,
	// any type with a start and an end. The timeline sections its rows by the record each is part of, where the task types declare an edge to
	// one, and draws in monochrome, so a chart of many labelled bars opens readable.
	[BUILT_IN_SCENE.tasksGantt]: {
		viewType: VIEW.gantt,
		among: (label) => !typesOfGroups(catalog().groups).has(label),
		seeds: [[{ relation: TASK.after }], [{ relation: TASK.start }, { relation: TASK.end }, { relation: TASK.status }]],
		fallback: [[{ relation: TASK.start }, { relation: TASK.end }]],
		reach: {},
		state: (types) => {
			const partOf = catalog().containerEdges.find((edge) => types.some((type) => edgeEntriesOf(type).some(([name]) => name === edge)));
			const sections = partOf === undefined ? {} : { grouped: true, groupBy: partOf };
			return {
				[SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: { nodeLabels: true, edgeLabels: true, monochrome: true, ...sections },
				[SHU_TAG.GRAPH_FILTER]: { overrides: typeOverrides(types), queries: setsOf(types, workingSetOf), perTypeLimit: SCENE_PER_TYPE_LIMIT },
			};
		},
	},
	// A proof is read from the types outside the hidden groups whose records conform to a record through an edge: a task that names the
	// test whose proved verdict verifies it, or the document that declares the test. The scene shows the types they conform to,
	// wait for and are part of, and each EARL test criterion, since the read of task states links a task that names a document to each test
	// the document declares. Of a type that conforms to a test it opens on the records that do and on those they wait for, however many the
	// type has, top-down, so a task reads beneath what it waits for. It opens pruned, since a plan's records name few of the tests a store
	// holds, and the graph's head states how many records the prune leaves out. Each record is marked by its states.
	[BUILT_IN_SCENE.proof]: {
		viewType: VIEW.td,
		among: (label) => !typesOfGroups(catalog().groups).has(label),
		seeds: [[{ relation: LinkRelations.CONFORMS_TO, toRecord: true }]],
		reach: { out: (_edge, rel) => rel !== undefined && PROOF_REACH.some((reached) => isSubPropertyOf(rel, reached)), kindOf: EARL_TEST_CRITERION },
		state: (types) => ({
			[SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: { nodeLabels: true, edgeLabels: true, prune: true },
			[SHU_TAG.GRAPH_FILTER]: { overrides: typeOverrides(types), queries: setsOf(types, provedSetOf), perTypeLimit: SCENE_PER_TYPE_LIMIT },
		}),
	},
	// An authority record declares what actions it permits or what target it invokes; the scene reaches along authority,
	// delegation, provenance, and equivalence edges, plus non-instrumentation records pointing into those principals (such as DID
	// documents, actors, and anchors) and agent subclasses. Laid out flat top-down from the root to the last holder, since each
	// delegation is a box of several lines (`delegationNotes`), with orthogonal edges, connected-component dragging, and pruning to linked records. Left ungrouped
	// so each principal sits beside the grants it holds or delegates instead of splitting into an unattributed group box.
	[BUILT_IN_SCENE.authority]: {
		viewType: VIEW.td,
		among: nonHiddenAuthority,
		seeds: [[{ relation: LinkRelations.ALLOWED_ACTION }], [{ relation: LinkRelations.INVOCATION_TARGET }]],
		reach: {
			out: (_edge, rel) => rel !== undefined && AUTHORITY_REACH.some((reached) => isSubPropertyOf(rel, reached)),
			into: AUTHORITY_INTO,
			intoReached: true,
			kindOf: PROV_AGENT,
			filter: nonHiddenAuthority,
		},
		state: (types) => ({
			[SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: {
				nodeLabels: true,
				edgeLabels: true,
				prune: true,
				grouped: false,
				flatten: true,
				edgeStyle: EDGE_STYLE.elbow,
				spacing: LAYOUT_SPACING.compact,
				layeredPlacement: LAYERED_PLACEMENT.balanced,
				dragScope: DRAG_SCOPE.component,
			},
			[SHU_TAG.GRAPH_FILTER]: { overrides: typeOverrides(types), perTypeLimit: SCENE_PER_TYPE_LIMIT },
		}),
	},
};

/** A built-in scene the catalog offers: its name, the layout it draws, and the types it shows. */
type TBuiltInLayout = { id: string; viewType: ViewType; types: string[]; rule: TSceneRule };

/** The built-in scenes this site's types state the terms of, each with its layout and the types it shows. */
const builtInLayouts = (): TBuiltInLayout[] =>
	Object.entries(BUILT_IN_RULES).flatMap(([id, rule]) => {
		const types = sceneTypes(rule);
		return types.length === 0 ? [] : [{ id, viewType: rule.viewType, types, rule }];
	});

/** The built-in scenes that draw the records of a type among `drawn`, each by its name and the layout it draws them in. None where `drawn`
 *  is empty, which reads no catalog. */
export function layoutsDrawing(drawn: readonly string[]): Pick<TBuiltInLayout, "id" | "viewType">[] {
	const among = new Set(drawn);
	return among.size === 0 ? [] : builtInLayouts().flatMap(({ id, viewType, types }) => (types.some((type) => among.has(type)) ? [{ id, viewType }] : []));
}

/** Whether this site's types state the terms of the built-in scene `id`. */
export const offersScene = (id: keyof typeof BUILT_IN_RULES): boolean => sceneTypes(BUILT_IN_RULES[id]).length > 0;

/** The scenes a deployment always has, whatever anyone saved. Their state is derived, so it is right for this site. */
export function builtInScenes(): TScene[] {
	return builtInLayouts().map(({ id, viewType, types, rule }) => {
		const state = rule.state(types);
		return { id, state: { ...state, [SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: { viewType, ...state[SHU_TAG.POLYMORPHIC_GRAPH_VIEW] } } };
	});
}

/** The term sets that offer a rule's scene: its seeds and its fallback, leaving out a set that holds every term of another. */
const offeringSets = (rule: TSceneRule): readonly (readonly TSceneTerm[])[] => {
	const sets = [...rule.seeds, ...(rule.fallback ?? [])];
	const keys = (set: readonly TSceneTerm[]): string[] => set.map(termText);
	const holds = (set: readonly TSceneTerm[], other: readonly TSceneTerm[]) => set !== other && keys(other).every((key) => keys(set).includes(key));
	return sets.filter((set) => !sets.some((other) => holds(set, other)));
};

/** A term as a scene's text names it. */
const termText = (term: TSceneTerm): string =>
	"vocabulary" in term
		? `a term of the ${term.vocabulary}: vocabulary`
		: `a relation beneath ${term.relation.uri}${term.toSelf === undefined ? "" : " to its own type"}${term.toRecord === undefined ? "" : " to a record"}`;

/** What the types a built-in scene shows state, and the standard terms its rule tests, each linked to its definition. */
export function sceneTerms(rule: TSceneRule): { states: string; terms: string[] } {
	const sets = offeringSets(rule);
	const states = sets.map((set) => set.map(termText).join(" and ")).join(", or ");
	const terms = [...new Set(sets.flat().flatMap((term) => ("relation" in term ? [term.relation.uri] : [])))];
	return { states, terms };
}

/** The refusal of a scene the page doesn't offer under `name`: a built-in one states what its types state and links each term's definition. */
export function sceneUnoffered(name: string): TPageRefusal {
	const rule = Object.entries(BUILT_IN_RULES).find(([id]) => id === name)?.[1];
	if (rule === undefined) return { error: `no scene is saved under the name "${name}"` };
	const { states, terms } = sceneTerms(rule);
	const served = namespacesOfType({});
	const addresses = terms.map((term) => ({ label: term, href: termPage(iriIn(served, term)), concern: pageConcern("term-definition", term) }));
	return {
		error: `the ${name} scene shows the types that declare ${states}, and none of the types this page loaded declares any of these`,
		remedy: { do: OPEN_ADDRESS, addresses },
	};
}

/** Reads the scenes saved here, newest first. */
export async function savedScenes(why: string): Promise<TCallOutcome<TScene[]>> {
	const read = await typeRecords([sceneType()], "", why);
	return read.ok ? { ok: true, value: scenesOf(read.value.records.map(({ row }) => row)) } : read;
}

/** Returns the scenes a reader picks among: the `saved` ones, and each built-in one whose name no saved scene takes, since a
 *  saved scene of the same name is a reader's own adjustment of it. */
export function offeredScenes(saved: readonly TScene[]): TScene[] {
	const named = new Set(saved.map((scene) => scene.id));
	return [...saved, ...builtInScenes().filter((scene) => !named.has(scene.id))];
}

/** Reads the scene a reader picks by `name`. Refused where the page doesn't offer one: with the refusal of the saved scenes' read where that read
 *  was refused, since the scene may be among them. Throws what `check` throws where the views don't take the options the scene states. */
export async function readScene(name: string, why: string, check: (state: TSceneState) => void): Promise<TCallOutcome<TScene>> {
	const saved = await savedScenes(why);
	const scene = offeredScenes(saved.ok ? saved.value : []).find(({ id }) => id === name);
	if (scene !== undefined) {
		check(scene.state);
		return { ok: true, value: scene };
	}
	return saved.ok ? { ok: false, refusal: sceneUnoffered(name) } : saved;
}
