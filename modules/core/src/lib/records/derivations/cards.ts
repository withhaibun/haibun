/**
 * Composes the card of a record (`present: "card"`): the start of its body, the records its card edges reach with their titles, the records
 * it threads under, and its tallies. Each store reads these parts within its caller's levels, a database in its own statements and a store of
 * quads from the records it holds (`heldCard`), and composes the card here, so a page reads the same card from every store.
 */
import { DEFAULT_CARD_PREVIEW_CHARS, HAS_BODY_EDGE, LinkRelations, type TIncomingTally } from "../../domains/resources.js";
import { cardSlotsOf, composeDisplayLabel, talliesOf, tallyEdgesOf, tallyEdgesReaching, threadEdgesOf, type TCardConcern } from "../../domains/hypermedia.js";
import { itemAt } from "../../domains/item-at.js";
import { webOriginOf } from "../../domains/web-address.js";
import { CARD_EDGE_RELS } from "../../steps/domains/card-edges.js";
import { CardProjectionSchema, MAX_CARD_PARENTS, MAX_TALLY_BUCKETS, type TCardProjection } from "../../steps/domains/card-projection.js";
import { compareHeld } from "../../steps/domains/quad-types.js";
import { BODY_PREFERENCE } from "./bodies.js";
import { recordKeyOf, type TReadDeclarations, type THeldRecord } from "./read-records.js";
import type { TRecordName } from "../domains/unit.js";

type TCard = Required<TCardProjection>;

/** The start of a record's body as its store read it: its text, its media type, and the characters its whole text holds. */
export type TCardText = { text: string; media: string; total: number };

/** Returns the excerpt of a body. A store counts characters as the text's iterator does, and a string's `length` counts an emoji as two. */
export const excerptOf = ({ text, media, total }: TCardText): TCard["body"] => ({ text, mediaType: media, truncated: total > [...text].length, totalChars: total });

/** The most characters of its record's body a card of `concern`'s type shows. */
export const previewCharsOf = ({ index }: Pick<TCardConcern, "index">): number => (index?.bodyPreviewChars === undefined ? DEFAULT_CARD_PREVIEW_CHARS : index.bodyPreviewChars);

/** Returns the edges of `concern`'s type whose records a card names: its actor, scope, source, whole or target (`CARD_EDGE_RELS`), the record that titles
 *  it, as a tagging's concept does, and the one each slot its index declares takes. */
const cardEdgesOf = (concern: Pick<TCardConcern, "edges" | "displayLabel" | "index">): string[] => {
	const shown = new Set([concern.displayLabel, ...Object.values(cardSlotsOf(concern))]);
	return Object.entries(concern.edges).flatMap(([field, { rel }]) => (CARD_EDGE_RELS.includes(rel) || shown.has(field) ? [field] : []));
};

/** A record that an edge of a card's record reaches: the edge's key and its rel, and the record's type and id. */
export type TCardEnd = TRecordName & { field: string; rel: string };
/** A record a card names, with its title. */
type TTitledEnd = TCardEnd & { title: string };

/** Returns the records a card names of those the edges `edges` of its record reach: the ones a card edge or a thread edge of `concern`'s type reaches. */
export function cardEndsOf(concern: TCardConcern, edges: ReadonlyArray<TRecordName & { rel: string }>): TCardEnd[] {
	const named = new Set([...cardEdgesOf(concern), ...threadEdgesOf(concern)]);
	return edges.flatMap(({ rel: field, label, id }) => {
		const declared = concern.edges[field];
		return declared === undefined || !named.has(field) ? [] : [{ field, rel: declared.rel, label, id }];
	});
}

/** Returns the first `MAX_CARD_PARENTS` records a record threads under, in the order of their edges' keys and then their ids, and
 *  whether it threads under more. */
export function threadParentsOf(ends: readonly TTitledEnd[]): Pick<TCard, "threadParents" | "threadParentsTruncated"> {
	const ordered = [...ends].sort((a, b) => a.field.localeCompare(b.field) || a.id.localeCompare(b.id));
	const threadParents = ordered.slice(0, MAX_CARD_PARENTS).map(({ field, rel, label, id, title }) => ({ id, persistedAs: label, rel, edgeLabel: field, displayLabel: title }));
	return { threadParents, threadParentsTruncated: ordered.length > MAX_CARD_PARENTS };
}

/** One group of a tally of a record: the value its records hold, or null for those that hold none, how many hold it, the caller's own record
 *  among them, the records of every group, and how many groups hold a value. */
