/** The annotations of a record, read through the site or through the declared relations of the page's held quads. */
import type { z } from "zod";
import {
	AnnotationListSchema,
	BODY_LABEL,
	LinkRelations,
	SOURCE_DIGEST,
	SPECIFIC_RESOURCE_LABEL,
	TEXT_QUOTE_SELECTOR_LABEL,
	type TAnnotationView,
	type TQuoteAnchor,
} from "@haibun/core/lib/domains/resources.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import type { TQuad, TQuadPattern } from "@haibun/core/lib/quad-types.js";
import { recordKey } from "@haibun/core/lib/records/domains/unit.js";
import { bySubject, edgeOf, literalOf } from "../derivations/annotations.js";
import type { TCallOutcome } from "./call-step.js";

/** What an annotation read uses: a call of actuality's step, and the graph the page holds. */
export type TAnnotationScope = {
	call: <S extends z.ZodType>(step: string, params: Record<string, unknown>, why: string, schema: S) => Promise<TCallOutcome<z.output<S>>>;
	quads: (pattern: TQuadPattern) => Promise<TQuad[]>;
	declaresRelation: (label: string, rel: string) => boolean;
	properties: (label: string) => Readonly<Record<string, string>> | undefined;
};

/** The step that returns the annotations anchored in a record. */
const ANNOTATIONS_STEP = "annotations";

/** The message for a passage whose annotations exceed the page's bound, which names the passage, its count and the bound. */
export const pastPageLimitRefusal = (passage: string, count: number, limit: number): string => `the passage ${passage} has ${count} annotations, past the ${limit} limit`;

/** Returns the annotations anchored in the record `label` and `id` name, as the site's annotations step returns them, or the refusal. */
export async function annotationsOnSite(scope: TAnnotationScope, label: string, id: string): Promise<TCallOutcome<TAnnotationView[]>> {
	const read = await scope.call(ANNOTATIONS_STEP, { label, id }, `the annotations anchored in ${label}:${id}`, AnnotationListSchema);
	return read.ok ? { ok: true, value: read.value.annotations } : read;
}

type TBySubject = Map<string, TQuad[]>;

export async function annotationsHeld(scope: TAnnotationScope, sources: ReadonlySet<string>): Promise<TAnnotationView[]> {
	const held = async (namedGraph: string): Promise<TBySubject> => bySubject(await scope.quads({ namedGraph }));
	const [resources, selectors, bodies] = await Promise.all([held(SPECIFIC_RESOURCE_LABEL), held(TEXT_QUOTE_SELECTOR_LABEL), held(BODY_LABEL)]);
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
	const records = new Map<string, Promise<TQuad[]>>();
	for (const [resourceId, quads] of resources) {
		const source = String(edgeOf(quads, LinkRelations.HAS_SOURCE.rel));
		const quote = sources.has(source) ? quoteOf(resourceId) : undefined;
		if (quote === undefined) continue;
		const sourceDigest = literalOf(quads, SOURCE_DIGEST);
		if (sourceDigest === undefined) throw new Error(`the passage ${resourceId} the page holds doesn't state the digest of the Body it quotes`);
		const incoming = (await scope.quads({ object: resourceId })).filter((q) => q.objectType === SPECIFIC_RESOURCE_LABEL && scope.declaresRelation(q.namedGraph, q.predicate));
		if (incoming.length > MAX_PAGE_ROWS) throw new Error(pastPageLimitRefusal(resourceId, incoming.length, MAX_PAGE_ROWS));
		for (const { namedGraph: type, subject: id, predicate: rel } of incoming) {
			const key = recordKey({ label: type, id });
			let reading = records.get(key);
			if (reading === undefined) {
				reading = scope.quads({ namedGraph: type, subject: id });
				records.set(key, reading);
			}
			const recordQuads = await reading;
			const properties = scope.properties(type);
			if (properties === undefined) throw new Error(`the annotation ${type}:${id} doesn't have a type declaration in the held catalog`);
			const mappings = Object.entries(properties);
			const record = Object.fromEntries(
				mappings.flatMap(([field, relation]) => {
					const named = recordQuads.find((q) => q.objectType === undefined && q.predicate === field);
					const quad =
						named === undefined && mappings.filter(([, rel]) => rel === relation).length === 1
							? recordQuads.find((q) => q.objectType === undefined && q.predicate === relation)
							: named;
					return quad === undefined ? [] : [[field, quad.object]];
				}),
			);
			const body = bodyOf(bodies, recordQuads);
			const links = recordQuads
				.filter((q) => q.predicate === LinkRelations.LINKS_TO.rel && q.objectType !== undefined)
				.flatMap((q) => [quoteOf(String(q.object))].filter((linked) => linked !== undefined));
			out.push({
				type,
				id,
				rel,
				record,
				specificResourceId: resourceId,
				source,
				sourceDigest,
				...quote,
				...(body === undefined ? {} : { body }),
				...(links.length === 0 ? {} : { links }),
			});
		}
	}
	return out;
}

function bodyOf(bodies: TBySubject, quads: TQuad[]): string | undefined {
	const body = bodies.get(String(edgeOf(quads, LinkRelations.HAS_BODY.rel)));
	return body === undefined ? undefined : literalOf(body, LinkRelations.CONTENT.rel);
}
