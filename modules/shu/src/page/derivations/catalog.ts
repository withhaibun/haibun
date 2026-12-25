/**
 * Every part of actuality's concern catalog a view reads, derived once per catalog (SH27): the types, each type's id field,
 * its fields by relation and their ranges (HM17), its edges and the types each may point at, its queryable fields, its valid
 * time, its title, the component it declares, the instrumentation types, and the actor and role edges by which a view lays
 * out records. A new catalog is a new key, so the page derives it again.
 */
import {
	LinkRelations,
	REL_PRESENTATION,
	RESOURCE_LABEL,
	fromActorRels,
	getRelPresentation,
	getPropertyDefinitions,
	isSubPropertyOf,
	roleRels,
	toActorRels,
} from "@haibun/core/lib/domains/resources.js";
import { ownedEdgesOf, titledByOf, type TConcernCatalog, type THypermediaConcern, type TTitledBy } from "@haibun/core/lib/domains/hypermedia.js";
import type { TDomainDiscoveryInfo } from "@haibun/core/lib/step-discovery.js";
import type { TRelRange } from "@haibun/core/lib/domains/link-relations.js";
import type { TSourceLink } from "@haibun/core/lib/domains/source-link.js";
import { iriIn, namespacesOfType } from "@haibun/core/lib/domains/context-terms.js";
import { DomainKeySchema, type TDomainKey } from "@haibun/core/lib/domains/domains.js";
import { locatingField } from "@haibun/core/lib/domains/domain-topology.js";
import { ACTION_BAR_ASK_SLOT, ACTION_BAR_CHAT_SLOT, SHU_TAG } from "../../domains/elements.js";
import { bodyIdOf, formsByKind, type TReading } from "@haibun/core/lib/records/derivations/bodies.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { propertyVocabulary } from "../../derivations/ontology-projection.js";

/** What a catalog derives from: the concern catalog and the domains actuality declares, as a read of its steps holds them. */
export type TCatalogSource = { concerns: TConcernCatalog; domains: Record<string, TDomainDiscoveryInfo> };

/** What the ontology declares of one relation: its IRI, its range, and how a view shows it. */
export type TPropertyDefinition = {
	iri: string;
	range: TRelRange;
	label?: string;
	icon?: string;
	subPropertyOf?: string | string[];
	presentation?: "summary" | "body" | "governance";
};

export type TUiDeclaration = { domainKey: TDomainKey; ui: Record<string, unknown>; source?: TSourceLink };

/** The parts of a catalog a view reads. */
export type TCatalog = {
	types: string[];
	idFields: Record<string, string>;
	/** Each type's properties, by the relation each declares. */
	rels: Record<string, Record<string, string>>;
	/** Each type's fields, its properties and its edges, by the relation each declares. */
	fieldRels: Record<string, Record<string, string>>;
	/** Each type's edges, and the target types of each. */
	edgeRanges: Record<string, Record<string, string[]>>;
	/** The types each edge may point at, by the edge's name, from the last type that declares it. */
	edgeTargets: Map<string, string[]>;
	properties: Record<string, string[]>;
	queryable: Record<string, string[]>;
	/** The values of each field of each type that its schema states as an enum, by the type and the field. */
	enums: Record<string, Record<string, string[]>>;
	validTimeFields: Record<string, string>;
	summary: Record<string, string[]>;
	ui: Record<string, Record<string, unknown>>;
	/** The declarations of the components each tag names, by the tag. */
	uiByComponent: Map<string, TUiDeclaration[]>;
	propertyDefinitions: Record<string, TPropertyDefinition>;
	classIris: Record<string, string>;
	titledBy: Record<string, TTitledBy>;
	/** The edges each type owns the targets of, by the type. */
	ownedEdges: Record<string, ReadonlySet<string>>;
	instrumentationTypes: Set<string>;
	/** The field of each type that names a record by its path or its web address (`locatingField`), by the type, which a document's link names. */
	locatingFields: Record<string, string>;
	/** The media type of each content field of each type, by the type and the field, as its declaration states it. */
	fieldMedia: Record<string, Record<string, string>>;
	/** The field of each type whose relation is name, by the type, where its type has one: the field a surface shows a type's name by. */
	nameFields: Record<string, string>;
	/** Each edge's relation, by the edge's name. */
	edgeRels: Record<string, string>;
	roleEdgeLabels: readonly string[];
	/** The edges that name the record a record is part of: each edge whose relation is a subproperty of isPartOf, by name. */
	containerEdgeLabels: readonly string[];
	/** The category fields of every type the catalog declares (`categoryFields`), each once: what a graph's nodes group by beside their
	 *  type, their role and their site. */
	categoryFieldLabels: readonly string[];
	roleEdgeLabelSet: ReadonlySet<string>;
	fromActorEdgeLabels: ReadonlySet<string>;
	toActorEdgeLabels: ReadonlySet<string>;
	roleNouns: ReadonlyMap<string, string>;
	declaredEdgeLabels: ReadonlyMap<string, string>;
};

