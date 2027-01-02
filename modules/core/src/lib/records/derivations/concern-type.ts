/**
 * A persisted type's declaration, a record with its type, and the catalog of the types an instance declares, each as an object that reads
 * its own fields, so a view that holds a type asks it rather than finding the type again for each question. A type's JSON-LD context and its
 * SHACL shape stay functions of the server's modules, which take the declaration, since a page loads neither.
 */
import { CallLinksSchema, type TCallLink } from "../../domains/call-links.js";
import { jsonFieldsOf } from "../../domains/context-terms.js";
import { primaryFieldsOf, threadEdgesOf } from "../../domains/concern-tallies.js";
import { locatingField, MAKER } from "../../domains/domain-topology.js";
import {
	MAX_DISPLAY_LABEL_LEN,
	TITLE_RELS,
	composeDisplayLabel,
	composeTitle,
	ownedEdgesOf,
	parseTimestampValue,
	titledByOf,
	type TConcernCatalog,
	type THypermediaConcern,
	type TTitleSource,
	type TTitledBy,
} from "../../domains/hypermedia.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import {
	getRelRange,
	leadsOnward,
	LinkRelations,
	REL_PRESENTATION,
	RESOURCE_LABEL,
	fromActorRels,
	getPropertyDefinitions,
	getRelPresentation,
	isSubPropertyOf,
	roleRels,
	toActorRels,
} from "../../domains/resources.js";
import { landingTypeOf, typeGroupOf, typeGroupsOf, type TTypeGroup, type TTypeGroupKey } from "../../domains/type-groups.js";
import { ellipsize } from "../../domains/util.js";
import { curieOf, type TRecordName } from "../domains/unit.js";
import { bodyIdOf, formsByKind, type TReading } from "./bodies.js";
import { offeredLinksOf } from "./read-records.js";
import type { TNodeDeclaration } from "./record-document.js";
import { recordOfIri } from "./record-iri.js";

/** The relations in the order a view shows a type's fields, from `LinkRelations`' declaration order. */
const REL_PRIORITY = Object.values(LinkRelations).map(({ rel }) => rel);

/** Where an edge's sub-search reads its options from: the one type it reaches, and the fields that hold such a record's id and, where its type
 *  declares one, its display name. */
export type TSubSearchRange = { range: string; idField: string; nameField?: string };

/** The refusal of a lookup of a type by an empty name. */
export const EMPTY_TYPE_REFUSAL = "a type is looked up by an empty name: state undefined where there is no type";

/** The refusal of a type the catalog doesn't declare. */
export const typeNotDeclaredRefusal = (label: string): string => `the catalog doesn't declare the type ${label}: name a type it declares`;

/** The refusal of a record that states neither a record IRI nor the id field its type declares, so a view can't address it. */
export const NO_RECORD_ID_REFUSAL = "a record doesn't carry a record IRI or the id field its type declares, so a view can't address it";

/** A persisted type, as its declaration states it. */
export class ConcernType {
	/** The type's properties, by the relation each declares. */
	readonly properties: Readonly<Record<string, string>>;
	/** The type's fields, its properties and its edges, by the relation each declares. */
	readonly fields: Readonly<Record<string, string>>;
	/** The property or edge that titles the type's records, where it declares one. */
	readonly titledBy: TTitledBy | undefined;
	/** The edges the type owns the targets of. */
	readonly ownedEdges: ReadonlySet<string>;
	/** The field that names a record by its path or its web address, which a document's link names, where the type has one. */
	readonly locatingField: string | undefined;

	constructor(readonly declared: THypermediaConcern) {
		this.properties = Object.fromEntries(Object.entries(declared.properties).map(([field, { rel }]) => [field, rel]));
		this.fields = { ...this.properties, ...Object.fromEntries(Object.entries(declared.edges).map(([edge, { rel }]) => [edge, rel])) };
		this.titledBy = titledByOf(declared);
		this.ownedEdges = ownedEdgesOf(declared.edges);
		this.locatingField = locatingField(declared.identity, (field) => this.properties[field]);
	}

