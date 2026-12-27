/**
 * A Body's forms and the readings of them a reader opens. The content fields of one kind are the forms of one Body. The
 * Body's text is the form `BODY_PREFERENCE` orders first among those a write holds, and its other forms are its
 * representations.
 */
import { referencedName, type TRecordName } from "../domains/unit.js";
import { canonicalJson, contentHash } from "../../domains/content-address.js";
import { idFromRecord } from "./record-id.js";
import * as z from "zod";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { BODY_LABEL, HAS_BODY_EDGE, contentFieldsOf, type TContentField, type TPropertyDef, type TRepresentation } from "../../domains/resources.js";
import { unwrapToObject } from "../../domains/zod-unwrap.js";
import { BodyTextSchema, LinkedBodySchema, type TBodyText, type TLinkedBody } from "../domains/body.js";

/**
 * The order of preference among the forms of one text. Markdown comes first because it carries the structure without the
 * markup. Plain text comes next and the markup last. A Body's text is the first of them it holds, and a reader shown a
 * record reads its preferred reading first.
 */
export const BODY_PREFERENCE: readonly string[] = [MEDIA_TYPE.markdown, MEDIA_TYPE.plain, MEDIA_TYPE.html];

/** The kind of the content fields that don't state one: they hold the forms of the record's one Body. */
export const DEFAULT_BODY_KIND = "default";

/** A content field that holds one form of a Body: the field and the media type of its form. */
export type TBodyForm = { field: string; mediaType: string };

/** The refusal of a Body with no content field holding text. */
export const bodyNoTextRefusal = (of: string): string => `${of} has no text in any media type. A Body needs at least one content field with text.`;
/** The refusal of a Body that holds two texts in the same media type. */
export const bodyTwoTextsRefusal = (of: string, mediaTypes: readonly string[]): string =>
	`${of} has two texts in the same media type (${mediaTypes.join(", ")}). Declare each text with a kind of its own.`;
/** The refusal of a Body of several forms where BODY_PREFERENCE doesn't order every form, naming the forms it doesn't rank. */
export const bodyUnrankedRefusal = (of: string, mediaTypes: readonly string[], unordered: readonly string[]): string =>
	`${of} has texts in the media types ${mediaTypes.join(", ")}, and BODY_PREFERENCE doesn't rank ${unordered.join(", ")}, so the main text can't be chosen. Declare each of those texts with a kind of its own.`;
/**
 * Returns the media type of the form a Body's text is: the first of `BODY_PREFERENCE` among `mediaTypes`, or the one media
 * type of a Body of one form. `of` names the Body in a refusal. Throws where `mediaTypes` is empty or names one media type
 * twice, and where a Body of several forms holds a form `BODY_PREFERENCE` doesn't order.
 */
export function preferredMediaType(mediaTypes: readonly string[], of: string): string {
	const [only, ...others] = mediaTypes;
	if (only === undefined) throw new Error(bodyNoTextRefusal(of));
	if (new Set(mediaTypes).size !== mediaTypes.length) throw new Error(bodyTwoTextsRefusal(of, mediaTypes));
	if (others.length === 0) return only;
	const unordered = mediaTypes.filter((mediaType) => !BODY_PREFERENCE.includes(mediaType));
	const preferred = BODY_PREFERENCE.find((mediaType) => mediaTypes.includes(mediaType));
	if (unordered.length > 0 || preferred === undefined) throw new Error(bodyUnrankedRefusal(of, mediaTypes, unordered));
	return preferred;
}

/** Returns the id of the Body that holds the content of `kind` of the record `owner`. A record has one Body of each kind, so the id doesn't change with the forms that a write holds or a type
 *  declares. */
export const bodyIdOf = (owner: TRecordName, kind: string): string => idFromRecord(BODY_LABEL, owner, kind);

/** Returns the id that `part`, a record the record `owner` owns, has once `owner` is named `id`: the one made from that name where its id was made from the earlier one, as a Body of one of
 *  `kinds` or as the one record of its type that `owner` owns, and otherwise the id it has. */
