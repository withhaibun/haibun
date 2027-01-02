/**
 * The slots of a record's card, from the record, its card (`CARD_KEY`) and its type's concern: who made it, where it is posted,
 * its access, its time, its headline, its body's excerpt or a summary of its fields, and its tallies. Each slot reads what the type
 * declares, so a card doesn't take a component's own rule for any type.
 */
import { LinkRelations, type TIncomingTally } from "@haibun/core/lib/domains/resources.js";
import { statedLevel } from "@haibun/core/lib/domains/access-levels.js";
import * as z from "zod";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import {
	CallLinkSchema,
	CallLinksSchema,
	CountedSchema,
	RECORD_REL,
	cardSlotsOf,
	tallyEdgesOf,
	talliesOf,
	threadEdgesOf,
	type TCallLink,
	type TCounted,
	type THypermediaConcern,
	validTimeOf,
} from "@haibun/core/lib/domains/hypermedia.js";
import { CARD_ACTOR_RELS, CARD_SCOPE_RELS } from "@haibun/core/lib/steps/domains/card-edges.js";
import { webOriginOf } from "@haibun/core/lib/domains/web-address.js";
import { CARD_KEY, CardProjectionSchema, type TCardProjection } from "@haibun/core/lib/steps/domains/card-projection.js";
import { RecordEntity, type ConcernType } from "@haibun/core/lib/records/derivations/concern-type.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { accessOf, type TRecordAccess } from "./access.js";
import type { TCorrectionRead, TModelDerivation, TStaleness } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { EarlOutcomeSchema, type TEarlOutcome } from "@haibun/core/lib/domains/earl.js";
import { EARL_OUTCOME_PROPERTY, EARL_RESULT } from "@haibun/core/lib/domains/vocabularies.js";
import { correctionOfRow, modelInfluencesOfRow, stalenessOfRow } from "./state-badge.js";

/** A record a slot names: its address, its title, and the origin of its web address where it has one. */
export type TCardRef = { address: TIndividualAddress; text: string; origin?: string };

/** A tally a card shows: its id, label and glyph, its count, whether its count stops at its groups, whether the caller holds a record
 *  of it, its groups, and whether it counts the replies that thread under the record, which a thread shows as the record's replies. */
export type TCardCount = {
	id: string;
	threads: boolean;
	label: string;
	glyph?: string;
	total: number;
	saturated: boolean;
	mine: boolean;
	buckets: NonNullable<TCardProjection["tallies"]>[string]["buckets"];
	/** The caller's own record of an ungrouped tally, which its undo takes. */
	mineId?: string;
	/** The rel of the record's link that adds the caller's record of the tally, where the record offers it, and the value it sends where the tally
	 *  doesn't group. A count's control reads the link from the record its view shows (`RecordContext`). */
	actLink?: string;
	actValue?: string;
	/** The type the tally counts, and the rel of the link by which a record of it, such as the caller's own, offers its removal. */
	from: string;
	undoLink?: string;
};

/** A record's card, slot by slot. */
export type TCardModel = {
	address: TIndividualAddress;
	actor?: TCardRef | { text: string; origin?: string };
	/** Where the record is posted, with the field that states it, which the card states as its title. */
	scope?: TSlot;
	/** The record's access against its type's declared levels, which a card marks where its scope doesn't state it (`marksRecord`). */
	access: TRecordAccess;
	time?: { iso: string; edited: boolean };
	headline?: string;
	/** The record the headline names, where it isn't the card's own: a tagging on its concept's page is headed by the record it tags, and opens it. */
	headlineOf?: TIndividualAddress;
	/** The excerpt of the record's body, and whether its media type is markdown. */
	body?: { text: string; truncated: boolean; markdown: boolean };
	/** The fields a card summarizes, each with whether its declared media is markdown. */
	summary: Array<{ field: string; value: string; markdown: boolean }>;
	counts: TCardCount[];
	threadParents: NonNullable<TCardProjection["threadParents"]>;
	threadParentsTruncated: boolean;
	/** The calls the record offers, which a selected card shows. */
	links: Record<string, TCallLink>;
	/** The EARL outcome the record states, itself or through its result, and the record that states it, which the card shows as its verdict's badge. */
	outcome?: { outcome: TEarlOutcome; statedBy: TIndividualAddress };
	/** The record's staleness, which the card shows as its badge, or undefined where the read of the record doesn't state it. */
	stale: TStaleness | undefined;
	/** The record's held correction, which the card shows as its refuted badge, or undefined where the read of the record doesn't state it. */
	corrected: TCorrectionRead | undefined;
	/** Whether a model took part in the record, which the card shows as its model-derived badge, or undefined where its read doesn't state it. */
	modelDerived: TModelDerivation | undefined;
};