const derived = new WeakMap<TCatalogSource, TCatalog>();

/** Returns the parts of `source`'s catalog, derived at the first call for the source. */
export function catalogOf(source: TCatalogSource): TCatalog {
	const held = derived.get(source);
	if (held !== undefined) return held;
	const made = derive(source);
	derived.set(source, made);
	return made;
}

/** The core relations' definitions, by relation, which every catalog reads, each with the absolute IRI a link to it opens. */
function propertyDefinitions(): Record<string, TPropertyDefinition> {
	const namespaces = namespacesOfType({});
	return Object.fromEntries(
		getPropertyDefinitions().map((entry) => [
			entry.id,
			{
				iri: iriIn(namespaces, entry.iri),
				range: entry.range,
				label: entry.label,
				icon: entry.icon,
				subPropertyOf: entry.subPropertyOf,
				presentation: entry.presentation,
			} satisfies TPropertyDefinition,
		]),
	);
}

/** Returns the actor edges classified under `upper`, each with its ordering weight: core's relations declared under `upper`,
 *  with their declared role priority, and each concern edge whose relation classifies under `upper`, with its own. */
function actorEdgeWeights(concerns: TConcernCatalog, upper: string, coreRels: ReadonlySet<string>): Map<string, number> {
	const corePriority = new Map(getPropertyDefinitions().map((d) => [d.id, d.rolePriority]));
	const weights = new Map<string, number>();
	for (const rel of coreRels) {
		const priority = corePriority.get(rel);
		weights.set(rel, priority === undefined ? 0 : priority);
	}
	for (const concern of Object.values(concerns.persisted)) {
		for (const [edgeName, edge] of Object.entries(concern.edges)) {
			if (!isSubPropertyOf(edge.rel, upper)) continue;
			const declared = edge.rolePriority === undefined ? 0 : edge.rolePriority;
			const held = weights.get(edgeName);
			weights.set(edgeName, held === undefined ? declared : Math.max(held, declared));
		}
	}
	return weights;
}