export type TTallyRow = { bucket: string | null; n: number; own: string | null; total: number; groups: number };

/** Returns a tally of a record from its groups, which its store orders by count and then value: every record it counts, its groups
 *  up to `MAX_TALLY_BUCKETS` where it groups, whether more groups hold a value, and the caller's own record. A record that the
 *  tally's records don't reach has no group, and counts 0. */
export function tallyOf(rows: readonly TTallyRow[], grouped: boolean): TCard["tallies"][string] {
	const [first] = rows;
	if (first === undefined) return { total: 0 };
	const own = rows.find((row) => row.own !== null)?.own;
	const mineId = own === null || own === undefined ? {} : { mineId: own };
	if (!grouped) return { total: first.total, ...mineId };
	const buckets = rows
		.flatMap(({ bucket, n, own: ownInGroup }) => (bucket === null ? [] : [{ key: bucket, count: n, ...(ownInGroup === null ? {} : { mineId: ownInGroup }) }]))
		.slice(0, MAX_TALLY_BUCKETS);
	return { total: first.total, ...mineId, buckets, saturated: first.groups > MAX_TALLY_BUCKETS };
}

/** What a store read for the card of one record, each within the levels its caller reads. */
export type TCardParts = {
	body: TCardText | undefined;
	/** The records of `cardEndsOf` that the caller reads, or that the store holds only a reference to, each with its title. */
	ends: readonly TTitledEnd[];
	/** The groups of a tally of the record, in the order of their counts and then their values. */
	rowsOf: (tally: TIncomingTally) => readonly TTallyRow[];
};

/** Returns the card of a record of `concern`'s type from the parts its store read. */
export function cardOfParts(concern: TCardConcern, { body, ends, rowsOf }: TCardParts): TCardProjection {
	const [threads, tallies] = [threadEdgesOf(concern), talliesOf(concern)];
	const refTo = ({ id, label, title }: TTitledEnd) => {
		const origin = webOriginOf(id);
		return { id, persistedAs: label, displayLabel: title, ...(origin === undefined ? {} : { origin }) };
	};
	return CardProjectionSchema.parse({
		...(body === undefined ? {} : { body: excerptOf(body) }),
		refs: Object.fromEntries(cardEdgesOf(concern).map((field) => [field, ends.filter((end) => end.field === field).map(refTo)])),
		...(threads.length === 0 ? {} : threadParentsOf(ends.filter(({ field }) => threads.includes(field)))),
		...(tallies.length === 0 ? {} : { tallies: Object.fromEntries(tallies.map((tally) => [tally.id, tallyOf(rowsOf(tally), tally.groupBy !== undefined)])) }),
	});
}

/** What a store of quads holds around the records of a page of cards, each record within the levels the page's caller reads. */
export type THeldAround = {
	declarations: Pick<TReadDeclarations, "of">;
	/** The records the page's records reach, and those that title them, by `recordKeyOf`. */
	reached: ReadonlyMap<string, THeldRecord>;
	/** The records that reach a record of the page by an edge a tally of its type counts, stored at the level the page's read states. */
	counted: readonly THeldRecord[];
	/** The actor the caller acts as by a tally's `actorBy`, where it proves one. */
	actorOf: (actorBy: string) => string | undefined;
};

/** Returns what a card reads of the type `label`. Throws for a type the store doesn't declare, since a card page holds declared types alone. */
export function cardConcernOf(declarations: Pick<TReadDeclarations, "of">, label: string): TCardConcern {
	const declared = declarations.of(label);
	if (declared === undefined) throw new Error(`a card reads the type ${label}, which the store doesn't declare. Declare the type`);
	return declared.concern;
}

/** Returns the records a card of `record` reads: the ones it names, and the bodies it excerpts one of. */
export const cardReachOf = (record: THeldRecord, declarations: Pick<TReadDeclarations, "of">): TRecordName[] => [
	...cardEndsOf(cardConcernOf(declarations, record.label), record.edges),
	...record.edges.filter(({ rel }) => rel === HAS_BODY_EDGE),
];

/** Returns the edge of `record` that titles it, where its type is titled by the record that edge reaches, such as a Capability by its target. */
export function titleEdgeOf(record: THeldRecord, declarations: Pick<TReadDeclarations, "of">): THeldRecord["edges"][number] | undefined {
	const title = declarations.of(record.label)?.title;
	return title?.through === true ? record.edges.find(({ rel }) => rel === title.key) : undefined;
}

/** Returns the title of the record `name` names, from its fields or from the record its title edge reaches. A record the store holds only a
 *  reference to is titled by its id. */
