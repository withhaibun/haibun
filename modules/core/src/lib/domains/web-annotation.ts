/**
 * The Body type and the W3C Web Annotation target types: the forms of a text, the passage an annotation quotes, the selectors that
 * locate a part of a record, and the annotation views a read returns.
 */
import * as z from "zod";
import { itemAt } from "./item-at.js";
import { FragmentSchema } from "./media-fragments.js";
import type { TRecordType } from "../steps/domains/quad-types.js";
import { PersistedVertexSchema } from "./resource-identity.js";
import { NOTE_LABEL, SPECIFIC_RESOURCE_LABEL, TEXT_QUOTE_SELECTOR_LABEL } from "./record-labels.js";
import { LinkRelations } from "./link-relations.js";
import { NOTE_AUTHOR_FIELD } from "./note-domain.js";

/** One form of a Body's text other than the form its `content` holds: its media type and its text. */
export const RepresentationSchema = z.object({ mediaType: z.string(), content: z.string() });
export type TRepresentation = z.infer<typeof RepresentationSchema>;

/** The field of a Body that states the digest of its forms. */
export const BODY_DIGEST = "digest";

/** The field of an anchor that states the digest of its source's Bodies, as its writer read them. */
export const SOURCE_DIGEST = LinkRelations.SOURCE_DIGEST.rel;

/** Why a store refuses the digest an anchor states: the anchor doesn't name the Body the digest is of, names its Body without a digest, or
 *  states the digest of another text than the one the store holds, so its writer reads the Body again. */
export const SOURCE_DIGEST_ISSUE = { unsourced: "unsourced", unstated: "unstated", changed: "changed" } as const;
export type TSourceDigestIssue = (typeof SOURCE_DIGEST_ISSUE)[keyof typeof SOURCE_DIGEST_ISSUE];

/**
 * A Body holds opaque content with a declared media type. Any resource links it through `hasBody`. The format is data
 * on the Body and not metadata on the parent resource's topology, so JSON-LD round-trips and graph queries read
 * mediaType as a triple.
 *
 * A Body's `content` is its text in `mediaType`: the form a reader reads first. `representations`
 * holds each other form of the same text, such as the HTML part of an email whose text is the markdown converted from it.
 * A search indexes the text of every form, and a reader that forwards the text sends its maximal text (`body-text.ts`).
 * A Body without `representations` holds one form. The Body schema has the same constraint as Note: parent nodes supply
 * content fields that the partition step extracts before persistence.
 */
export const BodySchema = PersistedVertexSchema.extend({
	id: z.string(),
	content: z.string(),
	mediaType: z.string(),
	generatedAtTime: z.string(),
	representations: z.array(RepresentationSchema).optional(),
	[BODY_DIGEST]: z.string().describe("The SHA-256 of the Body's forms, which the write that states them stamps."),
});

/**
 * A passage located by quoting it, with a Web Annotation TextQuoteSelector's fields. The text around it optionally
 * disambiguates it. The schema declares the three fields once because a link parse, a step's validation, a persisted
 * selector and the SPA all read them. Separate copies in each place would diverge one field at a time.
 */
export const QuoteAnchorSchema = z.object({
	exact: z.string().describe("The verbatim passage the anchor quotes."),
	prefix: z.string().optional().describe("Verbatim text immediately before the passage, disambiguating a repeated quote."),
	suffix: z.string().optional().describe("Verbatim text immediately after the passage, disambiguating a repeated quote."),
});
export type TQuoteAnchor = z.infer<typeof QuoteAnchorSchema>;

/** A record that links to a passage of another record, as the annotations read returns it: the record as read, its type, the
 *  relation its type declares that reaches the passage, and the passage. A record of a type that states its text in a Body, such as a
 *  Note, adds that text, and a record that links other passages (`linksTo`) adds their quotes. */
const AnnotationViewSchema = z.object({
	type: z.string(),
	id: z.string(),
	rel: z.string(),
	record: z.record(z.string(), z.unknown()),
	body: z.string().optional(),
	...QuoteAnchorSchema.shape,
	specificResourceId: z.string(),
	/** The Body the passage quotes, and the digest of the Body as the passage quoted it, which a view compares with the Body's
	 *  digest: an annotation whose Body changed after it quoted the Body is stale. */
	source: z.string(),
	[SOURCE_DIGEST]: z.string(),
	links: z.array(QuoteAnchorSchema).optional(),
});
export type TAnnotationView = z.infer<typeof AnnotationViewSchema>;

/** The fields of a Note's annotation view besides the Note and the relation: the passage it quotes, its Body, and what else it
 *  holds. */
