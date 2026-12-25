/**
 * Actuality's concern catalog as a view and a read look it up (`page/derivations/catalog.ts`), from the catalog of the step
 * registry the page holds. Each reader throws before the page reads actuality's steps, and names what it read. The dropdown
 * values each type offers are held in the root, across the page's bundles.
 */
import { locatedAtOf } from "@haibun/core/lib/mdld/domains/typed-links.js";
import {
	landingTypeOf,
	primaryFieldsOf,
	threadEdgesOf,
	typeGroupOf,
	typeGroupsOf,
	type TConcernCatalog,
	type THypermediaConcern,
	type TTitledBy,
	type TTypeGroup,
} from "@haibun/core/lib/domains/hypermedia.js";
import { isSubPropertyOf, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { bodyIdOf, formsByKind, type TReading } from "@haibun/core/lib/records/derivations/bodies.js";
import { CallLinksSchema, type TCallLink } from "@haibun/core/lib/domains/call-links.js";
import { offeredLinksOf } from "@haibun/core/lib/records/derivations/read-records.js";
import { pageRegistry, selectValues } from "../root.js";
import * as Catalog from "../derivations/catalog.js";
import { targetTypes } from "../ask/derivations/ask-steps.js";
import { heldCatalog, heldSteps, holdsCatalog } from "../pipelines/held-catalog.js";
import type { TRefContext } from "../derivations/markdown.js";
import { browserRelOf } from "../graph/derivations/paint-select.js";
import { VIEW } from "../graph/domains/views.js";
import { graphShownBy, type TGraphShown } from "../derivations/graph-shown.js";
import { restrictedFields } from "../derivations/index-query.js";
import { GRAPH_PARAM, type TRouteParam, type TRouteState } from "../domains/route.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";

/** Returns the catalog the page holds. Throws before the page reads actuality's steps, and names what `what` read. */
const catalog = (what: string): Catalog.TCatalog => heldCatalog(pageRegistry(), what);

/** Whether the page holds a catalog, which a page that carries a record without the site's registry doesn't. */
export const hasCatalog = (): boolean => holdsCatalog(pageRegistry());

/** Calls `listener` each time the page's read of actuality's steps changes, which is when the catalog the page holds changes. Returns the call that stops it. */
export const followCatalog = (listener: () => void): (() => void) => pageRegistry().state.subscribe(listener);

/** Returns the type the index opens on where the address doesn't name one, or undefined where every type the catalog declares is in a
 *  hidden group and none states `index.landing` (`landingTypeOf`). */
export const landingType = (): string | undefined => landingTypeOf(getConcernCatalog().persisted);

/** Returns each group of types a view hides until a reader shows it, with its label and its types (`typeGroupsOf`). */
export const typeGroups = (): TTypeGroup[] => typeGroupsOf(getConcernCatalog().persisted);

/** Returns the label and declaration of each UI extension the concerns mount in one of `slots` from a script. */
export const slotExtensions = (slots: ReadonlyArray<string>): Array<[string, Record<string, unknown>]> =>
	Object.entries(catalog("the slot extensions").ui).filter(([, ui]) => slots.includes(String(ui.slot)) && ui.js !== undefined);

/** Returns the conversation target types an ask lists the records of: a model's, a group's. */
export const conversationTargetTypes = (): string[] => targetTypes(getConcernCatalog());

/** Returns the concern catalog the page holds. */
export const getConcernCatalog = (): TConcernCatalog => heldSteps(pageRegistry(), "the concern catalog").concerns;

/** Returns each type the catalog declares with its fields by relation. */
export const getTypeRels = (): Record<string, Record<string, string>> => catalog("the fields of each type").rels;

/** Returns a type's fields by relation, or undefined where the catalog doesn't declare the type. */
export const getRels = (label: string): Record<string, string> | undefined => catalog(`the fields of ${label}`).rels[label];

export const classIriOf = (label: string): string | undefined => catalog(`the standard class of ${label}`).classIris[label];

const NO_OWNED_EDGES: ReadonlySet<string> = new Set();

/** Whether records persist under `name`, which a `#Type` link names. */
const isKnownType = (name: string): boolean => getRels(name) !== undefined;

/** Returns every type the catalog declares. */
export const getTypes = (): string[] => catalog("the types").types;

/** Returns the relation a field of `label` declares, a property or an edge, or undefined where it doesn't declare the field. */
export const getFieldRel = (label: string, field: string): string | undefined => catalog(`the relation of ${label}.${field}`).fieldRels[label]?.[field];

/** Returns the range of the relation a field of `label` declares (HM17). */
export const rangeOf = (label: string, field: string): Catalog.TPropertyDefinition["range"] | undefined => Catalog.rangeOf(catalog(`the range of ${label}.${field}`), label, field);

/** Whether a type is one of haibun's own. */
export const isSystemSchemaType = (label: string): boolean => Catalog.isSystemSchemaType(catalog(`whether ${label} is haibun's`), label);

/** Returns the property or edge that titles a type, where it declares one. */
export const getTitledBy = (label: string): TTitledBy | undefined => catalog(`the title of ${label}`).titledBy[label];

/** Returns the edges a type owns the targets of, empty where it declares none. */
export const getOwnedEdges = (label: string): ReadonlySet<string> => catalog(`the owned edges of ${label}`).ownedEdges[label] ?? NO_OWNED_EDGES;

/** The types whose declaration states they record actuality itself, which a graph hides until a reader shows them. */
export const instrumentationTypes = (): ReadonlySet<string> => catalog("the instrumentation types").instrumentationTypes;

/** The link relation of a stored predicate in a graph, through the catalog the page holds (`browserRelOf`). */
export const relationOfPredicate = (predicate: string, graph: string): string => browserRelOf(catalog(`the relation of ${graph}.${predicate}`), predicate, graph);

/** Returns what the ontology declares of a relation, or undefined for a relation it doesn't declare. */
export const getPropertyDefinition = (rel: string): Catalog.TPropertyDefinition | undefined => catalog(`the definition of ${rel}`).propertyDefinitions[rel];

/** Returns the IRI of the relation the field `field` of `label` declares, or undefined where the type or the ontology doesn't declare one. */
export const fieldIri = (label: string, field: string): string | undefined => {
	const rel = getFieldRel(label, field);
	return rel === undefined ? undefined : getPropertyDefinition(rel)?.iri;
};

/** Returns the IRI the ontology declares for the relation a field named `predicate` states in any type, or undefined where no type declares the field. */
export const predicateIri = (predicate: string): string | undefined => {
	const known = catalog(`the IRI of ${predicate}`);
	const rel = Object.values(known.fieldRels).find((rels) => rels[predicate] !== undefined)?.[predicate];
	return rel === undefined ? undefined : known.propertyDefinitions[rel]?.iri;
};

/** Returns a type's edges and the types each may point at, or undefined where it doesn't declare an edge. */
export const getEdgeRanges = (label: string): Record<string, string[]> | undefined => catalog(`the edges of ${label}`).edgeRanges[label];

/** Returns the types an edge may point at from `sourceLabel`, else from any type that declares it. */
export const getEdgeTargetLabels = (edgeType: string, sourceLabel?: string): string[] | undefined =>
	Catalog.edgeTargetLabels(catalog(`the targets of ${edgeType}`), edgeType, sourceLabel);

/** Returns the type of the record a field of `label` names, where the field is an edge to one type. */
export const edgeRecordType = (label: string, field: string): string | undefined => Catalog.edgeRecordType(catalog(`the record type of ${label}.${field}`), label, field);

/** Returns the edge of a type whose relation is `rel`, or undefined where the type doesn't declare one. */
export const edgeOfRel = (label: string, rel: string): string | undefined =>
	Object.entries(getConcernCatalog().persisted[label]?.edges ?? {}).find(([, edge]) => edge.rel === rel)?.[0];

/** Whether the type `label` declares `edge` among its own edges, where an edge the store adds to every record, such as its provenance, isn't. */
export const declaresEdge = (label: string, edge: string): boolean => catalog(`the edges of ${label}`).edgeRanges[label]?.[edge] !== undefined;

/** Returns a type's id field, or undefined where the catalog doesn't declare the type. */
export const getIdField = (label: string): string | undefined => catalog(`the id field of ${label}`).idFields[label];

/** Returns the fields a type accepts as query filters, or an empty list where it doesn't declare one. */
export function getQueryableFields(label: string): string[] {
	const queryable = catalog(`the queryable fields of ${label}`).queryable[label];
	return queryable === undefined ? [] : queryable;
}

/** Returns the field of a type's valid time, or undefined for a type whose records state no time and for a name the catalog
 *  doesn't declare as a type, such as a domain a graph of the domain chain draws. */
export const validTimeFieldOf = (label: string): string | undefined => catalog(`the valid time of ${label}`).validTimeFields[label];

/** Returns the summary fields of a type: its key fields, whose relations declare the summary presentation, and its context field. */
export function getSummaryFields(label: string): Set<string> {
	const summary = catalog(`the summary of ${label}`).summary[label];
	return new Set(summary === undefined ? [] : summary);
}

/** Returns a type's fields in the order a view shows them. */
export const getPropertyOrder = (label: string): string[] => Catalog.propertyOrder(catalog(`the field order of ${label}`), label);

/** Returns the views the catalog declares. */
export const declaredViews = (): string[] => Catalog.declaredViews(catalog("the declared views"));

/** Returns the element that shows a view. */
export const componentOfView = (view: string): string => Catalog.componentOfView(catalog(`the component of ${view}`), view);

/** Returns the type whose records open in `component`. */
export const typeShownIn = (component: string): string => Catalog.typeShownIn(catalog(`the type shown in <${component}>`), component);

/** Returns the concern that presents `kind`. */
export const getUiPresenting = (kind: string): { type: string; ui: Record<string, unknown> } | undefined => Catalog.uiPresenting(catalog(`the presenter of ${kind}`), kind);

/** Returns the declaration of a component and its domain source when the catalog has one. */
export const getUiDeclarationOfComponent = (component: string): Catalog.TUiDeclaration | undefined =>
	Catalog.uiDeclarationOfComponent(catalog(`the declaration of <${component}>`), component);

/** Returns the tags of the elements the concerns mount in `slot`. */
export const getUiExtensionTags = (slot: string): string[] => Catalog.uiExtensionTags(catalog(`the extensions of ${slot}`), slot);

/** Returns the tags of the elements in the actions bar's input line, in every mode. The bar draws before the page reads
 *  actuality's steps, without an extension, and draws again once its read returns. */
export const getActionBarChatExtensionTags = (): string[] => (hasCatalog() ? getUiExtensionTags(Catalog.ACTION_BAR_SLOTS.chat) : []);

/** Returns the tags of the elements in the ask's own row, without an extension before the page reads actuality's steps. */
export const getActionBarAskExtensionTags = (): string[] => (hasCatalog() ? getUiExtensionTags(Catalog.ACTION_BAR_SLOTS.ask) : []);

/** Returns each edge's relation, by the edge's name. */
export const getEdgeRelMap = (): Record<string, string> => catalog("the edges' relations").edgeRels;

/** Returns the edges that thread a record of `label` under another of its type: those its index declares, else its reply edges.
 *  A type outside the catalog has an empty list of thread edges. */
export const threadEdgesOfType = (label: string): string[] => {
	const concern = getConcernCatalog().persisted[label];
	return concern === undefined ? [] : threadEdgesOf(concern);
};

/** Returns a type's description, or undefined for a view that isn't a registered type. */
export const getTypeDescription = (label: string): string | undefined => getConcernCatalog().persisted[label]?.description;

/** Returns the role edges, highest declared priority first. */
export const roleEdgeLabels = (): readonly string[] => catalog("the role edges").roleEdgeLabels;

/** Returns the scene the type `label` declares its records open in (`ui.scene`), or undefined where it declares none. */
export const declaredSceneOf = (label: string): string | undefined => {
	const scene = catalog(`the scene of ${label}`).ui[label]?.scene;
	return typeof scene === "string" ? scene : undefined;
};

/** Whether the type `label` declares when its records start, by which a chart of time places them. */
export const declaresStart = (label: string): boolean =>
	Object.values(catalog(`the start of ${label}`).fieldRels[label] ?? {}).some((rel) => isSubPropertyOf(rel, LinkRelations.START_TIME.rel));

// C-DECISION: an address is checked for the names it states of the graph itself: each type it draws, and each field a type's query restricts directly. The
// names a query states of other types, beneath one of its relations, are resolved by the read, which refuses an unknown one and suggests the nearest.
/** Returns the parameters of the graph that `route` states with a type or a field the catalog doesn't declare. */
export function undeclaredIn(route: TRouteState): TRouteParam[] {
	const { types = [], queries = {}, focus } = graphShownBy(route);
	const declaresType = (label: string): boolean => getRels(label) !== undefined;
	const declaresField =
		(label: string) =>
		(field: string): boolean =>
			getRels(label)?.[field] !== undefined || getEdgeRanges(label)?.[field] !== undefined || getPropertyDefinition(field) !== undefined;
	const refused: Array<[TRouteParam, boolean]> = [
		[GRAPH_PARAM.TYPES, !types.every(declaresType)],
		[GRAPH_PARAM.QUERIES, !Object.entries(queries).every(([label, expression]) => declaresType(label) && (restrictedFields(expression)?.every(declaresField(label)) ?? false))],
		[GRAPH_PARAM.FOCUS, focus !== undefined && !declaresType(focus.label)],
	];
	return refused.flatMap(([name, isRefused]) => (isRefused ? [name] : []));
}

/** Returns the graph that marks `record` with what it links to, or undefined where the page holds no catalog that declares its type. */
export const graphOfRecord = (record: TRecordName): TGraphShown | undefined => (hasCatalog() && getRels(record.label) !== undefined ? { focus: record } : undefined);

/** Returns the graph of the records of `labels` that `queries` select: in the scene the one type declares, else those types alone, along time where each
 *  declares when its records start. Undefined where the page holds no catalog that declares one of them. */
export function graphOfTypes(labels: readonly string[], queries?: Readonly<Record<string, string>>): TGraphShown | undefined {
	const types = hasCatalog() ? [...new Set(labels)].filter((label) => getRels(label) !== undefined) : [];
	const [only, another] = types;
	if (only === undefined) return undefined;
	const scene = another === undefined ? declaredSceneOf(only) : undefined;
	const selected = queries === undefined ? {} : { queries };
	return scene === undefined ? { types, ...selected, ...(types.every(declaresStart) ? { layout: VIEW.gantt } : {}) } : { scene, ...selected };
}

/** Returns the edges that name the record a record is part of, which a view groups records by as it groups them by an actor. */
export const containerEdgeLabels = (): readonly string[] => catalog("the container edges").containerEdgeLabels;

/** Returns the category fields of every declared type, each once. */
export const categoryFieldLabels = (): readonly string[] => catalog("the category fields").categoryFieldLabels;

/** Returns the category fields of a type (`categoryFields`): what a filter selects its records by and a view groups them by. */
export const categoryFieldsOf = (label: string): string[] => Catalog.categoryFields(catalog(`the category fields of ${label}`), label);

/** Returns the role edges as a set. */
export const roleEdgeLabelSet = (): ReadonlySet<string> => catalog("the role edges").roleEdgeLabelSet;

/** Returns the edges a sequence reads as an entity's source lifeline. */
export const fromActorEdgeLabels = (): ReadonlySet<string> => catalog("the source actor edges").fromActorEdgeLabels;

/** Returns the edges a sequence reads as a message's target lifeline. */
export const toActorEdgeLabels = (): ReadonlySet<string> => catalog("the target actor edges").toActorEdgeLabels;

/** Returns the noun a party displays under, given the edge by which others attribute to it, where the catalog declares one. */
export const roleNounFor = (edgeLabel: unknown): string | undefined => (typeof edgeLabel === "string" ? catalog("the role nouns").roleNouns.get(edgeLabel) : undefined);

/** Returns the target types of the actor edges of `sourceTypes`. */
export const actorTypesFor = (sourceTypes: Iterable<string>): string[] => Catalog.actorTypesFor(catalog("the actor types"), sourceTypes);

/** Returns the display phrase a concern declares for an edge, where it declares one. */
export const getDeclaredEdgeLabel = (edgeName: string): string | undefined => catalog("the edges' phrases").declaredEdgeLabels.get(edgeName);

/** Holds the options a type's sub-searches offer, by field: a property's text, or an edge's records by id and display label. */
export const setSelectValues = (label: string, values: Record<string, Catalog.TSelectOption[]>): void => selectValues.set({ ...selectValues.get(), [label]: values });

/** Whether the page holds the dropdown values of a type. */
export const hasSelectValues = (label: string): boolean => selectValues.get()[label] !== undefined;

/** The refusal of a read of a type's dropdown values before the page holds them, which names the type. */
export const unfetchedValuesRefusal = (label: string): string => `the page reads the dropdown values of ${label} before it holds them: read them with selectValuesFor first`;

/** Returns the options the page holds for a type's sub-search fields. Throws where it doesn't hold them. */
export function getSelectValues(label: string): Record<string, Catalog.TSelectOption[]> {
	const values = selectValues.get()[label];
	if (values === undefined) throw new Error(unfetchedValuesRefusal(label));
	return values;
}

/** Returns the fields of `label` whose sub-searches reach another type's records, each by the type it reaches and the field
 *  that names such a record. */
export const subSearchRanges = (label: string): Record<string, Catalog.TSubSearchRange> => Catalog.edgeSubSearchRanges(catalog(`the records ${label}'s edges reach`), label);

/** The fields whose sub-searches the page holds values of, for the type `label`. */
export const subSearchFields = (label: string): string[] => (hasSelectValues(label) ? Object.keys(getSelectValues(label)) : []);

/** Whether a type's dropdown values hold an option, where an empty list was read before the data existed. */
export const hasUsableSelectValues = (label: string): boolean => hasSelectValues(label) && Object.values(getSelectValues(label)).some((v) => v.length > 0);

/** The page's reference context: a text's references read the catalog the page holds. */
export const refContext: TRefContext = {
	isType: isKnownType,
	propertyDefinition: getPropertyDefinition,
	locatedAt: (location) =>
		locatedAtOf(Object.keys(catalog("the types that name a record by its path").locatingFields).map((persistedAs) => ({ scheme: "", persistedAs })))(location),
};

/** The media type a type declares for a content field, where the field is one. */
export const fieldMediaOf = (persistedAs: string, field: string): string | undefined => catalog("the media type of a content field").fieldMedia[persistedAs]?.[field];

/** Returns the content field that holds a reading of the record `id` of `label`, where the type keeps the texts an edit replaces, so several people may edit it,
 *  or undefined where it doesn't. */
export function editedFieldOf(label: string, id: string, { body, media }: Pick<TReading, "body" | "media">): string | undefined {
	const { keepsRevisions, properties } = concernOfType(label);
	if (!keepsRevisions) return undefined;
	const fields = Object.entries(properties).flatMap(([field, { mediaType, kind }]) =>
		mediaType === undefined ? [] : [{ field, mediaType, ...(kind === undefined ? {} : { kind }) }],
	);
	const forms = [...formsByKind(label, fields)].find(([kind, declared]) => bodyIdOf(id, kind, declared) === body)?.[1];
	return forms?.find(({ mediaType }) => mediaType === media)?.field;
}

/** Returns the call that the record `id` of `label` offers under `rel`, as its type declares it, bound to the record by its type and its id, or undefined where
 *  the type doesn't declare one. */
export function offeredCallOf(label: string, id: string, rel: string): TCallLink | undefined {
	const { links, idField } = concernOfType(label);
	const call = links[rel];
	return call === undefined ? undefined : CallLinksSchema.parse(offeredLinksOf({ [rel]: call }, label, id, { [idField]: id }))[rel];
}

/** A record's own bytes as the page reads them: the call its type declares, bound to the record, with what the call is for. */
export type TFileCall = { method: string; params: Record<string, unknown>; summary: string };

/** The call that reads the bytes a record of `label` carries: the `content` call its type declares (`topology.links`), bound to `id`, or
 *  undefined where the type declares none. A record whose type declares one holds bytes a view shows through the page's one file
 *  reference (`fileRef`), which reads them by the file's own access rules; a File's record is the case actuality declares. */
export const fileCallOf = (label: string, id: string): TFileCall | undefined => {
	const call = getConcernCatalog().persisted[label]?.links[LinkRelations.CONTENT.rel];
	return call === undefined || !("param" in call) ? undefined : { method: call.method, params: { [call.param]: id }, summary: call.summary };
};

/** The media type a type declares for its name, where its name field declares one, as a content field declares the media of its text. */
export const nameMediaOf = (persistedAs: string): string | undefined =>
	hasCatalog() ? fieldMediaOf(persistedAs, catalog("the media of a type's name").nameFields[persistedAs] ?? "") : undefined;

/** The field whose value, a path or a web address, names a record of `persistedAs`, where its type names its records so. */
export const locatingFieldOf = (persistedAs: string): string | undefined => catalog("the field that names a record by its path").locatingFields[persistedAs];

/** Returns the component a product renders in, and the slot its type's UI names. */
export const resolveUi = (product: Record<string, unknown>): Catalog.TResolvedUi => Catalog.resolveUi(catalog("the component of a product"), product);

/** Returns the field names on `label` that map to `schema:startTime` and `schema:endTime`, falling back to `startedAtTime` and `endedAtTime`. */
export function ganttTimeFieldsFor(label: string): { startField: string; endField?: string } {
	const rels = catalog(`the gantt fields of ${label}`).fieldRels[label];
	if (rels === undefined) return { startField: LinkRelations.STARTED_AT_TIME.rel, endField: LinkRelations.ENDED_AT_TIME.rel };
	const entries = Object.entries(rels);
	const startField = entries.find(([, rel]) => isSubPropertyOf(rel, LinkRelations.START_TIME.rel))?.[0];
	const endField = entries.find(([, rel]) => isSubPropertyOf(rel, LinkRelations.END_TIME.rel))?.[0];
	return { startField: startField === undefined ? LinkRelations.STARTED_AT_TIME.rel : startField, ...(endField === undefined ? {} : { endField }) };
}

/** The refusal of a type the catalog doesn't declare. */
export const typeNotDeclaredRefusal = (label: string): string => `the catalog doesn't declare the type ${label}`;

/** Returns the declaration of the type `label`. Throws where the catalog doesn't declare it. */
export function concernOfType(label: string): THypermediaConcern {
	const concern = getConcernCatalog().persisted[label];
	if (concern === undefined) throw new Error(typeNotDeclaredRefusal(label));
	return concern;
}

/** Returns the properties and edges a record pane of `label` shows first, in order (`primaryFieldsOf`). */
export const primaryFieldsOfType = (label: string): readonly string[] => primaryFieldsOf(concernOfType(label));

/** An edge of a type that points at records of another: the type it starts from, the edge, and the phrase the edge reads as. */
export type TIncomingRelation = { from: string; edge: string; phrase: string };

/** Returns the relations that reach records of `label`: each edge of a type outside the hidden groups whose range names `label`, in the
 *  catalog's declared order, with the phrase its declaration gives it, else its name. */
export function incomingRelationsOf(label: string): TIncomingRelation[] {
	return Object.values(getConcernCatalog().persisted).flatMap((concern) =>
		typeGroupOf(concern) !== undefined
			? []
			: Object.entries(getEdgeRanges(concern.label) ?? {}).flatMap(([edge, range]) =>
					range.includes(label) ? [{ from: concern.label, edge, phrase: getDeclaredEdgeLabel(edge) ?? edge }] : [],
				),
	);
}
