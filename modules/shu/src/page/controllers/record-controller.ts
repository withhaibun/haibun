/**
 * A record as a view shows it: the record with the type the held catalog declares (`RecordEntity`), and its fields as a field table shows them
 * (`page/derivations/record-fields.ts`), read through the relations its type declares. A read of a type throws before the page reads actuality's steps.
 */
import { persistedTypeOf, RecordEntity } from "@haibun/core/lib/records/derivations/concern-type.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import * as Fields from "../derivations/record-fields.js";
import type { TThreadRow } from "../derivations/spanning-forest.js";
import { titlesForReader } from "./authority-controller.js";
import { catalog } from "./catalog-controller.js";

type TRow = Readonly<Record<string, unknown>>;

/** A record as a page shows it, titled as its reader knows it (`titlesForReader`). */
class PageRecord extends RecordEntity {
	override titled(linkedTitle?: (edge: string) => string | undefined): string {
		const [{ name }, stated] = [this, this.statedTitle(linkedTitle)];
		return name === undefined ? stated : titlesForReader()(name, stated);
	}
	/** The title the record itself states, as a copy of it that leaves the page takes it. */
	statedTitle(linkedTitle?: (edge: string) => string | undefined): string {
		return super.titled(linkedTitle);
	}
}

/** Returns the record `row` states, with its type: the one the row states, or `label` where the view names one. */
export const recordOf = (row: TRow, label: string | undefined = persistedTypeOf(row)): PageRecord =>
	new PageRecord(() => (label === undefined ? undefined : catalog().type(label)), row);

/** Returns the id of the record `row` states, as a list, a forest or a graph that takes a reading of ids calls it. */
export const idOf = (row: TRow): string => recordOf(row).id;

/** Returns the records `rows` state, each by its type and id. A row that doesn't state its type takes `fallback`; a row of neither type isn't a
 *  record, as a row of an ad-hoc result isn't. */
export const recordsOfRows = (rows: readonly TRow[], fallback?: string): TRecordName[] =>
	rows.flatMap((row) => {
		const label = persistedTypeOf(row) ?? fallback;
		return label === undefined ? [] : [{ label, id: recordOf(row, label).id }];
	});

/** Returns what names the record a thread's row shows, by which the row's element stays with it as rows move. */
export const threadRowKey = ({ item }: Pick<TThreadRow<Record<string, unknown>>, "item">): string | undefined => recordOf(item).key;

/** Returns the title of the record an edge of `edges` reaches, by the edge, which titles a record whose type is titled by an edge. */
export const linkedTitleOf =
	(edges: readonly { type: string; target: Record<string, unknown> }[]) =>
	(edge: string): string | undefined => {
		const target = edges.find(({ type }) => type === edge)?.target;
		return target === undefined ? undefined : recordOf(target).titled();
	};

/** Returns the relation each field of the type `label` declares, undefined for a record without a type. */
const fieldRelsOf = (label: string | undefined): Fields.TFieldRels | undefined => (label === undefined ? undefined : catalog().type(label)?.fields);

/** Whether the field table of a record of `label` shows key `k`. */
export const isVisibleKey = (k: string, label?: string): boolean => Fields.isVisibleKey(k, fieldRelsOf(label));

/** Returns a record's governance fields. */
export const governanceFields = (vertex: TRow, label?: string): Record<string, string> => Fields.governanceFields(vertex, fieldRelsOf(label));

/** Returns a record's fields as the field table shows them. */
export const extractFieldEntries = (vertex: TRow, label?: string): Record<string, string | string[]> => Fields.extractFieldEntries(vertex, fieldRelsOf(label));

/** Returns a record's literal body fields. */
export const extractBodyLiterals = (vertex: TRow, label?: string): Record<string, string> => Fields.extractBodyLiterals(vertex, fieldRelsOf(label));
