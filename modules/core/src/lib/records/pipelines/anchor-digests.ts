/**
 * The Body an anchor names and the digest of its forms. An anchor is a record of a type that declares `hasSource`: the anchor of a
 * passage it quotes, or a draft of its text. An anchor's writer states the digest of the Body as it read it, and a store's write
 * compares it with the Body the store holds, so an anchor is written on the text its writer read, and an edit of the Body leaves an
 * anchor into its earlier text stale.
 */
import {
	BODY_DIGEST,
	BODY_LABEL,
	BodySchema,
	LinkRelations,
	SOURCE_DIGEST,
	SOURCE_DIGEST_ISSUE,
	type TAnchorSource,
	type TPart as TQuotedPart,
	type TQuotedBody,
	type TSourceDigestIssue,
	AccessQuery,
} from "../../domains/resources.js";
import { heldBodyDigest } from "../../domains/body-digest.js";
import { isFragment } from "../../domains/media-fragments.js";
import { fieldRefusal, type RefusalError } from "../../domains/refusal-terms.js";
import { locateQuoteOffsets } from "../../domains/quote-anchor.js";
import { copiesRecords } from "../domains/engine-writes.js";
import type { TRecordName } from "../domains/unit.js";
import { formsOfBody } from "../derivations/bodies.js";
import type { TPartDeclaration } from "../derivations/edge-declarations.js";
import { maximalText } from "../derivations/body-text.js";
import type { TStatedPart, TStatedUnit } from "../derivations/unit-parts.js";
import { refusalError } from "../../transport/domains/rpc-wire.js";
import { bodyIn, unitBodiesOf } from "./body-reads.js";
import type { TRecordReader } from "./record-reads.js";

/** What a writer reads of a Body it quotes: its id, the digest of its forms, and their text. */
const HeldBodySchema = BodySchema.pick({ id: true, content: true, mediaType: true, representations: true, [BODY_DIGEST]: true });
/** Returns the Body `body` that `record` holds as a writer quotes it, and the body's fields as its text. Throws where the Body doesn't
 *  state its digest or its text. */
function heldBodyOf(record: TRecordName, body: unknown) {
	const parsed = HeldBodySchema.safeParse(body);
	if (!parsed.success) throw new Error(`a Body of the ${record.label} "${record.id}" is missing its text or its digest: ${parsed.error.message}`);
	const quoted: TQuotedBody = { id: parsed.data.id, digest: parsed.data[BODY_DIGEST], forms: formsOfBody(parsed.data).map(({ content }) => content) };
	return { quoted, text: parsed.data };
}

/** Returns the Bodies the store holds of `record`, or the Body `record` is, as a writer quotes them. */
export async function quotedBodiesOf(store: TRecordReader, record: TRecordName): Promise<TQuotedBody[]> {
	return (await unitBodiesOf(store, record.label, record.id, AccessQuery.all)).map((body) => heldBodyOf(record, body).quoted);
}

/** Returns the first Body of `record` that holds a form in the order of `mediaTypes`, as a writer quotes it, with its maximal text
 *  (`maximalText`), which a reader of the record's text reads, or undefined where the record doesn't hold one. One read gives both,
 *  so the text read is the text the Body's digest states. */
export async function quotedTextIn(store: TRecordReader, record: TRecordName, mediaTypes: readonly string[]): Promise<{ quoted: TQuotedBody; text: string } | undefined> {
	const body = bodyIn(await unitBodiesOf(store, record.label, record.id, AccessQuery.all), mediaTypes);
	if (body === undefined) return undefined;
	const { quoted, text } = heldBodyOf(record, body);
	return { quoted, text: maximalText(text) };
}

/** The refusal of a passage that `count` Bodies of `record` state, where an anchor must quote exactly one. */
export const passageFoundInBodiesRefusal = (part: TQuotedPart, count: number, record: TRecordName): string =>
	`the passage ${JSON.stringify(part)} was found in ${count} Bodies of the ${record.label} "${record.id}", and an anchor must quote exactly one Body. Quote the passage with enough of the words around it to match one Body.`;

/** Returns the one Body of `bodies`, which `record` holds, that a part of it names: the Body whose text locates a quote, or the
 *  record's one Body for a fragment of its media. Throws where the part names several of them, or a Body the record doesn't hold. */
export function bodyQuoting(record: TRecordName, bodies: readonly TQuotedBody[], part: TQuotedPart): TAnchorSource {
	const named = isFragment(part) ? bodies : bodies.filter(({ forms }) => forms.some((text) => locateQuoteOffsets(text, part.exact, part.prefix, part.suffix) !== null));
	const [body, ...others] = named;
	if (body === undefined || others.length > 0) throw new Error(passageFoundInBodiesRefusal(part, named.length, record));
	return { id: body.id, digest: body.digest };
}

/** Returns the Body of `bodies`, those `record` holds, whose text a part of the record quotes. A writer that showed a Body states it as
 *  `quoted`, with the digest of the Body as it showed it, which the store compares with the Body it holds as the anchor is written. */
