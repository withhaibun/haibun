/**
 * The slots of a record's card, from the record, its card (`CARD_KEY`) and its type's concern: who made it, where it is posted,
 * its access, its time, its headline, its body's excerpt or a summary of its fields, and its tallies. Each slot reads what the type
 * declares, so a card doesn't take a component's own rule for any type.
 */
import { Access, LinkRelations, type TIncomingTally } from "@haibun/core/lib/domains/resources.js";
import { z } from "zod";
import { CallLinkSchema, talliesOf, threadEdgesOf, type TCallLink, type THypermediaConcern } from "@haibun/core/lib/domains/hypermedia.js";
import { CARD_KEY, CardProjectionSchema, type TCardProjection } from "@haibun/core/lib/steps/domains/card-projection.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/typed-links.js";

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
	/** The record's links that add and remove the caller's record of the tally, and the value its act sends where it doesn't group. */
	act?: { link: TCallLink; value?: string };
	undo?: TCallLink;
};

/** A record's card, slot by slot. */
export type TCardModel = {
	address: TIndividualAddress;
	actor?: TCardRef | { text: string; origin?: string };
	scope?: TCardRef | { text: string };
	access?: typeof Access.private | typeof Access.opened;
	time?: { iso: string; edited: boolean };
	headline?: string;
	body?: { text: string; truncated: boolean };
	summary: Array<{ field: string; value: string }>;
	counts: TCardCount[];
	threadParents: NonNullable<TCardProjection["threadParents"]>;
	threadParentsTruncated: boolean;
	/** The calls the record offers, which a selected card shows. */
	links: Record<string, TCallLink>;
};

/** The rels of the edges and properties that name who made a record, in the order a card's actor slot reads them. */
const ACTOR_RELS: readonly string[] = [LinkRelations.AS_ACTOR.rel, LinkRelations.ATTRIBUTED_TO.rel, LinkRelations.WAS_ATTRIBUTED_TO.rel, LinkRelations.AUTHOR.rel];
/** The rels of the edges and properties that name where a record is posted, in the order a card's scope slot reads them. */
const SCOPE_RELS: readonly string[] = [LinkRelations.AUDIENCE.rel, LinkRelations.CONTEXT.rel];
/** The most fields a card summarizes where its record doesn't hold a body. */
export const MAX_SUMMARY_FIELDS = 2;

/** Returns the origin of a web address, or undefined for a value that isn't one. */
function originOf(value: string): string | undefined {
	if (!URL.canParse(value)) return undefined;
	const url = new URL(value);
	return url.protocol === "https:" || url.protocol === "http:" ? url.origin : undefined;
}

/** Returns the text of a field's value where it holds one, or undefined. */
const textOf = (value: unknown): string | undefined => (typeof value === "string" && value.trim().length > 0 ? value : typeof value === "number" ? String(value) : undefined);

/** Returns the calls a record offers, which its `_links` states, or an empty set where the record doesn't state them. */
function linksOf(record: Readonly<Record<string, unknown>>): Record<string, TCallLink> {
	const stated = record._links;
	return stated === undefined ? {} : z.record(z.string(), CallLinkSchema).parse(stated);
}

/** Returns the link that adds the caller's record of `tally`, with the value it sends, where the record offers it. */
function actOf(links: Readonly<Record<string, TCallLink>>, tally: TIncomingTally): Pick<TCardCount, "act"> {
	const link = tally.actLink === undefined ? undefined : links[tally.actLink];
	return link === undefined ? {} : { act: { link, ...(tally.actValue === undefined ? {} : { value: tally.actValue }) } };
}

/** Returns the link that removes the caller's record of `tally`, where the record offers it. */
function undoOf(links: Readonly<Record<string, TCallLink>>, tally: TIncomingTally): Pick<TCardCount, "undo"> {
	const link = tally.undoLink === undefined ? undefined : links[tally.undoLink];
	return link === undefined ? {} : { undo: link };
}

/** Returns the card a record carries. Throws where the record doesn't carry one, since a card page states a card for each record. */
export function cardOf(record: Readonly<Record<string, unknown>>): TCardProjection {
	const parsed = CardProjectionSchema.safeParse(record[CARD_KEY]);
	if (!parsed.success) throw new Error(`a record of a card page carries its card under ${CARD_KEY}, and ${String(record["@id"])} doesn't carry one`);
	return parsed.data;
}