export function partIdOf(part: TRecordName, owner: TRecordName, id: string, kinds: readonly string[]): string {
	const apart = [[], ...kinds.map((kind) => [kind])].find((each) => idFromRecord(part.label, owner, ...each) === part.id);
	return apart === undefined ? part.id : idFromRecord(part.label, { label: owner.label, id }, ...apart);
}

/**
 * Returns each Body a type's properties declare, by its kind, with the content field of each of its forms. Throws where a
 * kind's forms don't let `preferredMediaType` choose its text, so a type that declares them is refused where its declaration
 * is read.
 */
export function bodyKindsOf(label: string, properties: Readonly<Record<string, TPropertyDef>>): Map<string, TBodyForm[]> {
	return formsByKind(label, contentFieldsOf(properties));
}

/** Returns each Body a type's content fields hold, by its kind, with the content field of each of its forms. A field that doesn't
 *  state its kind is a form of the default Body. Throws where a kind's forms don't let `preferredMediaType` choose its text. */
export function formsByKind(label: string, fields: readonly TContentField[]): Map<string, TBodyForm[]> {
	const kinds = Map.groupBy(fields, ({ kind }) => (kind === undefined ? DEFAULT_BODY_KIND : kind));
	const forms = new Map([...kinds].map(([kind, held]) => [kind, held.map(({ field, mediaType }) => ({ field, mediaType }))]));
	for (const [kind, held] of forms)
		preferredMediaType(
			held.map(({ mediaType }) => mediaType),
			`${label}'s Body "${kind}"`,
		);
	return forms;
}

/** Returns the Body that holds `forms`: its text is the form `preferredMediaType` chooses, and each other form is a
 *  representation. `of` names the Body in a refusal. */
export function bodyOfForms(forms: readonly TRepresentation[], of: string): TBodyText {
	const mediaType = preferredMediaType(
		forms.map((form) => form.mediaType),
		of,
	);
	const text = forms.find((form) => form.mediaType === mediaType);
	if (text === undefined) throw new Error(`${of} has no text in its preferred media type ${mediaType}`);
	const representations = forms.filter((form) => form !== text);
	return representations.length === 0 ? { mediaType, content: text.content } : { mediaType, content: text.content, representations };
}

/** Returns the digest of a Body's forms: the SHA-256 of their canonical JSON, in the order of their media types, so an edit to any
 *  form changes it, and the order in which a write states the forms leaves it as it is. */
export const bodyDigestOf = ({ mediaType, content, representations }: TBodyText): string =>
	contentHash(canonicalJson([{ mediaType, content }, ...(representations === undefined ? [] : representations)].sort((a, b) => a.mediaType.localeCompare(b.mediaType))));

/** Returns the forms a Body's fields hold: its text, then each representation. */
export const formsOfBody = (fields: Readonly<Record<string, unknown>>): TRepresentation[] => {
	const { mediaType, content, representations } = BodyTextSchema.parse(fields);
	return [{ mediaType, content }, ...(representations === undefined ? [] : representations)];
};

/** Returns the fields that a write of a Body states over the forms `held` that the store holds: each form the write states, and each
 *  held form in another media type. A write of one form of a Body of several then keeps the others. `of` names the Body in a
 *  refusal. */
export function keptBodyFields(stated: Readonly<Record<string, unknown>>, held: readonly TRepresentation[], of: string): Readonly<Record<string, unknown>> {
	if (stated.content === undefined) return stated;
	const forms = formsOfBody(stated);
	const kept = held.filter((form) => !forms.some(({ mediaType }) => mediaType === form.mediaType));
	return kept.length === 0 ? stated : { ...stated, ...bodyOfForms([...forms, ...kept], of) };
}

/** One form of a Body, with its text where the record carries it. */
type TLinkedForm = { mediaType: string; content?: string };

/** Returns each form of a Body: its text, then each representation. A Body without representations holds one form. */
const formsOf = (body: TLinkedBody): TLinkedForm[] => [{ mediaType: body.mediaType, content: body.content }, ...(body.representations === undefined ? [] : body.representations)];