/** A count as a card and a thread state it: what it counts, then how many, so a reply count reads alike in both. */
export const statedCount = (counts: string, total: string | number): string => `${counts} ${total}`;

/** The most fields a card summarizes where its record doesn't hold a body. */
export const MAX_SUMMARY_FIELDS = 2;

/** The relations of a time, which a card states once, by its time, rather than summarizing each field that holds one. */
const CARD_TIME_RELS: ReadonlySet<string> = new Set([LinkRelations.PUBLISHED.rel, LinkRelations.UPDATED.rel]);

/** The schemas of a type's fields, as its concern's JSON Schema states them. */
const SchemaPropertiesSchema = z.object({ properties: z.record(z.string(), z.record(z.string(), z.unknown())).default({}) });

/** Returns the text of a field's value where it holds one, or undefined. */
const textOf = (value: unknown): string | undefined => (typeof value === "string" && value.trim().length > 0 ? value : typeof value === "number" ? String(value) : undefined);

/** The write of a record: returns the call that writes `data` to it, at the level its read stated. */
export type TRecordEdit = (data: Readonly<Record<string, unknown>>) => TCallLink;

/** Returns the write of the record a read returned as `record`, through the call the read states under its `edit` link, or undefined where
 *  the reader isn't offered it. A write states the level the record is written at, which is the level its read stated. */
export function recordEditOf(record: Readonly<Record<string, unknown>>): TRecordEdit | undefined {
	const edit = callsAmongLinksOf(record)[RECORD_REL.edit];
	if (edit === undefined) return undefined;
	const level = { [LinkRelations.ACCESS_LEVEL.rel]: statedLevel(record[LinkRelations.ACCESS_LEVEL.rel]) };
	return (data) => ({ ...edit, params: { ...edit.params, data: { ...data, ...level } } });
}

/** Returns the calls among the links a record's `_links` states: each link that names a step's method. A link to a record, such as a
 *  record's `self`, isn't a call. */
export function callsAmongLinksOf(record: Readonly<Record<string, unknown>>): Record<string, TCallLink> {
	const stated = z.record(z.string(), z.unknown()).optional().parse(record._links);
	return Object.fromEntries(
		Object.entries(stated === undefined ? {} : stated).flatMap(([rel, link]) => {
			const call = CallLinkSchema.safeParse(link);
			return call.success ? [[rel, call.data]] : [];
		}),
	);
}

/** Returns the calls a record offers, which its `_links` states, or an empty set where the record doesn't state them. */
function linksOf(record: Readonly<Record<string, unknown>>): Record<string, TCallLink> {
	const stated = record._links;
	return stated === undefined ? {} : CallLinksSchema.parse(stated);
}

/** Returns the rel of the link that adds the caller's record of `tally`, where the record offers it, with the value it sends, and the type and the
 *  rel of the link that removes the caller's record. */
function togglesOf(
	links: Readonly<Record<string, TCallLink>>,
	{ fromLabel, actLink, actValue, undoLink }: TIncomingTally,
): Pick<TCardCount, "actLink" | "actValue" | "from" | "undoLink"> {
	const acts = actLink !== undefined && links[actLink] !== undefined;
	return { ...(acts ? { actLink, ...(actValue === undefined ? {} : { actValue }) } : {}), from: fromLabel, ...(undoLink === undefined ? {} : { undoLink }) };
}

/** The refusal of a record of a card page that doesn't carry its card, which names the record. */
export const cardMissingRefusal = (id: string): string => `a record of a card page carries its card under ${CARD_KEY}, and ${id} doesn't carry one`;

/** Returns the card a record carries. Throws where the record doesn't carry one, since a card page states a card for each record. */
export function cardOf(record: Readonly<Record<string, unknown>>): TCardProjection {
	const parsed = CardProjectionSchema.safeParse(record[CARD_KEY]);
	if (!parsed.success) throw new Error(cardMissingRefusal(String(record["@id"])));
	return parsed.data;
}

/** A slot of a card: the field that fills it, the relation the field states as its type declares its label, and what it shows. */
type TSlot = { field: string; relation: string; shown: TCardRef | { text: string; origin?: string } };

/**
 * Returns the slot `field` of `concern`'s type names, or the first slot of `rels` the record holds: a record a card edge reaches,
 * which the caller reads, else a property's text.
 */
