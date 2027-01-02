/**
 * A catalog a test declares: a compact spec of types, their fields by relation, their edges and their declarations, built
 * into the concern catalog a site returns, and declared as the page's step registry, as a read of actuality's steps holds it.
 */
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { DEFAULT_SORT_ORDER, edgeReach, type TTypeCatalog, type TTitledBy } from "@haibun/core/lib/domains/hypermedia.js";
import type { TIndexView, TOfferedCall } from "@haibun/core/lib/domains/index-view.js";
import type { TDomainDiscoveryInfo } from "@haibun/core/lib/step-discovery.js";
import { Access, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { pageRegistry, registryScope } from "../page/root.js";
import { stepsShown } from "./setup.js";
import { REGISTRY_EVENT, REGISTRY_STATUS, type TStepList } from "../page/machines/registry.js";

type TConcern = TTypeCatalog["persisted"][string];
type TRel = TConcern["properties"][string]["rel"];

/** The relation of an edge whose relation a spec doesn't state. */
const SPEC_EDGE_REL: TRel = "linksTo";

/** A catalog as a test states it: each type, with its fields by relation and its edges by their target types. A
 *  field that both `rels` and `edgeRanges` name is an edge under the relation `rels` names. */
export type TCatalogSpec = {
	types: string[];
	idFields?: Record<string, string>;
	rels?: Record<string, Record<string, string>>;
	edgeRanges?: Record<string, Record<string, string[]>>;
	/** The edges each type owns the targets of, as its topology states them. */
	owned?: Record<string, string[]>;
	queryable?: Record<string, string[]>;
	/** The values of each field of each type that its schema states as an enum, by the type and the field. */
	enums?: Record<string, Record<string, string[]>>;
	validTimeFields?: Record<string, string>;
	ui?: Record<string, Record<string, unknown>>;
	classIris?: Record<string, string>;
	titledBy?: Record<string, TTitledBy>;
	instrumentationTypes?: string[];
	/** The types whose records state how the deployment is set up, which a view hides by default. */
	configurationTypes?: string[];
	/** The levels at which each type declares its records, confidential where the spec doesn't state them. */
	accessLevels?: Record<string, AccessLevel[]>;
	/** Each type's superclasses, as its topology states them. */
	subClassOf?: Record<string, string[]>;
	/** The calls each type's records offer, by the rel that names each, as its topology states them. */
	links?: Record<string, Record<string, TOfferedCall>>;
	/** The media type of each content field of each type, as its topology declares it. */
	fieldMedia?: Record<string, Record<string, string>>;
	/** How the index and the record pane show each type's records, as its topology states it. */
	index?: Record<string, TIndexView>;
};

/** The media type `spec` declares for the content field `field` of `label`, as a property's concern states it. */
const mediaOf = (label: string, field: string, spec: TCatalogSpec): { mediaType?: string } => {
	const mediaType = spec.fieldMedia?.[label]?.[field];
	return mediaType === undefined ? {} : { mediaType };
};

/** Returns the concern catalog `spec` states. A type's id field is `id` and its valid time `generatedAtTime` where the spec
 *  doesn't state them. */
export function catalogOf(spec: TCatalogSpec): TTypeCatalog {
	const persisted: Record<string, TConcern> = {};
	for (const label of spec.types) {
		const rels = spec.rels?.[label] ?? {};
		const edgeRanges = spec.edgeRanges?.[label] ?? {};
		const titled = spec.titledBy?.[label];
		const time = spec.validTimeFields?.[label] ?? "generatedAtTime";
		persisted[label] = {
			domainKey: label,
			label,
			idField: spec.idFields?.[label] ?? "id",
			identity: MADE_HERE,
			asType: spec.classIris?.[label],
			subClassOf: spec.subClassOf?.[label] ?? [],
			jsonSchema: {},
			// A spec's relations are a test's, which the type doesn't check against the ontology's.
			properties: Object.fromEntries(
				Object.entries(rels).flatMap(([field, rel]) => (edgeRanges[field] === undefined ? [[field, { term: field, rel: rel as TRel, ...mediaOf(label, field, spec) }]] : [])),
			),
			edges: Object.fromEntries(
				Object.entries(edgeRanges).map(([edge, targets]) => [
					edge,
					{
						term: edge,
						rel: (rels[edge] ?? SPEC_EDGE_REL) as TRel,
						targets,
						open: edgeReach(targets, []).open,
						...(spec.owned?.[label]?.includes(edge) ? { owns: true as const } : {}),
					},
				]),
			),
			enums: spec.enums?.[label] ?? {},
			queryable: spec.queryable?.[label] ?? [],
			// A test type orders by its time field and generatedAtTime, as a type without sort columns does.
			sortable: [...new Set([time, "generatedAtTime"])].sort(),
			defaultOrder: { field: time, order: DEFAULT_SORT_ORDER },
			accessLevels: spec.accessLevels?.[label] ?? [Access.confidential],
			validTimeField: time,
			displayLabel: titled?.key,
			declared: false,
			instrumentation: spec.instrumentationTypes?.includes(label) === true,
			configuration: spec.configurationTypes?.includes(label) === true,
			forksWhenSent: false,
			keepsRevisions: false,
			ui: spec.ui?.[label],
			links: spec.links?.[label] ?? {},
			description: label,
			incomingTallies: [],
			index: spec.index?.[label],
		};
	}
	return { persisted, references: {} };
}

/** Declares `concerns` and `domains` as the page's step registry, read from the site, with the steps the registry holds. */
export function declareCatalog(concerns: TTypeCatalog, domains: Record<string, TDomainDiscoveryInfo> = {}): void {
	const held = pageRegistry().state.get();
	const { steps, steppers } = held.status === REGISTRY_STATUS.READ ? held.read.list : { steps: [], steppers: [] };
	declareRegistry({ steps, steppers, domains, concerns, predicates: [] });
}

/** Declares what a read of the step definitions holds as the page's step registry, read from the site: the steps,
 *  the domains, the catalog and the predicates, with their steppers where a test reads them. */
export function declareRegistry(shown: Omit<TStepList, "mayCall" | "steppers" | "version"> & Partial<Pick<TStepList, "steppers" | "version">>): void {
	pageRegistry().dispatch({ type: REGISTRY_EVENT.READ, read: { from: "site", list: { version: "declared", steppers: [], ...shown, mayCall: registryScope().mayCall } } });
}

/** Returns the domains of the UI declarations `spec` names under a key that isn't one of its types, as a view a site declares
 *  is a domain without a type. */
export const domainsOf = (spec: TCatalogSpec): Record<string, TDomainDiscoveryInfo> =>
	Object.fromEntries(Object.entries(spec.ui ?? {}).flatMap(([key, ui]) => (spec.types.includes(key) ? [] : [[key, { ui }]])));

/** Declares the catalog `spec` states as the page's step registry. */
export const declareSpec = (spec: TCatalogSpec): void => declareCatalog(catalogOf(spec), domainsOf(spec));

/** The graph source's read steps, as the show steps step describes them to `stepsShown`. */
export const GRAPH_READ_STEPS = (["graphQuery", "density", "getClusteredQuads", "getIndividualWithEdges", "getSelectValues"] as const).map((stepName) => ({
	method: `GraphSourceStepper-${stepName}`,
	stepperName: "GraphSourceStepper",
	stepName,
	pattern: stepName,
	contract: { read: true as const },
	readsRecordsAt: Access.unrestricted,
}));

/** Declares the catalog `spec` states, with the graph source's reads, as the registry of a page that reads a run. */
export const declareGraphSpec = (spec: TCatalogSpec): void =>
	declareRegistry({ ...stepsShown(GRAPH_READ_STEPS), domains: domainsOf(spec), concerns: catalogOf(spec), predicates: [] });
