/**
 * The concern catalog a page holds (SH27): core's catalog of the types (`concern-type.ts`), with what the ontology declares of each relation,
 * and the components the concerns and the domains declare. A new read of actuality's steps is a new source, so the page derives it again.
 */
import { giveTypeColors } from "../graph/derivations/type-colors.js";
import { edgeRel as coreEdgeRel, getPropertyDefinitions } from "@haibun/core/lib/domains/resources.js";
import type { TConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import type { TDomainDiscoveryInfo } from "@haibun/core/lib/step-discovery.js";
import type { TRelRange } from "@haibun/core/lib/domains/link-relations.js";
import type { TSourceLink } from "@haibun/core/lib/domains/source-link.js";
import { iriIn, namespacesOfType } from "@haibun/core/lib/domains/context-terms.js";
import { DomainKeySchema, type TDomainKey } from "@haibun/core/lib/domains/domains.js";
import { ConcernCatalogModel, type TSubSearchRange } from "@haibun/core/lib/records/derivations/concern-type.js";
import { ACTION_BAR_ASK_SLOT, ACTION_BAR_CHAT_SLOT, SHU_TAG } from "../../domains/elements.js";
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

/** The slots of the actions bar: its input line in every mode, and the ask's own row. */
export const ACTION_BAR_SLOTS = { chat: ACTION_BAR_CHAT_SLOT, ask: ACTION_BAR_ASK_SLOT } as const;

/** The component a product renders in, and the slot its type's UI names, where it names one. */
export type TResolvedUi = { component: string; slot: string | undefined };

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

/** The UI declarations of `concerns` and `domains`, by the type or the domain that states each. A concern that declares both
 *  `topology.persistedAs` and a selector arrives in the catalog by its label and among the domains by its selector, so the domains add a
 *  component the catalog doesn't name. A component's declaration is the one that names its script, ahead of a domain whose products render in
 *  the component without naming it. */
function uiDeclarations({ concerns, domains }: TCatalogSource): Record<string, Record<string, unknown>> {
	const declared = Object.fromEntries(Object.entries(concerns.persisted).flatMap(([label, { ui }]) => (ui === undefined ? [] : [[label, ui]])));
	const components = new Set(Object.values(declared).flatMap(({ component }) => (typeof component === "string" ? [component] : [])));
	const scripted = (named: boolean) => Object.entries(domains).filter(([, info]) => (typeof info.ui?.js === "string") === named);
	for (const [domainKey, { ui }] of [...scripted(true), ...scripted(false)]) {
		if (ui === undefined || declared[domainKey] !== undefined) continue;
		const component = typeof ui.component === "string" ? ui.component : undefined;
		if (component !== undefined && components.has(component)) continue;
		declared[domainKey] = ui;
		if (component !== undefined) components.add(component);
	}
	return declared;
}

/** The catalog a page holds. */
export class PageCatalog extends ConcernCatalogModel {
	/** What the ontology declares of each relation, by the relation. */
	readonly definitions: Readonly<Record<string, TPropertyDefinition>> = propertyDefinitions();
	readonly #ui: Readonly<Record<string, Record<string, unknown>>>;
	readonly #domains: TCatalogSource["domains"];

	constructor(source: TCatalogSource) {
		super(source.concerns);
		this.#ui = uiDeclarations(source);
		this.#domains = source.domains;
	}

	/** Returns the range of the relation a field of `label` declares, a property or an edge, undefined where the type doesn't declare the field
	 *  or its relation doesn't have a definition (HM17). */
	rangeOf(label: string | undefined, field: string): TPropertyDefinition["range"] | undefined {
		return this.#definitionOf(label, field)?.range;
	}
	/** Returns the IRI of the relation a field of `label` declares. */
	fieldIri(label: string, field: string): string | undefined {
		return this.#definitionOf(label, field)?.iri;
	}
	/** Returns the IRI of the relation a field named `predicate` states in any type. */
	predicateIri(predicate: string): string | undefined {
		return this.definitions[this.types.find(({ fields }) => fields[predicate] !== undefined)?.fields[predicate] ?? ""]?.iri;
	}
	#definitionOf(label: string | undefined, field: string): TPropertyDefinition | undefined {
		return this.definitions[this.type(label)?.fields[field] ?? ""];
	}
	/** Returns the link relation of a stored predicate in a graph: the relation the graph's type declares for the field, the catalog's edge
	 *  relation, the core edge relation, and the predicate itself, which is its own relation where none declares it. */
	relationOf(predicate: string, graph: string | undefined): string {
		return this.type(graph)?.fields[predicate] ?? this.edgeRels[predicate] ?? coreEdgeRel(predicate) ?? predicate;
	}
	/** Whether a type is one of haibun's own: its class IRI is in haibun's vocabulary, where a standard's or a consumer's isn't. */
	isSystemType(label: string): boolean {
		const iri = this.type(label)?.declared.asType;
		return iri !== undefined && propertyVocabulary(iri).source === "haibun";
	}

	/** The views the catalog declares: each domain whose UI names an element a column can hold. */
	get views(): string[] {
		return Object.keys(this.#ui).filter((view) => typeof this.#ui[view]?.component === "string");
	}
	/** Returns the element a view is shown in: what its domain declares, else the view's own name, which is an element's. */
	componentOfView(view: string): string {
		const component = this.#ui[view]?.component;
		return typeof component === "string" ? component : view;
	}
	/** Returns the component a record of `label` opens as, undefined for the generic view. A declaration with a slot mounts a panel about the type
	 *  into the slot, and doesn't name a record's view. */
	recordComponent(label: string): string | undefined {
		const { component, slot } = this.#ui[label] ?? {};
		return typeof component === "string" && typeof slot !== "string" ? component : undefined;
	}
	/** Returns the component a product renders in: the `_component` its type's domain stamped, else the component its type declares, else the
	 *  thread column for a collection (a product that carries `items`) and the entity column for a single record. */
	resolveUi(product: Record<string, unknown>): TResolvedUi {
		const type = typeof product._type === "string" ? product._type : undefined;
		const declared = typeof product._component === "string" ? product._component : type === undefined ? undefined : this.recordComponent(type);
		const isCollection = Array.isArray(product.items) && product.items.length > 0;
		const slot = type === undefined ? undefined : this.#ui[type]?.slot;
		return { component: declared ?? (isCollection ? SHU_TAG.THREAD_COLUMN : SHU_TAG.ENTITY_COLUMN), slot: typeof slot === "string" ? slot : undefined };
	}
	/** Returns the type whose records open in `component`. Throws where the catalog doesn't declare one type that way. */
	typeShownIn(component: string): string {
		const [only, ...others] = this.labels.filter((label) => this.recordComponent(label) === component);
		if (only === undefined || others.length > 0)
			throw new Error(
				`the catalog declares ${[only ?? [], ...others].flat().length} types whose records open in <${component}>, where a view reads one: ${[only ?? [], ...others].flat().join(", ")}`,
			);
		return only;
	}
	/** Returns the declaration that names `component`, with its domain and source, undefined where none does. Throws where several do. */
	uiOfComponent(component: string): TUiDeclaration | undefined {
		const [only, ...others] = Object.entries(this.#ui).filter(([, ui]) => ui.component === component);
		if (others.length > 0) throw new Error(`${others.length + 1} concerns declare the UI extension of component ${component}: declare it once`);
		if (only === undefined) return undefined;
		const source = this.#domains[only[0]]?._links?.source;
		return { domainKey: DomainKeySchema.parse(only[0]), ui: only[1], ...(source === undefined ? {} : { source }) };
	}
	/** Returns the concern that presents `kind` (`ui.presents`), such as the site's graph view. */
	uiPresenting(kind: string): { type: string; ui: Record<string, unknown> } | undefined {
		const found = Object.entries(this.#ui).find(([, ui]) => ui.presents === kind);
		return found === undefined ? undefined : { type: found[0], ui: found[1] };
	}
	/** Returns the tags of the elements the concerns mount in `slot`. */
	extensionTags(slot: string): string[] {
		return Object.values(this.#ui).flatMap((ui) => (ui.slot === slot && typeof ui.component === "string" ? [ui.component] : []));
	}
	/** Returns the label and declaration of each UI extension the concerns mount in one of `slots` from a script. */
	slotExtensions(slots: readonly string[]): Array<[string, Record<string, unknown>]> {
		return Object.entries(this.#ui).filter(([, ui]) => slots.includes(String(ui.slot)) && ui.js !== undefined);
	}
}

const derived = new WeakMap<TCatalogSource, PageCatalog>();

/** Returns the catalog of `source`, derived at the first call for the source, which gives each of its types a colour of its own. */
export function catalogOf(source: TCatalogSource): PageCatalog {
	const held = derived.get(source);
	if (held !== undefined) return held;
	const catalog = new PageCatalog(source);
	derived.set(source, catalog);
	const grouped = new Set(catalog.groups.flatMap(({ types }) => types));
	giveTypeColors(catalog.types.map(({ label }) => label).sort((a, b) => Number(grouped.has(a)) - Number(grouped.has(b)) || a.localeCompare(b)));
	return catalog;
}
