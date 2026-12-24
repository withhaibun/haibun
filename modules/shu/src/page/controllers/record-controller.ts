/**
 * A record's fields as a view shows them (`page/derivations/record-fields.ts`), read through the relations its type declares
 * in the catalog the page holds. A read that needs a type's declaration throws before the page reads actuality's steps.
 */
import { pageRegistry } from "../root.js";
import { heldCatalog } from "../pipelines/held-catalog.js";
import { nameMediaOf } from "./catalog-controller.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import * as Fields from "../derivations/record-fields.js";
import type { TCatalog } from "../derivations/catalog.js";
import type { TThreadRow } from "../derivations/spanning-forest.js";
import { curieOf, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";

const held = (what: string): TCatalog => heldCatalog(pageRegistry(), what);

/** Returns the records `rows` state, each by its type and id. A row that doesn't state its type takes `fallback`; a row of neither type isn't a
 *  record, as a row of an ad-hoc result isn't. */
export const recordsOfRows = (rows: readonly Record<string, unknown>[], fallback?: string): TRecordName[] =>
	rows.flatMap((row) => {
		const label = Fields.persistedTypeOf(row) || fallback;
		return label ? [{ label, id: idOf(row) }] : [];
	});

/** Returns the field relations of `label`, or undefined for a record without a type. */
const fieldRelsOf = (label: string | undefined, what: string): Fields.TFieldRels | undefined => (label ? held(`${what} of ${label}`).fieldRels[label] : undefined);

/** Returns when a record was made, through its type's declared creation or published field. */
export function recordTime(vertex: Record<string, unknown>, label: string): number | null {
	const rels = held(`the creation time of ${label}`).rels[label];
	return rels === undefined ? null : Fields.recordTime(vertex, rels);
}

/** Returns a record's id: the tail of its `@id`, else its type's id field. */
export const idOf = (v: Record<string, unknown>): string => Fields.idOf(v, (type) => held(`the id field of ${type}`).idFields[type]);

/** Returns the id a record states, as `idOf` reads it, or undefined for a record that doesn't state one. */
export const statedIdOf = (v: Record<string, unknown>): string | undefined => Fields.statedIdOf(v, (type) => held(`the id field of ${type}`).idFields[type]);

/** Returns what names the record a list's row shows, its type and its id, by which the row's element stays with it as rows move; undefined
 *  for a row that doesn't state a record's id. */
export function rowKeyOf(row: Record<string, unknown>): string | undefined {
	const [label, id] = [Fields.persistedTypeOf(row), statedIdOf(row)];
	return label === undefined || id === undefined ? undefined : curieOf({ label, id });
}

/** Returns what names the record a thread's row shows, as `rowKeyOf` names it. */
export const threadRowKey = ({ item }: Pick<TThreadRow<Record<string, unknown>>, "item">): string | undefined => rowKeyOf(item);

/** Returns the fields that title a type's records. */
export function titleFields(label: string): string[] {
	const catalog = held(`the title fields of ${label}`);
	return Fields.titleFields(catalog.rels[label], catalog.titledBy[label]);
}

/** The inputs that title a record. A type titled by an edge (`displayLabel` naming an edge) is titled by the record that edge
 *  points at, where `linkedTitle` returns that record's title for the edge; a view passes the title of a record it already
 *  holds, and a record without one keeps the rest of the order. */
function titleInputs(v: Record<string, unknown>, linkedTitle?: (edge: string) => string | undefined): Parameters<typeof Fields.instanceLabel> {
	const type = Fields.persistedTypeOf(v);
	const catalog = held("a record's title");
	const { rels, titledBy } = type === undefined ? { rels: undefined, titledBy: undefined } : { rels: catalog.rels[type], titledBy: catalog.titledBy[type] };
	const declared = titledBy?.through && linkedTitle !== undefined ? { ...titledBy, linkedLabel: linkedTitle(titledBy.key) } : titledBy;
	return [v, rels, declared, idOf(v)];
}

/** Returns a record's title as the words a label shows. */
export const instanceLabel = (v: Record<string, unknown>, linkedTitle?: (edge: string) => string | undefined): string => Fields.instanceLabel(...titleInputs(v, linkedTitle));

/** Returns a record's title as a surface that shows its type's name takes it (`nameTpl`): the source where the type declares its
 *  name markdown, else its words. */
export function instanceName(v: Record<string, unknown>, linkedTitle?: (edge: string) => string | undefined): string {
	const type = Fields.persistedTypeOf(v);
	const markdown = type !== undefined && nameMediaOf(type) === MEDIA_TYPE.markdown;
	return markdown ? Fields.instanceTitleSource(...titleInputs(v, linkedTitle)) : instanceLabel(v, linkedTitle);
}

const linkedTitleOf =
	(edges: readonly { type: string; target: Record<string, unknown> }[]) =>
	(edge: string): string | undefined => {
		const target = edges.find((e) => e.type === edge)?.target;
		return target === undefined ? undefined : instanceLabel(target);
	};

/** Returns the title of a record read with its edges, where a type titled by an edge takes the title of the record that edge reaches. */
export const titleOfRead = (vertex: Record<string, unknown>, edges: Parameters<typeof linkedTitleOf>[0]): string => instanceLabel(vertex, linkedTitleOf(edges));

/** Returns the name of a record read with its edges (`instanceName`). */
export const nameOfRead = (vertex: Record<string, unknown>, edges: Parameters<typeof linkedTitleOf>[0]): string => instanceName(vertex, linkedTitleOf(edges));

/** Whether the field table of a record of `label` shows key `k`. */
export const isVisibleKey = (k: string, label?: string): boolean => Fields.isVisibleKey(k, fieldRelsOf(label, `whether the field table shows ${k}`));

/** Returns a record's governance fields. */
export const governanceFields = (vertex: Record<string, unknown>, label?: string): Record<string, string> =>
	Fields.governanceFields(vertex, fieldRelsOf(label, "the governance fields"));

/** Returns a record's fields as the field table shows them. */
export const extractFieldEntries = (vertex: Record<string, unknown>, label?: string): Record<string, string | string[]> =>
	Fields.extractFieldEntries(vertex, fieldRelsOf(label, "the field table"));

/** Returns a record's literal body fields. */
export const extractBodyLiterals = (vertex: Record<string, unknown>, label?: string): Record<string, string> =>
	Fields.extractBodyLiterals(vertex, fieldRelsOf(label, "the body literals"));