function derive({ concerns, domains }: TCatalogSource): TCatalog {
	const catalog: TCatalog = {
		types: [],
		idFields: {},
		rels: {},
		fieldRels: {},
		edgeRanges: {},
		edgeTargets: new Map(),
		properties: {},
		queryable: {},
		enums: {},
		validTimeFields: {},
		summary: {},
		ui: {},
		uiByComponent: new Map(),
		propertyDefinitions: propertyDefinitions(),
		classIris: {},
		titledBy: {},
		ownedEdges: {},
		instrumentationTypes: new Set(),
		locatingFields: {},
		fieldMedia: {},
		nameFields: {},
		edgeRels: {},
		roleEdgeLabels: [],
		containerEdgeLabels: [],
		categoryFieldLabels: [],
		roleEdgeLabelSet: new Set(),
		fromActorEdgeLabels: new Set(),
		toActorEdgeLabels: new Set(),
		roleNouns: new Map(),
		declaredEdgeLabels: new Map(),
	};
	const roleNouns = new Map<string, string>();
	const declaredEdgeLabels = new Map<string, string>();
	for (const [label, concern] of Object.entries(concerns.persisted)) {
		catalog.types.push(label);
		const title = titledByOf(concern);
		if (title !== undefined) catalog.titledBy[label] = title;
		catalog.ownedEdges[label] = ownedEdgesOf(concern.edges);
		if (concern.instrumentation) catalog.instrumentationTypes.add(label);
		const locating = locatingField(concern.keys, (field) => concern.properties[field]?.rel);
		if (locating !== undefined) catalog.locatingFields[label] = locating;
		catalog.fieldMedia[label] = Object.fromEntries(Object.entries(concern.properties).flatMap(([field, { mediaType }]) => (mediaType === undefined ? [] : [[field, mediaType]])));
		const nameField = Object.entries(concern.properties).find(([, prop]) => prop.rel === LinkRelations.NAME.rel)?.[0];
		if (nameField !== undefined) catalog.nameFields[label] = nameField;
		catalog.idFields[label] = concern.idField;
		if (concern.asType !== undefined) catalog.classIris[label] = concern.asType;
		if (concern.queryable.length > 0) catalog.queryable[label] = concern.queryable;
		catalog.enums[label] = concern.enums;
		if (concern.validTimeField !== undefined) catalog.validTimeFields[label] = concern.validTimeField;
		catalog.rels[label] = Object.fromEntries(Object.entries(concern.properties).map(([field, prop]) => [field, prop.rel]));
		catalog.fieldRels[label] = { ...catalog.rels[label], ...Object.fromEntries(Object.entries(concern.edges).map(([edgeName, edge]) => [edgeName, edge.rel])) };
		catalog.properties[label] = Object.keys(concern.properties);
		const summary = Object.entries(concern.properties)
			.filter(([, prop]) => getRelPresentation(prop.rel) === REL_PRESENTATION.summary || prop.rel === LinkRelations.CONTEXT.rel)
			.map(([field]) => field);
		if (summary.length > 0) catalog.summary[label] = summary;
		const edges = Object.entries(concern.edges);
		if (edges.length > 0) catalog.edgeRanges[label] = Object.fromEntries(edges.map(([edgeName, edge]) => [edgeName, edge.targets]));
		for (const [edgeName, edge] of edges) {
			catalog.edgeTargets.set(edgeName, edge.targets);
			catalog.edgeRels[edgeName] = edge.rel;
			if (edge.roleNoun !== undefined && !roleNouns.has(edgeName)) roleNouns.set(edgeName, edge.roleNoun);
			if (edge.label !== undefined && !declaredEdgeLabels.has(edgeName)) declaredEdgeLabels.set(edgeName, edge.label);
		}
		if (concern.ui !== undefined) catalog.ui[label] = concern.ui;
	}
	// A concern that declares both `topology.persistedAs` and a selector arrives in the catalog by its label and among the
	// domains by its selector, so the domains add a component the catalog doesn't name. A component's declaration is the one
	// that names its script, ahead of a domain whose products render in the component without naming it.
	const components = new Set(Object.values(catalog.ui).flatMap((entry) => (typeof entry.component === "string" ? [entry.component] : [])));
	const scripted = (named: boolean) => Object.entries(domains).filter(([, info]) => (typeof info.ui?.js === "string") === named);
	for (const [domainKey, info] of [...scripted(true), ...scripted(false)]) {
		if (info.ui === undefined || catalog.ui[domainKey] !== undefined) continue;
		const component = typeof info.ui.component === "string" ? info.ui.component : undefined;
		if (component !== undefined && components.has(component)) continue;
		catalog.ui[domainKey] = info.ui;
		if (component !== undefined) components.add(component);
	}
	for (const [domainKey, entry] of Object.entries(catalog.ui)) {
		if (typeof entry.component !== "string") continue;
		const held = catalog.uiByComponent.get(entry.component);
		const source = domains[domainKey]?._links?.source;
		const declaration = { domainKey: DomainKeySchema.parse(domainKey), ui: entry, ...(source === undefined ? {} : { source }) };
		catalog.uiByComponent.set(entry.component, held === undefined ? [declaration] : [...held, declaration]);
	}
	const roleEdgeLabels = [...actorEdgeWeights(concerns, LinkRelations.IN_ROLE_OF.rel, roleRels()).entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.map(([k]) => k);
	const containerEdgeLabels = Object.entries(catalog.edgeRels)
		.filter(([, rel]) => isSubPropertyOf(rel, LinkRelations.PART_OF.rel))
		.map(([edge]) => edge)
		.sort();
	return {
		...catalog,
		roleEdgeLabels,
		roleEdgeLabelSet: new Set(roleEdgeLabels),
		containerEdgeLabels,
		categoryFieldLabels: [...new Set(Object.keys(catalog.rels).flatMap((label) => categoryFields(catalog, label)))].sort(),
		fromActorEdgeLabels: new Set(actorEdgeWeights(concerns, LinkRelations.FROM_ACTOR.rel, fromActorRels()).keys()),
		toActorEdgeLabels: new Set(actorEdgeWeights(concerns, LinkRelations.TO_ACTOR.rel, toActorRels()).keys()),
		roleNouns,
		declaredEdgeLabels,
	};
}

/** Returns the content field that holds `reading` of the record `of`, where its type keeps the texts an edit replaces, so several people may edit it, or
 *  undefined where it doesn't. */
export function editedField({ keepsRevisions, properties }: THypermediaConcern, of: TRecordName, reading: Pick<TReading, "body" | "media">): string | undefined {
	if (!keepsRevisions) return undefined;
	const contents = Object.entries(properties).flatMap(([field, { mediaType, kind }]) =>
		mediaType === undefined ? [] : [{ field, mediaType, ...(kind === undefined ? {} : { kind }) }],
	);
	const forms = [...formsByKind(of.label, contents)].find(([kind, declared]) => bodyIdOf(of.id, kind, declared) === reading.body)?.[1];
	return forms?.find(({ mediaType }) => mediaType === reading.media)?.field;
}

/** Returns the range of the relation the field `field` of `label` declares, a property or an edge, from the relation's
 *  property definition, or undefined where the type doesn't declare the field or its relation doesn't have a definition (HM17). */
export function rangeOf(catalog: TCatalog, label: string, field: string): TPropertyDefinition["range"] | undefined {
	const rel = catalog.fieldRels[label]?.[field];
	return rel === undefined ? undefined : catalog.propertyDefinitions[rel]?.range;
}

/** Returns the types an edge may point at from `sourceLabel`, else from the type that declares an edge of that name last, or
 *  undefined where `sourceLabel` declares the name a property, whatever another type declares it, or the catalog doesn't declare an edge of that name. */
export function edgeTargetLabels(catalog: TCatalog, edgeType: string, sourceLabel: string | undefined): string[] | undefined {
	if (sourceLabel !== undefined && catalog.rels[sourceLabel]?.[edgeType] !== undefined) return undefined;
	const fromSource = sourceLabel === undefined ? undefined : catalog.edgeRanges[sourceLabel]?.[edgeType];
	return fromSource === undefined ? catalog.edgeTargets.get(edgeType) : fromSource;
}

/** Returns the type of the record a field of `label` names, where the type declares the field an edge to one type other than
 *  the generic resource. */
export function edgeRecordType(catalog: TCatalog, label: string, field: string): string | undefined {
	const labels = catalog.edgeRanges[label]?.[field];
	const range = labels?.length === 1 ? labels[0] : undefined;
	return range === RESOURCE_LABEL ? undefined : range;
}

/** Whether a type is one of haibun's own: its class IRI is in haibun's vocabulary, where a standard's or a consumer's isn't. */
export function isSystemSchemaType(catalog: TCatalog, label: string): boolean {
	const iri = catalog.classIris[label];
	return iri !== undefined && propertyVocabulary(iri).source === "haibun";
}

/** The relations in the order a view shows a type's fields, from `LinkRelations`' declaration order. */
const REL_PRIORITY = Object.values(LinkRelations).map((lr) => lr.rel);

/** Returns a type's fields in the order of their relations' priority, then by name, or an empty list for an undeclared type. */
export function propertyOrder(catalog: TCatalog, label: string): string[] {
	const labelRels = catalog.rels[label];
	const props = catalog.properties[label];
	if (labelRels === undefined || props === undefined) return [];
	const byPriority = REL_PRIORITY.flatMap((rel) => props.filter((p) => labelRels[p] === rel));
	return [...byPriority, ...props.filter((p) => !byPriority.includes(p)).sort()];
}

/** Returns the views the catalog declares: each domain whose UI names an element a column can hold. */
export const declaredViews = (catalog: TCatalog): string[] =>
	Object.entries(catalog.ui)
		.filter(([, ui]) => typeof ui.component === "string")
		.map(([view]) => view);

/** Returns the element a view is shown in: what its domain declares, else the view's own name, which is an element's. */
export function componentOfView(catalog: TCatalog, view: string): string {
	const component = catalog.ui[view]?.component;
	return typeof component === "string" ? component : view;
}

/** Returns the component a record of `label` opens as, or undefined for the generic view. A declaration with a slot mounts a
 *  panel about the type into the slot, and doesn't name a record's view. */
export function recordComponent(catalog: TCatalog, label: string): string | undefined {
	const ui = catalog.ui[label];
	if (ui === undefined || typeof ui.slot === "string") return undefined;
	return typeof ui.component === "string" ? ui.component : undefined;
}

/** The component a product renders in, and the slot its type's UI names, where it names one. */
export type TResolvedUi = { component: string; slot: string | undefined };

/** Returns the component a product renders in: the `_component` its type's domain stamped, else the component its type
 *  declares, else the thread column for a collection (a product that carries `items`) and the entity column for a single
 *  record. Each product resolves to one component. */
export function resolveUi(catalog: TCatalog, product: Record<string, unknown>): TResolvedUi {
	const type = typeof product._type === "string" ? product._type : undefined;
	const ui = type === undefined ? undefined : catalog.ui[type];
	const declared = typeof product._component === "string" ? product._component : type === undefined ? undefined : recordComponent(catalog, type);
	const isCollection = Array.isArray(product.items) && product.items.length > 0;
	const component = declared !== undefined ? declared : isCollection ? SHU_TAG.THREAD_COLUMN : SHU_TAG.ENTITY_COLUMN;
	return { component, slot: typeof ui?.slot === "string" ? ui.slot : undefined };
}

/** Returns the type whose records open in `component`, as the type's declaration names it. Throws where the catalog
 *  doesn't declare one type that way. */
export function typeShownIn(catalog: TCatalog, component: string): string {
	const types = catalog.types.filter((label) => recordComponent(catalog, label) === component);
	if (types.length !== 1) throw new Error(`the catalog declares ${types.length} types whose records open in <${component}> (${types.join(", ")}), where a view reads one`);
	return types[0] as string;
}

/** Returns the declaration of the component `component` names when the catalog has one. Throws where more than one
 *  concern declares it. */
export function uiOfComponent(catalog: TCatalog, component: string): Record<string, unknown> | undefined {
	return uiDeclarationOfComponent(catalog, component)?.ui;
}

/** Returns the declaration, including the domain and source that name `component` when the catalog has one. */
export function uiDeclarationOfComponent(catalog: TCatalog, component: string): TUiDeclaration | undefined {
	const matches = catalog.uiByComponent.get(component);
	if (matches === undefined) return undefined;
	if (matches.length > 1) throw new Error(`${matches.length} concerns declare the UI extension of component ${component}`);
	return matches[0];
}

/** Returns the concern that presents `kind` (`ui.presents`), such as the site's graph view, or undefined where a concern doesn't present it. */
export function uiPresenting(catalog: TCatalog, kind: string): { type: string; ui: Record<string, unknown> } | undefined {
	const found = Object.entries(catalog.ui).find(([, ui]) => ui.presents === kind);
	return found === undefined ? undefined : { type: found[0], ui: found[1] };
}

/** Returns the tags of the elements the concerns mount in `slot`. */
export const uiExtensionTags = (catalog: TCatalog, slot: string): string[] =>
	Object.values(catalog.ui)
		.filter((ui) => ui.slot === slot && typeof ui.component === "string")
		.map((ui) => String(ui.component));

/** The slots of the actions bar: its input line in every mode, and the ask's own row. */
export const ACTION_BAR_SLOTS = { chat: ACTION_BAR_CHAT_SLOT, ask: ACTION_BAR_ASK_SLOT } as const;

/** One option a sub-search offers: the value its restriction runs on (a property's text, or an edge the address of the record
 *  it reaches), and the label the option shows, which is the record's display label where its type declares one. */
export type TSelectOption = { value: string; label: string };

/** The most options a sub-search will hold: a field whose found values are more than this offers no sub-search at all, rather
 *  than a truncated list, so no reader is handed a hundred thousand records to pick one from (haibun#197, "not where there's
 *  going to be a zillion objects"). One bound for every field, enum, property or edge: the rule names no type and no edge. */
// X-DECISION: a chip's sub-searches are the records its edges reach, offered from the records the surface found and bounded
// by `SUB_SEARCH_BOUND`. A sub-search stays a `value` restriction among the conjuncts of the address's one class expression
// (`page/derivations/index-query.ts`): a property restricts to a literal, an edge to the reached record's address
// (`agent value Agent:local/1`), which `compiled-expression.ts` already runs as the same store filter a filter link runs, so
// no second filter language is written. Which edges a type offers comes from its declared topology (`edgeRanges`, one
// declared record type as the range), and which values from the records of that range the reading found, as the type chips
// offer only found types (`selectValuesFor`, `pipelines/graph-source.ts`).
export const SUB_SEARCH_BOUND = 20;

/** Returns a type's category fields, whose values categorise its records: those it declares as a facet (`as:context`), those its schema
 *  states as an enum, which take the enum's values (`enumValuesIn`), and those it declares as an edge to one record type, which take the
 *  records of that range (`edgeSubSearchRanges`). A filter offers each as a dropdown and a view groups the records by each, so the two
 *  read one list. A type the catalog doesn't declare doesn't have one. */
export function categoryFields(catalog: TCatalog, label: string): string[] {
	const rels = catalog.rels[label];
	if (rels === undefined) return [];
	const facets = Object.entries(rels)
		.filter(([, rel]) => rel === LinkRelations.CONTEXT.rel)
		.map(([property]) => property);
	return [...new Set([...facets, ...Object.keys(catalog.enums[label] ?? {}), ...Object.keys(edgeSubSearchRanges(catalog, label))])].sort();
}

/** Where an edge's sub-search reads its options from: the one record type it reaches, and the fields that hold such a record's
 *  id and, where its type declares one, its display name. */
export type TSubSearchRange = { range: string; idField: string; nameField?: string };

/** Returns the fields of `label` it declares as an edge to exactly one declared record type, each by the type it reaches and
 *  the fields that identify and name such a record. An edge with more than one possible range, or a range the catalog doesn't
 *  declare as a record type, offers no sub-search: its options would name records of a type the reader can't see, or of more
 *  than one. */
export function edgeSubSearchRanges(catalog: TCatalog, label: string): Record<string, TSubSearchRange> {
	const ranges = catalog.edgeRanges[label];
	if (ranges === undefined) return {};
	return Object.fromEntries(
		Object.keys(ranges).flatMap((edge) => {
			const range = edgeRecordType(catalog, label, edge);
			const idField = range === undefined ? undefined : catalog.idFields[range];
			return range === undefined || idField === undefined ? [] : [[edge, { range, idField, nameField: catalog.nameFields[range] }] as const];
		}),
	);
}

/** Returns the options the records `records` of one edge's range offer, each labelled by the reached type's name field where it
 *  declares one and by its id otherwise, and valued by the address a class expression names the record by
 *  (`Agent:local/1`), which the store matches at the edge's other end. Undefined where they are more than `SUB_SEARCH_BOUND`,
 *  which offers no sub-search at all. */
export function edgeOptions({ range, idField, nameField }: TSubSearchRange, records: readonly Record<string, unknown>[]): TSelectOption[] | undefined {
	if (records.length > SUB_SEARCH_BOUND) return undefined;
	return records.flatMap((record) => {
		const id = record[idField];
		if (typeof id !== "string") return [];
		const named = nameField === undefined ? undefined : record[nameField];
		return [{ value: `${range}:${id}`, label: typeof named === "string" && named !== "" ? named : id }];
	});
}

/** Returns the values the schema of `label` states for `field` as an enum, or undefined where the field isn't an enum. */
export const enumValuesIn = (catalog: TCatalog, label: string, field: string): string[] | undefined => catalog.enums[label]?.[field];

/** Returns the types the actor edges of `sourceTypes` point at: whom an exchange between them is with, from the declared
 *  ranges, since a type a reading leaves out isn't read and its edges aren't there to read. */
export function actorTypesFor(catalog: TCatalog, sourceTypes: Iterable<string>): string[] {
	const actorEdges = new Set([...catalog.fromActorEdgeLabels, ...catalog.toActorEdgeLabels]);
	const types = new Set<string>();
	for (const source of sourceTypes) {
		const ranges = catalog.edgeRanges[source];
		if (ranges === undefined) continue;
		for (const [edge, targets] of Object.entries(ranges)) if (actorEdges.has(edge)) for (const target of targets) types.add(target);
	}
	return [...types];
}

/** Returns the types of a catalog declared as a kind of the class `iri`. */
export const typesOfClass = (persisted: Readonly<Record<string, Pick<THypermediaConcern, "label" | "subClassOf">>>, iri: string): string[] =>
	Object.values(persisted)
		.filter(({ subClassOf }) => subClassOf.includes(iri))
		.map(({ label }) => label);

/** Returns the types at the other end of each edge of `concern` whose relation is one of `rels` or beneath one. */
export const typesAlong = ({ edges }: Pick<THypermediaConcern, "edges">, rels: readonly string[]): string[] =>
	Object.values(edges).flatMap(({ rel, targets }) => (rels.some((upper) => isSubPropertyOf(rel, upper)) ? targets : []));
