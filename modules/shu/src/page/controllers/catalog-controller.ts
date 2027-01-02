/**
 * The concern catalog the page holds, as a view and a read ask it (`PageCatalog`), and what the page itself adds: the graph that shows a type or
 * a record, the names an address states that the catalog doesn't declare, and the dropdown values each type offers, which the root holds across
 * the page's bundles.
 */
import { locatedAtOf } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { pageRegistry, selectValues } from "../root.js";
import { ACTION_BAR_SLOTS, type PageCatalog, type TSelectOption } from "../derivations/catalog.js";
import { heldCatalog, holdsCatalog } from "../pipelines/held-catalog.js";
import type { TRefContext } from "../derivations/markdown.js";
import { VIEW } from "../graph/domains/views.js";
import { graphShownBy, type TGraphShown } from "../derivations/graph-shown.js";
import { restrictedFields } from "../derivations/index-query.js";
import { GRAPH_PARAM, type TRouteParam, type TRouteState } from "../domains/route.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";

/** Returns the catalog the page holds. Throws before the page reads actuality's steps. */
export const catalog = (): PageCatalog => heldCatalog(pageRegistry(), "the concern catalog");

/** Whether the page holds a catalog, which a page that carries a record without the site's registry doesn't. */
export const hasCatalog = (): boolean => holdsCatalog(pageRegistry());

/** Calls `listener` each time the page's read of actuality's steps changes, which is when the catalog the page holds changes. Returns the call that stops it. */
export const followCatalog = (listener: () => void): (() => void) => pageRegistry().state.subscribe(listener);

/** Returns the tags of the elements in the actions bar's input line, in every mode. The bar draws before the page reads
 *  actuality's steps, without an extension, and draws again once its read returns. */
export const getActionBarChatExtensionTags = (): string[] => (hasCatalog() ? catalog().extensionTags(ACTION_BAR_SLOTS.chat) : []);

/** Returns the tags of the elements in the ask's own row, without an extension before the page reads actuality's steps. */
export const getActionBarAskExtensionTags = (): string[] => (hasCatalog() ? catalog().extensionTags(ACTION_BAR_SLOTS.ask) : []);

// C-DECISION: an address is checked for the names it states of the graph itself: each type it draws, and each field a type's query restricts directly. The
// names a query states of other types, beneath one of its relations, are resolved by the read, which refuses an unknown one and suggests the nearest.
/** Returns the parameters of the graph that `route` states with a type or a field the catalog doesn't declare. */
export function undeclaredIn(route: TRouteState): TRouteParam[] {
	const { types = [], queries = {}, focus } = graphShownBy(route);
	const declaresType = (label: string): boolean => catalog().type(label) !== undefined;
	const declaresField =
		(label: string) =>
		(field: string): boolean =>
			catalog().type(label)?.fields[field] !== undefined || catalog().definitions[field] !== undefined;
	const refused: Array<[TRouteParam, boolean]> = [
		[GRAPH_PARAM.TYPES, !types.every(declaresType)],
		[GRAPH_PARAM.QUERIES, !Object.entries(queries).every(([label, expression]) => declaresType(label) && (restrictedFields(expression)?.every(declaresField(label)) ?? false))],
		[GRAPH_PARAM.FOCUS, focus !== undefined && !declaresType(focus.label)],
	];
	return refused.flatMap(([name, isRefused]) => (isRefused ? [name] : []));
}

/** Returns the graph that marks `record` with what it links to, or undefined where the page holds no catalog that declares its type. */
export const graphOfRecord = (record: TRecordName): TGraphShown | undefined => (hasCatalog() && catalog().type(record.label) !== undefined ? { focus: record } : undefined);

/** Returns the graph of the records of `labels` that `queries` select: in the scene the one type declares, else those types alone, along time where each
 *  declares when its records start. Undefined where the page holds no catalog that declares one of them. */
export function graphOfTypes(labels: readonly string[], queries?: Readonly<Record<string, string>>): TGraphShown | undefined {
	const types = hasCatalog() ? [...new Set(labels)].flatMap((label) => catalog().type(label) ?? []) : [];
	const [only, another] = types;
	if (only === undefined) return undefined;
	const scene = another === undefined ? only.scene : undefined;
	const selected = queries === undefined ? {} : { queries };
	const alongTime = types.every((type) => type.fieldBeneath(LinkRelations.START_TIME.rel) !== undefined);
	return scene === undefined ? { types: types.map(({ label }) => label), ...selected, ...(alongTime ? { layout: VIEW.gantt } : {}) } : { scene, ...selected };
}

