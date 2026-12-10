/**
 * Reads what annotates a record: each record that links to a passage of one of the record's Bodies, by any relation its type
 * declares, such as a Note's `hasTarget` or an extraction's `citesAsEvidence`. The store's declared edges state what links, so a
 * type that cites a passage is read without naming it here.
 */
import * as z from "zod";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { itemAt } from "../../domains/item-at.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import {
	annotationListOf,
	LinkRelations,
	SOURCE_DIGEST,
	SPECIFIC_RESOURCE_LABEL,
	TEXT_QUOTE_SELECTOR_LABEL,
	type TAnnotationList,
	type TAnnotationView,
	type TQuoteAnchor,
	AccessQuery,
} from "../../domains/resources.js";
import { VIA_FIELD } from "../../steps/domains/quad-types.js";
import type { IQuadStore } from "../../steps/ports.js";
import { readIdOf } from "../derivations/record-iri.js";
import { bodiesByMediaType, unitBodiesOf } from "./body-reads.js";
import { readUpTo } from "./record-reads.js";

/** The most records the read returns as linking to one passage. A passage that more records link to is refused, naming the passage. */
export const MAX_PASSAGE_LINKS = MAX_PAGE_ROWS;

/** The store functions the read uses: records by a reference, and the quads of a record. */
type TAnnotationStore = Pick<IQuadStore, "readRecords" | "query">;

const ViaSchema = z.array(z.string()).min(1);
const NodeTypeSchema = z.object({ "@type": z.string() });

/** One record that links to a passage, by one relation. */
type TLinking = { srId: string; type: string; id: string; rel: string; record: Record<string, unknown> };

const keyOf = (type: string, id: string): string => `${type}\u0000${id}`;

/** Returns the records that link to the passages of the record `label` `id`, each with the passage's quote, and each kind among them.
 *  A passage without a quote selector doesn't locate text, so the records that link to it aren't returned. */
export async function readAnnotations(store: TAnnotationStore, label: string, id: string): Promise<TAnnotationList> {
	const anchoring = await Promise.all(
		(await unitBodiesOf(store, label, id, AccessQuery.all)).map(async (body) =>
			(await store.query({ predicate: LinkRelations.HAS_SOURCE.rel, object: body.id, namedGraph: SPECIFIC_RESOURCE_LABEL })).map((q) => [String(q.subject), body.id] as const),
		),
	);
	// Each passage's Body, and the digest of the Body as the passage quoted it, by which a view reads whether the passage is stale.
	const bodyOfSr = new Map(anchoring.flat());
	const srIds = [...bodyOfSr.keys()];
	if (srIds.length === 0) return annotationListOf([]);
	const [passages, linkedTo] = await Promise.all([
		readUpTo(store, { accessLevel: AccessQuery.all, label: SPECIFIC_RESOURCE_LABEL, named: srIds }, srIds.length),
		Promise.all(
			srIds.map(async (srId) => ({
				srId,
				records: await readUpTo(store, { accessLevel: AccessQuery.all, references: { label: SPECIFIC_RESOURCE_LABEL, id: srId } }, MAX_PASSAGE_LINKS),
			})),
		),
	]);
	const digestOfSr = new Map(passages.map((sr) => [readIdOf(sr), String(sr[SOURCE_DIGEST])]));
	const linking: TLinking[] = linkedTo.flatMap(({ srId, records }) =>
		records.flatMap(({ [VIA_FIELD]: via, ...record }) => {
			const type = NodeTypeSchema.parse(record)["@type"];
			return ViaSchema.parse(via).map((rel) => ({ srId, type, id: readIdOf(record), rel, record }));
		}),
	);
	const objectsOf = async (subject: string, predicate: string, namedGraph: string): Promise<string[]> =>
		(await store.query({ subject, predicate, namedGraph })).map((q) => String(q.object));
	// The passages each linking record links, where its record states them.
	const linksToOf = new Map(
		await Promise.all(
			uniqueBy(linking.filter(({ record }) => record[LinkRelations.LINKS_TO.rel] !== undefined)).map(
				async ({ type, id }) => [keyOf(type, id), await objectsOf(id, LinkRelations.LINKS_TO.rel, type)] as const,
			),
		),
	);
	const quoteOf = await quotesOf(store, [...new Set([...srIds, ...[...linksToOf.values()].flat()])], objectsOf);
	const texts = new Map(
		await Promise.all(
			[...Map.groupBy(uniqueBy(linking), ({ type }) => type)].map(
				async ([type, ofType]) =>
					[
						type,
						await bodiesByMediaType(
							store,
							type,
							ofType.map(({ id }) => id),
							MEDIA_TYPE.markdown,
						),
					] as const,
			),
		),
	);
	const annotations = linking.flatMap(({ srId, type, id, rel, record }): TAnnotationView[] => {
		const quote = quoteOf.get(srId);
		const source = bodyOfSr.get(srId);
		const digest = digestOfSr.get(srId);
		if (quote === undefined || source === undefined || digest === undefined) return [];
		const body = texts.get(type)?.get(id);
		const linked = linksToOf.get(keyOf(type, id));
		// The view at a passage the record links is of that passage, so its links are the record's other linked passages.
		const links = (linked === undefined ? [] : linked).flatMap((other) => (other === srId ? [] : [quoteOf.get(other)].flatMap((q) => (q === undefined ? [] : [q]))));
		return [
			{
				type,
				id,
				rel,
				record,
				...(body === undefined ? {} : { body }),
				...quote,
				specificResourceId: srId,
				source,
				[SOURCE_DIGEST]: digest,
				...(links.length > 0 ? { links } : {}),
			},
		];
	});
	return annotationListOf(annotations);
}

/** Returns each linking record once, by its type and id. */
const uniqueBy = (linking: readonly TLinking[]): TLinking[] => [...new Map(linking.map((one) => [keyOf(one.type, one.id), one])).values()];

/** Returns the quote of each passage that has a quote selector, by the passage's id. */
async function quotesOf(
	store: TAnnotationStore,
	srIds: readonly string[],
	objectsOf: (subject: string, predicate: string, namedGraph: string) => Promise<string[]>,
): Promise<Map<string, TQuoteAnchor>> {
	const selectorOfSr = new Map(
		(await Promise.all(srIds.map(async (srId) => [srId, await objectsOf(srId, LinkRelations.HAS_SELECTOR.rel, SPECIFIC_RESOURCE_LABEL)] as const))).flatMap(([srId, selectors]) =>
			selectors.length === 0 ? [] : [[srId, itemAt(selectors, 0)] as const],
		),
	);
	const selectorIds = [...new Set(selectorOfSr.values())];
	if (selectorIds.length === 0) return new Map();
	const selectors = new Map(
		(await readUpTo(store, { accessLevel: AccessQuery.all, label: TEXT_QUOTE_SELECTOR_LABEL, named: selectorIds }, selectorIds.length)).map((s) => [readIdOf(s), s]),
	);
	return new Map(
		[...selectorOfSr].flatMap(([srId, selectorId]) => {
			const sel = selectors.get(selectorId);
			if (sel === undefined) return [];
			const quote: TQuoteAnchor = {
				exact: String(sel.exact),
				...(sel.prefix === undefined ? {} : { prefix: String(sel.prefix) }),
				...(sel.suffix === undefined ? {} : { suffix: String(sel.suffix) }),
			};
			return [[srId, quote] as const];
		}),
	);
}