	get label(): string {
		return this.declared.label;
	}
	get idField(): string {
		return this.declared.idField;
	}
	/** The field of a record's valid time, undefined for a type whose records state no time. */
	get validTimeField(): string | undefined {
		return this.declared.validTimeField;
	}
	/** What a node of a document reads of the type (`documentNode`). */
	get asNode(): TNodeDeclaration {
		const { idField: id, idNamesNode, classes, edges, jsonSchema, properties } = this.declared;
		return {
			id,
			...(idNamesNode === undefined ? {} : { idNamesNode }),
			...(classes === undefined ? {} : { classes }),
			json: jsonFieldsOf(properties, jsonSchema),
			fields: new Set(Object.keys(jsonSchema.properties ?? {})),
			edges: Object.fromEntries(Object.entries(edges).map(([edge, { targets, open }]) => [edge, { ranges: open ? [] : targets }])),
		};
	}
	/** The fields a query of the type filters by. */
	get queryable(): readonly string[] {
		return this.declared.queryable;
	}
	/** The group of types a view hides until a reader shows it, undefined for a type of a feature's data. */
	get group(): TTypeGroupKey | undefined {
		return typeGroupOf(this.declared);
	}
	/** The edges that thread a record under another of its type: those its index declares, else its reply edges. */
	get threadEdges(): readonly string[] {
		return threadEdgesOf(this.declared);
	}
	/** The properties and edges a record pane shows first, in order. */
	get primaryFields(): readonly string[] {
		return primaryFieldsOf(this.declared);
	}
	/** The field a surface shows a record's name by, where the type has one. */
	get nameField(): string | undefined {
		return this.fieldOf(LinkRelations.NAME.rel);
	}
	/** The media type the type declares for its name, as a content field declares the media of its text. */
	get nameMedia(): string | undefined {
		return this.nameField === undefined ? undefined : this.mediaOf(this.nameField);
	}
	/** The scene the type declares its records open in (`ui.scene`). */
	get scene(): string | undefined {
		const scene = this.declared.ui?.scene;
		return typeof scene === "string" ? scene : undefined;
	}
	/** The fields that summarize a record: its key fields, whose relations declare the summary presentation, and its context field. */
	get summaryFields(): readonly string[] {
		return Object.entries(this.properties).flatMap(([field, rel]) => (getRelPresentation(rel) === REL_PRESENTATION.summary || rel === LinkRelations.CONTEXT.rel ? [field] : []));
	}
	/** The properties in the order of their relations' priority, then by name. */
	get orderedProperties(): readonly string[] {
		const names = Object.keys(this.properties);
		const byPriority = REL_PRIORITY.flatMap((rel) => names.filter((name) => this.properties[name] === rel));
		return [...byPriority, ...names.filter((name) => !byPriority.includes(name)).sort()];
	}
	/** The fields that title a record: the one the type declares, then its properties that carry a title relation. */
	get titleFields(): readonly string[] {
		const byRel = Object.keys(this.properties).filter((field) => TITLE_RELS.includes(this.properties[field] ?? ""));
		return this.titledBy === undefined ? byRel : [this.titledBy.key, ...byRel];
	}

