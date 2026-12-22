/**
 * A figure a view states of records, as a link to the query that selects them and the records it lists, so a reader checks the figure.
 * The query is the nominal class expression of those records, which the column it opens shows and a reader changes. A view that states
 * a summary of what it draws links each figure through this.
 */
import { html, type TemplateResult } from "lit";
import { manchesterOf } from "@haibun/core/lib/records/domains/class-expression.js";
import { curieOf, type TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TPageConcern } from "../../domains/concern-targets.js";
import { joined } from "./joined.js";
import { linkTpl } from "./ref-navigation.js";
import { paneHref } from "../derivations/pane-kinds.js";

/** Returns the address of the column that lists `records` of the type `persistedAs` by the query that selects them. */
const queryHref = (persistedAs: string, records: readonly TRecordName[]): string =>
	paneHref({ paneType: "filter-query", persistedAs, expression: manchesterOf({ oneOf: records.map(curieOf) }) });

/** Returns `text` as a link to the records it is read from, or, where they are of more than one type, `text` followed by a link to each
 *  type's records, since a query selects the records of one type. Returns the text alone where no record gives it. */
export function recordsLinkTpl(text: string, records: readonly TRecordName[], concern: TPageConcern): TemplateResult | string {
	const byType = records.reduce((held, record) => held.set(record.label, [...(held.get(record.label) ?? []), record]), new Map<string, TRecordName[]>());
	const [only, ...others] = byType;
	if (only === undefined) return text;
	if (others.length === 0) return linkTpl(queryHref(...only), text, { concern });
	return html`${text} (${joined([only, ...others].map(([type, held]) => linkTpl(queryHref(type, held), `${type} ${held.length}`, { concern })))})`;
}