function slotOf(
	concern: THypermediaConcern,
	record: Readonly<Record<string, unknown>>,
	card: TCardProjection,
	field: string | undefined,
	rels: readonly string[],
): TSlot | undefined {
	const fields =
		field === undefined
			? rels.flatMap((rel) => [...Object.entries(concern.edges), ...Object.entries(concern.properties)].flatMap(([key, declared]) => (declared.rel === rel ? [key] : [])))
			: [field];
	for (const key of fields) {
		const declared = concern.edges[key]?.label;
		const relation = declared === undefined ? key : declared;
		const reached = card.refs[key]?.[0];
		if (reached !== undefined)
			return {
				field: key,
				relation,
				shown: { address: { persistedAs: reached.persistedAs, id: reached.id }, text: reached.displayLabel, ...(reached.origin === undefined ? {} : { origin: reached.origin }) },
			};
		const text = concern.properties[key] === undefined ? undefined : textOf(record[key]);
		if (text !== undefined) {
			const origin = webOriginOf(text);
			return { field: key, relation, shown: { text, ...(origin === undefined ? {} : { origin }) } };
		}
	}
	return undefined;
}

/** The field of `declared` whose vocabulary term is `term`, or undefined where the type declares none. */
const fieldOfTerm = (declared: Readonly<Record<string, { term: string }>>, term: string): string | undefined => Object.entries(declared).find(([, one]) => one.term === term)?.[0];

/** Returns the EARL outcome of the record at `address`: the value of the field its type declares as `earl:outcome`, or the title of the
 *  record its `earl:result` edge reaches, since a result is titled by its outcome; and undefined where neither states one the caller reads. */
function outcomeOf(concern: THypermediaConcern, record: Readonly<Record<string, unknown>>, card: TCardProjection, address: TIndividualAddress): TCardModel["outcome"] {
	const field = fieldOfTerm(concern.properties, EARL_OUTCOME_PROPERTY);
	if (field !== undefined) return record[field] === undefined ? undefined : { outcome: EarlOutcomeSchema.parse(record[field]), statedBy: address };
	const edge = fieldOfTerm(concern.edges, EARL_RESULT);
	const result = edge === undefined ? undefined : card.refs[edge]?.[0];
	return result === undefined ? undefined : { outcome: EarlOutcomeSchema.parse(result.displayLabel), statedBy: { persistedAs: result.persistedAs, id: result.id } };
}

/** Returns the record that titles a card on the page of the record it reaches through the edge `through`, where the card's type is titled by that very
 *  edge, as a tagging is by its concept: every such card would repeat the page's own title, so the record it targets titles it. Undefined for another
 *  card, and where the caller doesn't read the target. */
function targetTitling(type: ConcernType, card: TCardProjection, through: string | undefined): TCardProjection["refs"][string][number] | undefined {
	if (through === undefined || type.declared.displayLabel !== through) return undefined;
	const target = type.edgeOf(LinkRelations.TARGET.rel);
	return target === undefined ? undefined : card.refs[target]?.[0];
}