	/** Returns the types the edge `edge` may point at, undefined for a name the type declares no edge by. An edge the store adds to every
	 *  record, such as its provenance, isn't the type's own. */
	targetsOf(edge: string): readonly string[] | undefined {
		return this.declared.edges[edge]?.targets;
	}
	/** Returns the type of the record the edge `edge` names, where it reaches one type other than the generic resource. */
	reachedBy(edge: string): string | undefined {
		const targets = this.targetsOf(edge);
		const [only] = targets?.length === 1 ? targets : [];
		return only === RESOURCE_LABEL ? undefined : only;
	}
	/** Returns the types at the other end of each edge whose relation is one of `rels` or beneath one. */
	typesAlong(rels: readonly string[]): string[] {
		return Object.values(this.declared.edges).flatMap(({ rel, targets }) => (rels.some((upper) => isSubPropertyOf(rel, upper)) ? targets : []));
	}
	/** Returns the property whose relation is `rel`. */
	fieldOf(rel: string): string | undefined {
		return Object.keys(this.properties).find((field) => this.properties[field] === rel);
	}
	/** Returns the edge whose relation is `rel`. */
	edgeOf(rel: string): string | undefined {
		return Object.entries(this.declared.edges).find(([, edge]) => edge.rel === rel)?.[0];
	}
	/** Returns the first field whose relation is `rel` or beneath it. */
	fieldBeneath(rel: string): string | undefined {
		return Object.keys(this.fields).find((field) => isSubPropertyOf(this.fields[field] ?? "", rel));
	}
	/** Whether the party that the property or edge `field` names is one that a source states, which neither the record's writer nor a signature vouches for. */
	partyFromSource(field: string): boolean {
		return (this.declared.properties[field] ?? this.declared.edges[field])?.maker === MAKER.source;
	}
	/** Returns the media type the type declares for the content field `field`. */
	mediaOf(field: string): string | undefined {
		return this.declared.properties[field]?.mediaType;
	}
	/** Returns the call the record `id` offers under `rel`, bound to the record by its type and its id, undefined where the type declares none. */
	callOf(id: string, rel: string): TCallLink | undefined {
		const call = this.declared.links[rel];
		return call === undefined ? undefined : CallLinksSchema.parse(offeredLinksOf({ [rel]: call }, this.label, id, { [this.idField]: id }))[rel];
	}
	/** Whether saving an edit of a record of the type that was sent makes a new record that replies where it did, and leaves the record as it was sent. */
	get forksWhenSent(): boolean {
		return this.declared.forksWhenSent;
	}
	/** Returns the content field that holds `reading` of the record `id`, where the type keeps the texts an edit replaces, so several people may
	 *  edit it. */
	editedField(id: string, reading: Pick<TReading, "body" | "media">): string | undefined {
		if (!this.declared.keepsRevisions) return undefined;
		const contents = Object.entries(this.declared.properties).flatMap(([field, { mediaType, kind }]) =>
			mediaType === undefined ? [] : [{ field, mediaType, ...(kind === undefined ? {} : { kind }) }],
		);
		const forms = [...formsByKind(this.label, contents)].find(([kind]) => bodyIdOf({ label: this.label, id }, kind) === reading.body)?.[1];
		return forms?.find(({ mediaType }) => mediaType === reading.media)?.field;
	}
}

/** Returns a record's persisted type, its JSON-LD `@type`, undefined for a row that doesn't carry one, as an ad-hoc result's rows don't. */
export const persistedTypeOf = (record: Readonly<Record<string, unknown>>): string | undefined =>
	typeof record["@type"] === "string" && record["@type"] !== "" ? record["@type"] : undefined;

/** A record with its type, as a view shows it. A row that states no type, or one the catalog doesn't declare, has none. The type is read where an
 *  answer needs it, so a record that states its own IRI is identified before the page holds a catalog, and its title isn't. */
export class RecordEntity {
	readonly #typeOf: () => ConcernType | undefined;

	constructor(
		typeOf: () => ConcernType | undefined,
		readonly data: Readonly<Record<string, unknown>>,
	) {
		this.#typeOf = typeOf;
	}

	get type(): ConcernType | undefined {
		return this.#typeOf();
	}

	/** The id the record states: its record IRI's, else the value of its type's id field, undefined for a record without either. */
	get statedId(): string | undefined {
		const named = recordOfIri(this.data["@id"]);
		if (named !== undefined) return named.id;
		const { type } = this;
		const id = type === undefined ? undefined : this.data[type.idField];
		return typeof id === "string" || typeof id === "number" ? String(id) : undefined;
	}
	/** The record's id. Throws for a record that states none. */
	get id(): string {
		const id = this.statedId;
		if (id === undefined) throw new Error(NO_RECORD_ID_REFUSAL);
		return id;
	}
	/** The record's name, its type and its id, undefined for a row that isn't a record. */
	get name(): TRecordName | undefined {
		const [label, id] = [persistedTypeOf(this.data) ?? this.type?.label, this.statedId];
		return label === undefined || id === undefined ? undefined : { label, id };
	}
	/** The compact address that keys the record in a list, undefined for a row that isn't a record. */
	get key(): string | undefined {
		return this.name === undefined ? undefined : curieOf(this.name);
	}
	/** When the record was made: the field its type declares the creation relation, else the published relation, null without either. */
	get madeAt(): number | null {
		const field = this.type?.fieldOf(LinkRelations.GENERATED_AT_TIME.rel) ?? this.type?.fieldOf(LinkRelations.PUBLISHED.rel);
		return field === undefined ? null : parseTimestampValue(this.data[field]);
	}

