/**
 * The notes anchored in a record (`page/derivations/annotations.ts`): what the site's annotations step returns, or, for a
 * page that carries a record of actuality, the reverse walk over the quads the page holds.
 */
import type { z } from "zod";
import {
	AnnotationListSchema,
	BODY_LABEL,
	NOTE_LABEL,
	NOTE_AUTHOR_FIELD,
	noteAnnotation,
	LinkRelations,
	SOURCE_DIGEST,
	SPECIFIC_RESOURCE_LABEL,
	TEXT_QUOTE_SELECTOR_LABEL,
	type TAnnotationView,
	type TQuoteAnchor,
} from "@haibun/core/lib/domains/resources.js";
import type { TQuad, TQuadPattern } from "@haibun/core/lib/quad-types.js";
import { bySubject, edgeOf, literalOf } from "../derivations/annotations.js";
import type { TCallOutcome } from "./call-step.js";

/** What a read of the notes reads: a call of a step of actuality, and the quads the page holds that match a pattern. */
export type TAnnotationScope = {
	call: <S extends z.ZodType>(step: string, params: Record<string, unknown>, why: string, schema: S) => Promise<TCallOutcome<z.output<S>>>;
	quads: (pattern: TQuadPattern) => Promise<TQuad[]>;
};

/** The step that returns the notes anchored in a record. */
const ANNOTATIONS_STEP = "annotations";

/** Returns the notes anchored in the record `label` and `id` name, as the site's annotations step returns them, or the refusal. */
export async function annotationsOnSite(scope: TAnnotationScope, label: string, id: string): Promise<TCallOutcome<TAnnotationView[]>> {
	const read = await scope.call(ANNOTATIONS_STEP, { label, id }, `the notes anchored in ${label}:${id}`, AnnotationListSchema);
	return read.ok ? { ok: true, value: read.value.annotations } : read;
}

/** The quads of each subject of one type the page holds, by the subject. */
type TBySubject = Map<string, TQuad[]>;

/** Returns the notes anchored in the Bodies `sources` names, a record's, from the quads the page holds, with one read of each type a
 *  note holds: each SpecificResource whose source is one of the Bodies, its selector, and each Note that targets it, with its
 *  body. */
export async function annotationsHeld(scope: TAnnotationScope, sources: ReadonlySet<string>): Promise<TAnnotationView[]> {
	const held = async (namedGraph: string): Promise<TBySubject> => bySubject(await scope.quads({ namedGraph }));
	const [resources, selectors, notes, bodies] = await Promise.all([held(SPECIFIC_RESOURCE_LABEL), held(TEXT_QUOTE_SELECTOR_LABEL), held(NOTE_LABEL), held(BODY_LABEL)]);
	const quoteOf = (resourceId: string): TQuoteAnchor | undefined => {
		const resource = resources.get(resourceId);
		const selector = resource === undefined ? undefined : selectors.get(String(edgeOf(resource, LinkRelations.HAS_SELECTOR.rel)));
		const exact = selector === undefined ? undefined : literalOf(selector, LinkRelations.EXACT.rel);
		if (selector === undefined || exact === undefined) return undefined;
		const prefix = literalOf(selector, LinkRelations.PREFIX.rel);
		const suffix = literalOf(selector, LinkRelations.SUFFIX.rel);
		return { exact, ...(prefix !== undefined ? { prefix } : {}), ...(suffix !== undefined ? { suffix } : {}) };
	};
	const out: TAnnotationView[] = [];
	for (const [resourceId, quads] of resources) {
		const source = String(edgeOf(quads, LinkRelations.HAS_SOURCE.rel));
		const quote = sources.has(source) ? quoteOf(resourceId) : undefined;
		if (quote === undefined) continue;
		const sourceDigest = literalOf(quads, SOURCE_DIGEST);
		if (sourceDigest === undefined) throw new Error(`the passage ${resourceId} the page holds doesn't state the digest of the Body it quotes`);
		for (const [noteId, noteQuads] of notes) {
			if (edgeOf(noteQuads, LinkRelations.TARGET.rel) !== resourceId) continue;
			const links = noteQuads
				.filter((q) => q.predicate === LinkRelations.LINKS_TO.rel && q.objectType !== undefined)
				.flatMap((q) => [quoteOf(String(q.object))].filter((linked) => linked !== undefined));
			const author = literalOf(noteQuads, LinkRelations.ATTRIBUTED_TO.rel);
			const generatedAtTime = literalOf(noteQuads, LinkRelations.GENERATED_AT_TIME.rel);
			const body = bodyOf(bodies, noteQuads);
			out.push(
				noteAnnotation(noteId, {
					record: { ...(author !== undefined ? { [NOTE_AUTHOR_FIELD]: author } : {}), ...(generatedAtTime !== undefined ? { generatedAtTime } : {}) },
					specificResourceId: resourceId,
					source,
					sourceDigest,
					...quote,
					...(body !== undefined ? { body } : {}),
					...(links.length > 0 ? { links } : {}),
				}),
			);
		}
	}
	return out;
}

/** Returns the markdown body of a Note: the content of the Body its `hasBody` edge reaches. */
function bodyOf(bodies: TBySubject, noteQuads: TQuad[]): string | undefined {
	const body = bodies.get(String(edgeOf(noteQuads, LinkRelations.HAS_BODY.rel)));
	return body === undefined ? undefined : literalOf(body, LinkRelations.CONTENT.rel);
}