/** Returns the card of `record`, a record of `type`, as the page of the record that its edge `through` reaches shows it, where one is stated. */
export function cardModel(record: Readonly<Record<string, unknown>>, type: ConcernType, through?: string): TCardModel {
	const concern = type.declared;
	const card = cardOf(record);
	const slots = cardSlotsOf(concern);
	const { id } = new RecordEntity(() => type, record);
	const actor = slotOf(concern, record, card, slots.actor, CARD_ACTOR_RELS);
	const scope = slotOf(concern, record, card, slots.scope, CARD_SCOPE_RELS);
	const at = validTimeOf(record, concern.validTimeField);
	const updatedField = type.fieldOf(LinkRelations.UPDATED.rel);
	const updated = updatedField === undefined ? undefined : textOf(record[updatedField]);
	// A card's headline is the field its card states, else the field that titles its type (`titledByOf`).
	const headlineField = slots.headline === undefined ? concern.displayLabel : slots.headline;
	const headlineSlot = headlineField === undefined ? undefined : slotOf(concern, record, card, headlineField, []);
	// A name taken from the record's text isn't shown beside the text.
	const repeats = card.body !== undefined && concern.nameFrom !== undefined && headlineField === LinkRelations.NAME.rel;
	const titling = targetTitling(type, card, through);
	const headline = titling !== undefined ? titling.displayLabel : headlineSlot === undefined || repeats ? undefined : headlineSlot.shown.text;
	// C-DECISION: a field whose schema states one value holds it in every record of the type, as a tagging's motivation, so it says nothing of this one.
	const fixed = Object.entries(SchemaPropertiesSchema.parse(concern.jsonSchema).properties).flatMap(([field, stated]) => ("const" in stated ? [field] : []));
	// A field a slot already shows isn't summarized again.
	const shown = new Set([
		...fixed,
		concern.idField,
		concern.validTimeField,
		LinkRelations.ACCESS_LEVEL.rel,
		...[headlineSlot?.field, actor?.field, scope?.field].flatMap((one) => (one === undefined ? [] : [one])),
	]);
	const summary =
		card.body === undefined
			? Object.entries(concern.properties).flatMap(([field, property]) => {
					const value = shown.has(field) || CARD_TIME_RELS.has(property.rel) ? undefined : textOf(record[field]);
					return value === undefined ? [] : [{ field, value, markdown: property.mediaType === MEDIA_TYPE.markdown }];
				})
			: [];
	const threads = threadEdgesOf(concern);
	const links = linksOf(record);
	const address = { persistedAs: concern.label, id };
	const outcome = outcomeOf(concern, record, card, address);
	const counts = talliesOf(concern).flatMap((tally): TCardCount[] => {
		const counted = card.tallies?.[tally.id];
		// A tally a reader adds to stays at 0, so a selected card offers its act; another tally at 0 isn't shown.
		if (counted === undefined || (counted.total === 0 && tally.actLink === undefined)) return [];
		return [
			{
				id: tally.id,
				threads: tally.fromLabel === concern.label && tallyEdgesOf(concern, tally).some((field) => threads.includes(field)),
				label: tally.label,
				...(tally.glyph === undefined ? {} : { glyph: tally.glyph }),
				total: counted.total,
				saturated: counted.saturated === true,
				mine: counted.mineId !== undefined,
				buckets: counted.buckets,
				...(counted.mineId === undefined ? {} : { mineId: counted.mineId }),
				...togglesOf(links, tally),
			},
		];
	});
	return {
		address,
		...(actor === undefined ? {} : { actor: actor.shown }),
		...(scope === undefined ? {} : { scope }),
		access: accessOf(concern, record),
		...(at === undefined ? {} : { time: { iso: at, edited: updated !== undefined && updated !== at } }),
		...(headline === undefined ? {} : { headline }),
		...(titling === undefined ? {} : { headlineOf: { persistedAs: titling.persistedAs, id: titling.id } }),
		...(card.body === undefined ? {} : { body: { text: card.body.text, truncated: card.body.truncated, markdown: card.body.mediaType === MEDIA_TYPE.markdown } }),
		summary: summary.slice(0, MAX_SUMMARY_FIELDS),
		counts,
		threadParents: card.threadParents === undefined ? [] : card.threadParents,
		threadParentsTruncated: card.threadParentsTruncated === true,
		links,
		...(outcome === undefined ? {} : { outcome }),
		stale: stalenessOfRow(record),
		corrected: correctionOfRow(record),
		modelDerived: modelInfluencesOfRow(record),
	};
}

/** The records of one type that reach a record through one of its edges, as the record's column shows them: the type, the edge, the
 *  phrase the edge reads as, how many records there are, the card of each record the read returned, and the title and the form in which
 *  the reached type lists the group, where it states them. */
export type TIncomingGroup = { from: string; edge: string; phrase: string; title?: string; whole?: true; counts: TCounted; cards: TCardModel[] };

/** Returns the group of the records `page` returns, each a record of `type` whose edge `edge` reaches the record the group is of,
 *  or undefined where no record does. A page read as cards states each record's card. */
export function incomingGroupOf(
	{ edge, phrase, title, whole }: Pick<TIncomingGroup, "edge" | "phrase" | "title" | "whole">,
	page: TCounted & { vertices: readonly Readonly<Record<string, unknown>>[] },
	type: ConcernType,
): TIncomingGroup | undefined {
	const counts = CountedSchema.parse(page);
	return counts.total === 0
		? undefined
		: {
				from: type.label,
				edge,
				phrase,
				...(title === undefined ? {} : { title }),
				...(whole === undefined ? {} : { whole }),
				counts,
				cards: page.vertices.map((record) => cardModel(record, type, edge)),
			};
}

/** The records a record generated (`prov:generated`), as its selected row shows them: how many there are, and the card of each record the
 *  read returned, each of the type it states. */
export type TOutcomes = { counts: TCounted; cards: TCardModel[] };

/** Returns the outcomes `page` returns, each record read as a card of the type `typeOf` returns for its `@type`. */
export function outcomesOf(page: TCounted & { vertices: readonly Readonly<Record<string, unknown>>[] }, typeOf: (label: string) => ConcernType): TOutcomes {
	return { counts: CountedSchema.parse(page), cards: page.vertices.map((record) => cardModel(record, typeOf(String(record["@type"])))) };
}