type TNoteAnnotationFields = Omit<TAnnotationView, "type" | "id" | "rel" | "record"> & Partial<Pick<TAnnotationView, "record">>;

/** Returns a Note's annotation view, the Note `id` targeting the passage the fields state, as a page that holds a Note's quads or
 *  writes one builds it. */
export const noteAnnotation = (id: string, fields: TNoteAnnotationFields): TAnnotationView => ({ type: NOTE_LABEL, id, rel: LinkRelations.TARGET.rel, record: {}, ...fields });

/** Returns the key of an annotation: its record, the relation and the passage, since one record can link to several passages, and to
 *  one passage by several relations. */
export const annotationKey = ({ type, id, rel, specificResourceId }: Pick<TAnnotationView, "type" | "id" | "rel" | "specificResourceId">): string =>
	JSON.stringify([type, id, rel, specificResourceId]);

/** The author an annotation's record names, where it names one, as a Note does. */
export const annotationAuthor = ({ record }: Pick<TAnnotationView, "record">): string | undefined => {
	const author = record[NOTE_AUTHOR_FIELD];
	return typeof author === "string" ? author : undefined;
};

/** One kind of annotation a record holds: the type of the records that link to its passages, the relation, and how many there are,
 *  which a view offers as the kinds it shows. */
const AnnotationKindSchema = z.object({ type: z.string(), rel: z.string(), total: z.number().int().nonnegative() });

/** The domain of the annotations anchored in a record, which the record's view presents with the record. */
export const DOMAIN_ANNOTATIONS = "annotations";
/** The records that link to the passages of a record, how many there are, and each kind among them. */
export const AnnotationListSchema = z.object({ annotations: z.array(AnnotationViewSchema), total: z.number(), kinds: z.array(AnnotationKindSchema) });
export type TAnnotationList = z.infer<typeof AnnotationListSchema>;

/** Returns the list of annotations with their count and each kind among them, a type and its relation, in the order each first
 *  appears. */
export function annotationListOf(annotations: TAnnotationView[]): TAnnotationList {
	const kinds = [...Map.groupBy(annotations, ({ type, rel }) => `${type}\u0000${rel}`).values()].map((ofKind) => {
		const { type, rel } = itemAt(ofKind, 0);
		return { type, rel, total: ofKind.length };
	});
	return { annotations, total: annotations.length, kinds };
}

/** A part of a record: a passage it quotes, or a fragment of its media. */
export const PartSchema = z.union([FragmentSchema, QuoteAnchorSchema]);
export type TPart = z.infer<typeof PartSchema>;

export const TextQuoteSelectorSchema = QuoteAnchorSchema.extend({ ...PersistedVertexSchema.shape, id: z.string(), generatedAtTime: z.string() });

/** A TextQuoteSelector as a store reads it: the passage an anchor quotes. */
export const TextQuoteSelectorRecord = { label: TEXT_QUOTE_SELECTOR_LABEL, schema: TextQuoteSelectorSchema } satisfies TRecordType<z.ZodType>;

export const FragmentSelectorSchema = FragmentSchema.extend({ ...PersistedVertexSchema.shape, id: z.string(), generatedAtTime: z.string() });

/**
 * A SpecificResource is the part of a document an annotation describes (W3C Web Annotation "Specific Resource").
 * oa:hasSource names the whole document and oa:hasSelector names the segment. An annotating Note's oa:hasTarget
 * points at it instead of at the whole document. The document isn't edited, annotations attach from outside, and a view
 * resolves the selector against the document's content when it renders.
 *
 * The model defines it as a proxy for a passage that is serialized inline and never dereferenced, and it doesn't give
 * oa:SpecificResource a title property. Its subject id is a storage artifact and not an identity. It is titled through
 * oa:hasSelector by the passage its selector locates (see `displayLabel` below) unless it carries an rdfs:label.
 */

export const SpecificResourceSchema = PersistedVertexSchema.extend({
	id: z.string(),
	generatedAtTime: z.string(),
	/** `rdfs:label`: the name a reader gave this passage where it was referenced. The W3C model doesn't give a
	 *  SpecificResource a title of its own. Without a label it reads as the bare text it quotes, such as a clause number or
	 *  a fragment, which doesn't state the reason for the citation. RDFS's labelling property is the standard place for that text. */
	label: z.string().optional(),
	[SOURCE_DIGEST]: z.string().describe("The digest of the source's Bodies as the anchor's writer read them, which a store compares with the Bodies it holds."),
});

/** A SpecificResource as a store reads it: the anchor of a passage in a source. */
export const SpecificResourceRecord = { label: SPECIFIC_RESOURCE_LABEL, schema: SpecificResourceSchema } satisfies TRecordType<z.ZodType>;