/** Holds the options a type's sub-searches offer, by field: a property's text, or an edge's records by id and display label. */
export const setSelectValues = (label: string, values: Record<string, TSelectOption[]>): void => selectValues.set({ ...selectValues.get(), [label]: values });

/** Whether the page holds the dropdown values of a type. */
export const hasSelectValues = (label: string): boolean => selectValues.get()[label] !== undefined;

/** The refusal of a read of a type's dropdown values before the page holds them, which names the type. */
export const unfetchedValuesRefusal = (label: string): string => `the page reads the dropdown values of ${label} before it holds them: read them with selectValuesFor first`;

/** Returns the options the page holds for a type's sub-search fields. Throws where it doesn't hold them. */
export function getSelectValues(label: string): Record<string, TSelectOption[]> {
	const values = selectValues.get()[label];
	if (values === undefined) throw new Error(unfetchedValuesRefusal(label));
	return values;
}

/** The fields whose sub-searches the page holds values of, for the type `label`. */
export const subSearchFields = (label: string): string[] => (hasSelectValues(label) ? Object.keys(getSelectValues(label)) : []);

/** Whether a type's dropdown values hold an option, where an empty list was read before the data existed. */
export const hasUsableSelectValues = (label: string): boolean => hasSelectValues(label) && Object.values(getSelectValues(label)).some((v) => v.length > 0);

/** The page's reference context: a text's references read the catalog the page holds. */
export const refContext: TRefContext = {
	isType: (name) => catalog().type(name) !== undefined,
	propertyDefinition: (rel) => catalog().definitions[rel],
	locatedAt: (location) => locatedAtOf(catalog().types.flatMap(({ label, locatingField }) => (locatingField === undefined ? [] : [{ scheme: "", persistedAs: label }])))(location),
};

/** Returns the media type a type declares for its name, undefined where the page holds no catalog. */
export const nameMediaOf = (persistedAs: string | undefined): string | undefined => (hasCatalog() ? catalog().type(persistedAs)?.nameMedia : undefined);

/** A record's own bytes as the page reads them: the call its type declares, bound to the record, with what the call is for. */
export type TFileCall = { method: string; params: Record<string, unknown>; summary: string };

/** The call that reads the bytes a record of `label` carries: the `content` call its type declares (`topology.links`), bound to `id`, or
 *  undefined where the type declares none. A record whose type declares one holds bytes a view shows through the page's one file
 *  reference (`fileRef`), which reads them by the file's own access rules; a File's record is the case actuality declares. */
export const fileCallOf = (label: string, id: string): TFileCall | undefined => {
	const call = catalog().type(label)?.declared.links[LinkRelations.CONTENT.rel];
	return call === undefined || !("param" in call) ? undefined : { method: call.method, params: { [call.param]: id }, summary: call.summary };
};

/** An edge of a type that points at records of another: the type it starts from, the edge, and the phrase the edge reads as. `title` says what its records are
 *  to the record they reach, and `whole` that each is shown with its text, where the reached type states them (`index.linkedFrom`). */
export type TIncomingRelation = { from: string; edge: string; phrase: string; title?: string; whole?: true };

/** Returns the relations that reach records of `label`: those its index lists first, in its order with those shown whole before the others, and then each other edge of a type outside the
 *  hidden groups whose range names `label`, in the catalog's declared order, each with the phrase its declaration gives it, else its name. */
export function incomingRelationsOf(label: string): TIncomingRelation[] {
	const relationOf = (from: string, edge: string) => ({ from, edge, phrase: catalog().edgePhrase(edge) ?? edge });
	const stated = catalog().type(label)?.declared.index?.linkedFrom;
	const first = (stated === undefined ? [] : stated)
		.map(({ type, edge, title, whole }) => ({ ...relationOf(type, edge), title, ...(whole === undefined ? {} : { whole }) }))
		.sort((a, b) => Number(b.whole === true) - Number(a.whole === true));
	const ranged = catalog()
		.types.filter(({ group }) => group === undefined)
		.flatMap((from) => Object.entries(from.declared.edges).flatMap(([edge, { targets }]) => (targets.includes(label) ? [relationOf(from.label, edge)] : [])));
	return [...first, ...ranged.filter(({ from, edge }) => !first.some((one) => one.from === from && one.edge === edge))];
}