function titleOf(name: TRecordName, { declarations, reached }: Pick<THeldAround, "declarations" | "reached">, through = true): string {
	const declared = declarations.of(name.label);
	const held = reached.get(recordKeyOf(name.label, name.id));
	const edge = held === undefined || !through ? undefined : titleEdgeOf(held, declarations);
	return composeDisplayLabel({
		rels: declared?.rels,
		getProperty: (field) => held?.fields[field],
		...(declared?.title === undefined
			? {}
			: { displayLabel: { ...declared.title, linkedLabel: edge === undefined ? undefined : titleOf(edge, { declarations, reached }, false) } }),
		id: name.id,
	});
}

/** Returns the start of the body a card of `record` shows: its first prose body in the order of `BODY_PREFERENCE`, the shortest where two share a media type. */
function bodyOf(record: THeldRecord, concern: TCardConcern, reached: THeldAround["reached"]): TCardText | undefined {
	const bodies = record.edges.flatMap(({ rel, label, id }) => {
		const held = rel === HAS_BODY_EDGE ? reached.get(recordKeyOf(label, id))?.fields : undefined;
		const [content, media] = [held?.[LinkRelations.CONTENT.rel], String(held?.[LinkRelations.MEDIA_TYPE.rel])];
		return typeof content === "string" && BODY_PREFERENCE.includes(media) ? [{ characters: [...content], media }] : [];
	});
	const [first] = bodies.sort((a, b) => BODY_PREFERENCE.indexOf(a.media) - BODY_PREFERENCE.indexOf(b.media) || a.characters.length - b.characters.length);
	return first && { text: first.characters.slice(0, previewCharsOf(concern)).join(""), media: first.media, total: first.characters.length };
}

/** Returns the groups of `tally` of `record`, in the order of their counts and then their values. A record that states when it stopped holding,
 *  as a recalled tagging does, isn't counted (PROV's `invalidatedAtTime`). */
function rowsOfHeld(record: THeldRecord, tally: TIncomingTally, { declarations, counted, actorOf }: THeldAround): TTallyRow[] {
	const from = cardConcernOf(declarations, tally.fromLabel);
	const edges = tallyEdgesReaching(from, tally, record.label);
	const holding = counted.filter(
		(one) =>
			one.label === tally.fromLabel &&
			one.fields[LinkRelations.INVALIDATED_AT_TIME.rel] === undefined &&
			one.edges.some(({ rel, label, id }) => edges.includes(rel) && label === record.label && id === record.id),
	);
	const { groupBy } = tally;
	const groupOf = ({ fields, edges: reaching }: THeldRecord): string | null => {
		const value = groupBy === undefined ? undefined : from.properties[groupBy] === undefined ? reaching.find(({ rel }) => rel === groupBy)?.id : fields[groupBy];
		return value === undefined || value === null ? null : String(value);
	};
	const actor = tally.actorBy === undefined ? undefined : actorOf(tally.actorBy);
	const actorEdges = actor === undefined || tally.actorEdgeRel === undefined ? [] : tallyEdgesOf(from, { edgeRel: tally.actorEdgeRel });
	const ownOf = (records: readonly THeldRecord[]): string | null => {
		const own = records.filter((one) => one.edges.some(({ rel, id }) => actorEdges.includes(rel) && id === actor)).map(({ id }) => id);
		return own.length === 0 ? null : itemAt(own.sort(compareHeld), own.length - 1);
	};
	const groups = [...Map.groupBy(holding, groupOf)].map(([bucket, records]) => ({ bucket, n: records.length, own: ownOf(records) }));
	const total = { total: holding.length, groups: groups.filter(({ bucket }) => bucket !== null).length };
	// A group without a value follows the groups that hold one among those of its count, as a database orders its nulls.
	const byValue = (a: string | null, b: string | null): number => Number(a === null) - Number(b === null) || compareHeld(a, b);
	return groups.sort((a, b) => b.n - a.n || byValue(a.bucket, b.bucket)).map((group) => ({ ...group, ...total }));
}

/** Returns the card of a record a store of quads holds, or holds only a reference to, from the records it holds around it. */
export function heldCard(record: THeldRecord, around: THeldAround): TCardProjection {
	const concern = cardConcernOf(around.declarations, record.label);
	return cardOfParts(concern, {
		body: bodyOf(record, concern, around.reached),
		ends: cardEndsOf(concern, record.edges).map((end) => ({ ...end, title: titleOf(end, around) })),
		rowsOf: (tally) => rowsOfHeld(record, tally, around),
	});
}