	/** Returns the record's title as the words a label shows. A type titled by an edge is titled by the record that edge points at, where
	 *  `linkedTitle` returns that record's title for the edge. */
	titled(linkedTitle?: (edge: string) => string | undefined): string {
		return composeDisplayLabel(this.titleSource(linkedTitle));
	}
	/** Returns the record's title as a surface that shows its type's name takes it: as its source writes it where the type declares its name
	 *  markdown, within a label's length, else its words. */
	named(linkedTitle?: (edge: string) => string | undefined): string {
		return this.type?.nameMedia === MEDIA_TYPE.markdown ? ellipsize(composeTitle(this.titleSource(linkedTitle)), MAX_DISPLAY_LABEL_LEN) : this.titled(linkedTitle);
	}
	private titleSource(linkedTitle?: (edge: string) => string | undefined): TTitleSource {
		const titledBy = this.type?.titledBy;
		const linkedLabel = titledBy?.through ? linkedTitle?.(titledBy.key) : undefined;
		return {
			rels: this.type?.properties,
			getProperty: (field) => this.data[field],
			...(titledBy === undefined ? {} : { displayLabel: { ...titledBy, ...(linkedLabel === undefined ? {} : { linkedLabel }) } }),
			id: this.id,
		};
	}
}

/** Returns the actor edges classified under `upper`, each with its ordering weight: core's relations `coreRels`, with the role priority each
 *  declares, and each edge of `types` whose relation is beneath `upper`, with its own. */
function actorEdgeWeights(types: Iterable<ConcernType>, upper: string, coreRels: ReadonlySet<string>): ReadonlyMap<string, number> {
	const corePriority = new Map(getPropertyDefinitions().map(({ id, rolePriority }) => [id, rolePriority]));
	const weights = new Map([...coreRels].map((rel) => [rel, corePriority.get(rel) ?? 0]));
	for (const { declared } of types)
		for (const [edge, { rel, rolePriority = 0 }] of Object.entries(declared.edges))
			if (isSubPropertyOf(rel, upper)) weights.set(edge, Math.max(weights.get(edge) ?? rolePriority, rolePriority));
	return weights;
}

/** The types an instance declares, and what they state together. */
export class ConcernCatalogModel {
	readonly #types: ReadonlyMap<string, ConcernType>;
	/** Each edge's relation, by the edge's name, from the last type that declares it. */
	readonly edgeRels: Readonly<Record<string, string>>;
	/** The edges that name a record's party, the highest declared priority first. */
	readonly roleEdges: ReadonlySet<string>;
	/** The edges a sequence reads as a record's source lifeline, and as its target lifeline. */
	readonly fromActorEdges: ReadonlySet<string>;
	readonly toActorEdges: ReadonlySet<string>;
	/** The edges that name the record a record is part of, by which a view groups records as it groups them by an actor. */
	readonly containerEdges: readonly string[];
	/** The category fields of every type, each once. */
	readonly categoryFields: readonly string[];