/** A slot of a card: the field that fills it, and what it shows. */
type TSlot = { field: string; shown: TCardRef | { text: string; origin?: string } };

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
		const reached = card.refs[key]?.[0];
		if (reached !== undefined)
			return {
				field: key,
				shown: { address: { persistedAs: reached.persistedAs, id: reached.id }, text: reached.displayLabel, ...(reached.origin === undefined ? {} : { origin: reached.origin }) },
			};
		const text = concern.properties[key] === undefined ? undefined : textOf(record[key]);
		if (text !== undefined) {
			const origin = originOf(text);
			return { field: key, shown: { text, ...(origin === undefined ? {} : { origin }) } };
		}
	}
	return undefined;
}

/** Returns the card of `record`, a record of `concern`'s type. */
export function cardModel(record: Readonly<Record<string, unknown>>, concern: THypermediaConcern): TCardModel {
	const card = cardOf(record);
	const slots = concern.index?.cardSlots;
	const id = textOf(record[concern.idField]);
	if (id === undefined) throw new Error(`a ${concern.label} record of a card page doesn't state its ${concern.idField}`);
	const actor = slotOf(concern, record, card, slots?.actor, ACTOR_RELS);
	const scope = slotOf(concern, record, card, slots?.scope, SCOPE_RELS);
	const level = record[LinkRelations.ACCESS_LEVEL.rel];
	const at = textOf(record[concern.validTimeField]);
	const updatedField = Object.entries(concern.properties).find(([, property]) => property.rel === LinkRelations.UPDATED.rel)?.[0];
	const updated = updatedField === undefined ? undefined : textOf(record[updatedField]);
	const headlineField = slots?.headline === undefined ? concern.displayLabel : slots.headline;
	const headlineSlot = headlineField === undefined ? undefined : slotOf(concern, record, card, headlineField, []);
	const bodyText = card.body?.text;
	// A headline the body's text opens with, as a type that names a record by its body states it, isn't shown twice.
	const repeats = (headline: string) => bodyText !== undefined && bodyText.trimStart().startsWith(headline.replace(/…$/, "").trim());
	const headline = headlineSlot === undefined || repeats(headlineSlot.shown.text) ? undefined : headlineSlot.shown.text;
	// A field a slot already shows isn't summarized again.
	const shown = new Set([
		concern.idField,
		concern.validTimeField,
		LinkRelations.ACCESS_LEVEL.rel,
		...[headlineField, actor?.field, scope?.field].flatMap((one) => (one === undefined ? [] : [one])),
	]);
	const summary =
		card.body === undefined
			? Object.keys(concern.properties).flatMap((field) => {
					const value = shown.has(field) ? undefined : textOf(record[field]);
					return value === undefined ? [] : [{ field, value }];
				})
			: [];
	const threads = threadEdgesOf(concern);
	const links = linksOf(record);
	const counts = talliesOf(concern).flatMap((tally): TCardCount[] => {
		const counted = card.tallies?.[tally.id];
		// A tally a reader adds to stays at 0, so a selected card offers its act; another tally at 0 isn't shown.
		if (counted === undefined || (counted.total === 0 && tally.actLink === undefined)) return [];
		return [
			{
				id: tally.id,
				threads: tally.fromLabel === concern.label && threads.includes(tally.id),
				label: tally.label,
				...(tally.glyph === undefined ? {} : { glyph: tally.glyph }),
				total: counted.total,
				saturated: counted.saturated === true,
				mine: counted.mineId !== undefined,
				buckets: counted.buckets,
				...(counted.mineId === undefined ? {} : { mineId: counted.mineId }),
				...actOf(links, tally),
				...undoOf(links, tally),
			},
		];
	});
	return {
		address: { persistedAs: concern.label, id },
		...(actor === undefined ? {} : { actor: actor.shown }),
		...(scope === undefined ? {} : { scope: scope.shown }),
		...(level === Access.private || level === Access.opened ? { access: level } : {}),
		...(at === undefined ? {} : { time: { iso: at, edited: updated !== undefined && updated !== at } }),
		...(headline === undefined ? {} : { headline }),
		...(card.body === undefined ? {} : { body: { text: card.body.text, truncated: card.body.truncated } }),
		summary: summary.slice(0, MAX_SUMMARY_FIELDS),
		counts,
		threadParents: card.threadParents === undefined ? [] : card.threadParents,
		threadParentsTruncated: card.threadParentsTruncated === true,
		links,
	};
}