export function anchorSourceOf(record: TRecordName, bodies: readonly TQuotedBody[], part: TQuotedPart, quoted?: TAnchorSource): TAnchorSource {
	if (quoted === undefined) return bodyQuoting(record, bodies, part);
	bodyQuoting(
		record,
		bodies.filter(({ id }) => id === quoted.id),
		part,
	);
	return quoted;
}

/** Returns the digest of the Body `bodyId` the store holds, or undefined where it doesn't hold the Body. */
export async function heldDigestIn(store: TRecordReader, bodyId: string): Promise<string | undefined> {
	const [body] = await unitBodiesOf(store, BODY_LABEL, bodyId, AccessQuery.all);
	return body === undefined ? undefined : heldBodyDigest(bodyId, body);
}

/** An anchor a unit writes with its source or its digest: the anchor's part, and the record its `hasSource` edge names, where the part
 *  states the edge. */
export type TAnchorWrite = { readonly part: TStatedPart; readonly source: TRecordName | undefined };

/** Returns each anchor `unit` writes with its source or its digest. A store whose write applies a unit without an await reads the
 *  Bodies of the anchors only where the unit writes one. */
export const anchorWrites = (unit: Pick<TStatedUnit, "parts">, declarationOf: (label: string) => TPartDeclaration | undefined): TAnchorWrite[] =>
	unit.parts.flatMap((part) => {
		if (declarationOf(part.label)?.edges[LinkRelations.HAS_SOURCE.rel] === undefined) return [];
		const source = part.edges.find(({ rel }) => rel === LinkRelations.HAS_SOURCE.rel);
		return source === undefined && part.fields[SOURCE_DIGEST] === undefined ? [] : [{ part, source }];
	});

/** The refusal of an anchor whose write states a digest without the source the digest is compared with. */
export const anchorDigestWithoutSourceRefusal = ({ label, id }: TRecordName): string =>
	`the write of the ${label} "${id}" includes a digest but not the Body it is the digest of. Include the source whenever the digest is included.`;

/** The refusal of an anchor that is written on a version of a Body the store doesn't hold at the digest the anchor states. */
export const anchorStaleBodyRefusal = ({ label, id }: TRecordName, bodyId: string): string =>
	`the ${label} "${id}" is written on a version of the Body "${bodyId}" that doesn't match the store: the Body was edited after it was read, or it can't be read. Read the Body again, and write from its current text.`;

/** Returns the refusal of the digest an anchor states, for the issue it has. */
const digestRefusal = (issue: TSourceDigestIssue, said: string): RefusalError => refusalError(fieldRefusal(SOURCE_DIGEST, issue), said);

/** Refuses each anchor `unit` writes whose source isn't a Body, whose source's digest differs from the Body's, or that is written
 *  without its source or without that digest: an anchor's source and digest are written together, so a write can't state a digest
 *  the check doesn't compare. A source the store doesn't hold is refused as an edited one is. A Body the unit writes states its digest in the unit, as its write stamped it, and each other Body is
 *  read once, through `digestOf`, from the store that writes the unit. A copy of an anchor that another store of this instance holds is on the text its writer read there, so only what it states is checked. */
export async function assertAnchorsCurrent(unit: TStatedUnit, anchors: readonly TAnchorWrite[], digestOf: (source: TRecordName) => Promise<string | undefined>): Promise<void> {
	const sourced = anchors.map(({ part, source }) => {
		if (source === undefined) throw digestRefusal(SOURCE_DIGEST_ISSUE.unsourced, anchorDigestWithoutSourceRefusal(part));
		if (source.label !== BODY_LABEL)
			throw new Error(`the ${part.label} "${part.id}" gives the ${source.label} "${source.id}" as its source. Its source must be the Body whose text it is written on.`);
		return { part, source };
	});
	const copied = copiesRecords();
	const written = new Map(
		unit.parts.flatMap(({ label, id, fields }) => (label === BODY_LABEL && fields[BODY_DIGEST] !== undefined ? [[id, heldBodyDigest(id, fields)] as const] : [])),
	);
	const unread = [...new Map(sourced.map(({ source }) => [source.id, source] as const)).values()].filter(({ id }) => !copied && !written.has(id));
	const held = new Map([...written, ...(await Promise.all(unread.map(async (source) => [source.id, await digestOf(source)] as const)))]);
	for (const { part, source } of sourced) {
		const stated = part.fields[SOURCE_DIGEST];
		if (typeof stated !== "string")
			throw digestRefusal(
				SOURCE_DIGEST_ISSUE.unstated,
				`the write of the ${part.label} "${part.id}" into the Body "${source.id}" doesn't include the Body's digest. Include the digest the Body had when its text was read.`,
			);
		// A Body the store doesn't hold and a Body edited after its writer read it are refused alike, so a refusal is the same for a writer
		// whether a Body it can't read exists or not.
		if (!copied && stated !== held.get(source.id)) throw digestRefusal(SOURCE_DIGEST_ISSUE.changed, anchorStaleBodyRefusal(part, source.id));
	}
}