	constructor(readonly concerns: TConcernCatalog) {
		this.#types = new Map(Object.entries(concerns.persisted).map(([label, declared]) => [label, new ConcernType(declared)]));
		this.edgeRels = Object.fromEntries(this.types.flatMap(({ declared }) => Object.entries(declared.edges).map(([edge, { rel }]) => [edge, rel])));
		const weights = [...actorEdgeWeights(this.types, LinkRelations.IN_ROLE_OF.rel, roleRels())];
		this.roleEdges = new Set(weights.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([edge]) => edge));
		this.fromActorEdges = new Set(actorEdgeWeights(this.types, LinkRelations.FROM_ACTOR.rel, fromActorRels()).keys());
		this.toActorEdges = new Set(actorEdgeWeights(this.types, LinkRelations.TO_ACTOR.rel, toActorRels()).keys());
		this.containerEdges = Object.keys(this.edgeRels)
			.filter((edge) => isSubPropertyOf(this.edgeRels[edge] ?? "", LinkRelations.PART_OF.rel))
			.sort();
		this.categoryFields = [...new Set(this.types.flatMap(({ label }) => this.categoryFieldsOf(label)))].sort();
	}

	/** Whether the target of `edge` comes before the record that links it. An edge of a name that neither a type nor the vocabulary declares, as a projected graph draws, leads as it is drawn. */
	readonly targetFirst = (edge: string): boolean => {
		const rel = this.edgeRels[edge] ?? (getRelRange(edge) === undefined ? undefined : edge);
		return rel !== undefined && !leadsOnward(rel);
	};

	/** Every type, in the catalog's declared order. */
	get types(): readonly ConcernType[] {
		return [...this.#types.values()];
	}
	get labels(): readonly string[] {
		return [...this.#types.keys()];
	}
	/** Each group of types a view hides until a reader shows it, with its label and its types. */
	get groups(): TTypeGroup[] {
		return typeGroupsOf(this.concerns.persisted);
	}
	/** The type the index opens on where the address names none, undefined where every type is in a hidden group. */
	get landingType(): string | undefined {
		return landingTypeOf(this.concerns.persisted);
	}

	/** Returns the type `label`, undefined for a name the catalog doesn't declare and where no type is stated. Throws for an empty name, which a
	 *  caller that has no type states in place of undefined. */
	type(label: string | undefined): ConcernType | undefined {
		if (label === "") throw new Error(EMPTY_TYPE_REFUSAL);
		return label === undefined ? undefined : this.#types.get(label);
	}
	/** Returns the type `label`. Throws for a type the catalog doesn't declare. */
	requireType(label: string): ConcernType {
		const type = this.#types.get(label);
		if (type === undefined) throw new Error(typeNotDeclaredRefusal(label));
		return type;
	}
	/** Returns the record `data` states, with its type: the one the record states, or `label` where its reader names one. */
	record(data: Readonly<Record<string, unknown>>, label: string | undefined = persistedTypeOf(data)): RecordEntity {
		return new RecordEntity(() => this.type(label), data);
	}
	/** Returns the types whose class is `iri`, or is declared beneath it. */
	typesOfClass(iri: string): string[] {
		return this.types.flatMap(({ label, declared }) => (declared.asType === iri || declared.subClassOf.includes(iri) ? [label] : []));
	}
	/** Returns the types the edge `edge` may point at: from the type `source`, which declares none by a name it gives a property, else from the
	 *  last type that declares an edge of that name. */
	targetsOf(edge: string, source?: string): readonly string[] | undefined {
		const from = this.type(source);
		if (from?.properties[edge] !== undefined) return undefined;
		return from?.targetsOf(edge) ?? this.types.findLast(({ declared }) => declared.edges[edge] !== undefined)?.targetsOf(edge);
	}
	/** Returns the noun a party displays under, given the edge by which others attribute to it, where a type declares one. */
	roleNoun(edge: unknown): string | undefined {
		return typeof edge === "string" ? this.types.find(({ declared }) => declared.edges[edge]?.roleNoun !== undefined)?.declared.edges[edge]?.roleNoun : undefined;
	}
	/** Returns the phrase a type declares for the edge `edge`, where one does. */
	edgePhrase(edge: string): string | undefined {
		return this.types.find(({ declared }) => declared.edges[edge]?.label !== undefined)?.declared.edges[edge]?.label;
	}
	/** Returns the types the actor edges of `sources` point at: whom an exchange between them is with, from the declared ranges, since a type a
	 *  reading leaves out isn't read and its edges aren't there to read. */
	actorTypes(sources: Iterable<string>): string[] {
		const isActorEdge = (edge: string): boolean => this.fromActorEdges.has(edge) || this.toActorEdges.has(edge);
		return [
			...new Set([...sources].flatMap((source) => Object.entries(this.type(source)?.declared.edges ?? {}).flatMap(([edge, { targets }]) => (isActorEdge(edge) ? targets : [])))),
		];
	}
	/** Returns the fields of the type `label` it declares as an edge to exactly one declared type, each by the type it reaches and the fields that
	 *  identify and name such a record. An edge with more than one possible range, or a range the catalog doesn't declare, offers no
	 *  sub-search: its options would name records of a type the reader can't see, or of more than one. */
	subSearchRanges(label: string): Record<string, TSubSearchRange> {
		const type = this.type(label);
		return Object.fromEntries(
			Object.keys(type?.declared.edges ?? {}).flatMap((edge) => {
				const reached = this.type(type?.reachedBy(edge));
				return reached === undefined ? [] : [[edge, { range: reached.label, idField: reached.idField, nameField: reached.nameField }] as const];
			}),
		);
	}
	/** Returns the category fields of the type `label`, whose values categorise its records: those it declares as a facet (`as:context`), those
	 *  its schema states as an enum, and those it declares as an edge to one type. A filter offers each as a dropdown and a view groups the
	 *  records by each, so the two read one list. */
	categoryFieldsOf(label: string): string[] {
		const type = this.type(label);
		if (type === undefined) return [];
		const facets = Object.keys(type.properties).filter((field) => type.properties[field] === LinkRelations.CONTEXT.rel);
		return [...new Set([...facets, ...Object.keys(type.declared.enums), ...Object.keys(this.subSearchRanges(label))])].sort();
	}
}