/** Returns the text of a Body's form in the first of `mediaTypes` it holds, or undefined where the Body doesn't carry the
 *  text of one of them. */
export function formIn(body: TLinkedBody, mediaTypes: readonly string[]): string | undefined {
	const forms = formsOf(body);
	return mediaTypes.map((mediaType) => forms.find((form) => form.mediaType === mediaType)?.content).find((content) => content !== undefined);
}

/** One form of one Body as a reader opens it: the key that names it, its Body's id, its media type, its text where the record
 *  carries it, and its Body's digest where the Body is stored. */
export type TReading = { key: string; body: string; media: string; text?: string; digest?: string };

/** Returns the key of the form of the Body `body` in `media`. A record holds one form of a Body in each media type. */
export const readingKey = (body: string, media: string): string => `${body} ${media}`;

/** Returns the bodies a record read embeds through `hasBody`. A reference names a body the read didn't embed, so it isn't one of
 *  them. Throws for a body that doesn't state its id and media type. */
export function linkedBodiesOf(record: Record<string, unknown>): TLinkedBody[] {
	const linked = record[HAS_BODY_EDGE];
	if (linked === undefined) return [];
	return z.array(LinkedBodySchema).parse([linked].flat().filter((body) => referencedName(body) === undefined));
}

/** Returns the Bodies of a `label` record: each Body it links, or the record itself where it is a Body. */
export const bodiesOfRecord = (label: string | undefined, record: Record<string, unknown>): TLinkedBody[] =>
	label === BODY_LABEL ? [LinkedBodySchema.parse(record)] : linkedBodiesOf(record);

/** Returns each form of each body a `label` record links, as a reader opens it, or each form of a Body record itself, as a passage
 *  of the Body opens in the Body's own view. Throws for a body that doesn't state its id and media type. */
export function readingsOf(label: string | undefined, record: Record<string, unknown>): TReading[] {
	return bodiesOfRecord(label, record).flatMap((body) =>
		formsOf(body).map(({ mediaType, content }) => ({
			key: readingKey(body.id, mediaType),
			body: body.id,
			media: mediaType,
			...(content === undefined ? {} : { text: content }),
			...(body.digest === undefined ? {} : { digest: body.digest }),
		})),
	);
}

/** Returns the reading a reader reads first: the first media type of `BODY_PREFERENCE` among the readings with text to
 *  show, or the first such reading where `BODY_PREFERENCE` doesn't order the media type of any. */
export function preferredReading<T extends { media: string; text?: string }>(readings: readonly T[]): T | undefined {
	const usable = readings.filter((reading) => reading.text !== "");
	for (const media of BODY_PREFERENCE) {
		const hit = usable.find((reading) => reading.media === media);
		if (hit !== undefined) return hit;
	}
	return usable[0];
}

/** The schema of each type's stored fields, by its type's schema, built once. */
const STORED_FIELDS = new WeakMap<z.ZodType, z.ZodType>();

/** Returns the schema of a record's stored fields: its type's schema without the content fields its Bodies hold, since a store
 *  writes each content field as a form of a Body the record owns. A rule of the type over several fields holds of the stored ones, so it names no content field.
 *  A type without content fields stores its schema's fields. `label` names the type in a refusal. Throws where the schema doesn't state its fields as an object. */
export function storedFieldsOf(schema: z.ZodType, contents: readonly TContentField[] | undefined, label: string): z.ZodType {
	if (contents === undefined || contents.length === 0) return schema;
	const known = STORED_FIELDS.get(schema);
	if (known !== undefined) return known;
	const object = unwrapToObject(schema);
	if (object === null) throw new Error(`${label}'s schema isn't an object schema, so the fields of its records can't be determined. Declare the schema as an object.`);
	// A clone keeps the object's handling of a field it doesn't declare, as a strict schema refuses one, and its rules over several fields, which `omit` refuses.
	const held = new Set(contents.map(({ field }) => field));
	const stored = object.clone({ ...object.def, shape: Object.fromEntries(Object.entries(object.shape).filter(([field]) => !held.has(field))) });
	STORED_FIELDS.set(schema, stored);
	return stored;
}
