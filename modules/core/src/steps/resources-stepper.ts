/**
 * ResourcesStepper implements generic graph-resource steps.
 *
 * It implements `comment on …` and the `annotate …` steps over any graph resource, and the `get annotations for …` read.
 * The `annotate …` steps quote a passage or link one passage to another, and `annotate note …` states a passage with its context.
 * records/pipelines/discourse-writes.ts implements the writes (createComment, writeAnnotation), so other callers reuse them with any store.
 *
 * It also implements the reads of what a text states. It reads a feature's prose as facts, checks that every cited
 * passage still resolves, and reads the statements made with a predicate.
 */
import { RDF_STATEMENT } from "../lib/domains/vocabularies.js";
import { listOf } from "../lib/domains/lists.js";
import { CountedFields, counted, MAX_PAGE_ROWS } from "../lib/domains/hypermedia.js";
import { itemAt } from "../lib/domains/item-at.js";
import { z } from "zod";
import { AStepper, IHasCycles, IStepperCycles, type TBeforeStep, declareSteps } from "../lib/steps/domains/stepper.js";
import { actionNotOK, actionOKWithProducts } from "../lib/domains/util.js";
import { requirePrincipal } from "../lib/pipelines/principal.js";
import {
	COMMENT_LABEL,
	FRAGMENT_SELECTOR_LABEL,
	READING_LABEL,
	SEQ_PATH_LABEL,
	DOMAIN_PERSISTED_TYPE,
	LinkRelations,
	SPECIFIC_RESOURCE_LABEL,
	TEXT_QUOTE_SELECTOR_LABEL,
	ANNOTATION_NOTE_DOMAIN,
	commentDomainDefinition,
	conversationRoot,
	assertCommentGrounded,
	TextQuoteSelectorSchema,
	AnnotationListSchema,
	type TQuoteAnchor,
	Access,
	BODY_LABEL,
	SOURCE_DIGEST,
	type TQuotedBody,
} from "../lib/domains/resources.js";
import { ANCHOR_STATE, anchorStateOf, locateQuoteOffsets } from "../lib/domains/quote-anchor.js";
import { quotedBodiesOf } from "../lib/records/pipelines/anchor-digests.js";
import {
	annotationNoteDomainDefinition,
	bodyDomainDefinition,
	revisionDomainDefinition,
	readingDomainDefinition,
	principalDomainDefinition,
	sceneDomainDefinition,
	specificResourceDomainDefinition,
	textQuoteSelectorDomainDefinition,
	fragmentSelectorDomainDefinition,
} from "../lib/domains/resource-domains.js";
import { MEDIA_TYPE } from "../lib/domains/media-types.js";
import { readUpTo } from "../lib/records/pipelines/record-reads.js";
import { bodiesByMediaType, unitBodiesOf } from "../lib/records/pipelines/body-reads.js";
import { createComment, readProseLinks, writeAnnotation } from "../lib/records/pipelines/discourse-writes.js";
import { DOMAIN_LINK_REL, DOMAIN_RECORD_ID, DOMAIN_TEXT, linkVocabularyFor } from "../lib/domains/domains.js";
import { actualityFeatureOf, formatRecordName } from "../lib/actuality/domains/seq-path.js";
import { stepRecordWriting } from "../lib/actuality/domains/step-in-flight.js";
import { logMessageDomainDefinition } from "../lib/domains/log-message.js";
import { runArtifactDomainDefinition } from "../lib/domains/run-artifact.js";
import { statementsWith, type TStatementRow } from "../lib/steps/pipelines/statements.js";
import { referenceTo } from "../lib/records/domains/unit.js";
import { recordChange } from "../lib/steps/domains/contract.js";

/** The records each comment and annotate step writes beyond its products: the note, the anchor of each passage it states,
 *  each selector that resolves an anchor, and the Reading that records the statements its links state. */
const DISCOURSE_CHANGES = [
	recordChange(COMMENT_LABEL),
	recordChange(READING_LABEL),
	recordChange(SPECIFIC_RESOURCE_LABEL),
	recordChange(TEXT_QUOTE_SELECTOR_LABEL),
	recordChange(FRAGMENT_SELECTOR_LABEL),
];

/** Describes an anchored passage for a message: the quote, and the recorded words before and after it. */
function describeAnchor(selector: TQuoteAnchor): string {
	const between = [selector.prefix ? `after "${selector.prefix}"` : "", selector.suffix ? `before "${selector.suffix}"` : ""].filter(Boolean).join(" and ");
	return between ? `"${selector.exact}" ${between}` : `"${selector.exact}"`;
}

const ReferenceSchema = z.object({ "@id": z.string(), "@type": z.string() });
const StatementsSchema = z.object({
	statements: z.array(
		z.object({
			"@type": z.literal(RDF_STATEMENT),
			subject: ReferenceSchema,
			predicate: z.string(),
			object: ReferenceSchema,
			reading: ReferenceSchema.optional(),
			assertedBy: ReferenceSchema.optional(),
			outcome: z.string().optional(),
		}),
	),
	...CountedFields,
});
/** The annotations anchored in a record, as a counted list. A page reads them as `AnnotationListSchema` states them. */
const AnnotationsListSchema = AnnotationListSchema.extend(CountedFields);
/** Product domains of this stepper's steps. */
const DOMAIN_CITATIONS_CHECKED = "citations-checked";
const DOMAIN_STATEMENTS = "statements";
const DOMAIN_COMMENT_CREATED = "comment-created";
const DOMAIN_ANNOTATION_CREATED = "annotation-created";
const DOMAIN_ANNOTATIONS = "annotations";
const CitationsCheckedSchema = z.object({ checked: z.number() });
const CommentCreatedSchema = z.object({ commentId: z.string(), contextRoot: z.string() });
const AnnotationCreatedSchema = z.object({
	commentId: z.string(),
	specificResourceId: z.string(),
	linkedSpecificResourceIds: z.array(z.string()).optional(),
	contextRoot: z.string(),
});

const cycles = (stepper: ResourcesStepper): IStepperCycles => ({
	beforeStep: (beforeStep) => stepper.readFeatureProse(beforeStep),
	getConcerns: () => ({
		domains: [
			bodyDomainDefinition,
			revisionDomainDefinition,
			commentDomainDefinition,
			{ selectors: [DOMAIN_CITATIONS_CHECKED], schema: CitationsCheckedSchema, description: "How many citations a check read" },
			{ selectors: [DOMAIN_STATEMENTS], schema: StatementsSchema, list: listOf(StatementsSchema, "statements"), description: "The statements made with a predicate" },
			{ selectors: [DOMAIN_COMMENT_CREATED], schema: CommentCreatedSchema, description: "A comment a step wrote" },
			{ selectors: [DOMAIN_ANNOTATION_CREATED], schema: AnnotationCreatedSchema, description: "An annotation a step anchored in a record" },
			{ selectors: [DOMAIN_ANNOTATIONS], schema: AnnotationsListSchema, list: listOf(AnnotationsListSchema, "annotations"), description: "The annotations anchored in a record" },
			readingDomainDefinition,
			principalDomainDefinition,
			sceneDomainDefinition,
			logMessageDomainDefinition,
			runArtifactDomainDefinition,
			specificResourceDomainDefinition,
			textQuoteSelectorDomainDefinition,
			fragmentSelectorDomainDefinition,
			annotationNoteDomainDefinition,
		],
	}),
});

class ResourcesStepper extends AStepper implements IHasCycles {
	description = "Graph-resource steps: comment on vertices, annotate passages, get annotations, check citations and read statements";

	cycles = cycles(this);

	/** Returns the link vocabulary of the registered domains. A note's links are read with it, so a note can use a consumer's vocabulary. */
	private get linkVocabulary() {
		return linkVocabularyFor(this.getWorld().domains);
	}

	/**
	 * Reads a feature's prose as a text. Its links become facts about the prose step. The document and monitor views show
	 * that step's SeqPath record, so a second record isn't written for the feature. The record id is the step's position,
	 * so running the step again restates its facts instead of adding more. The step's status states how it ended.
	 */
	async readFeatureProse({ featureStep }: TBeforeStep): Promise<void> {
		if (!featureStep.action.step.prose) return;
		const text = featureStep.in;
		// The prose step's record id: its path within its actuality feature.
		const named = formatRecordName({ actuality: actualityFeatureOf(this.getWorld().tag), path: featureStep.seqPath });
		await readProseLinks(this.getWorld().shared.getStore(), this.linkVocabulary, { label: SEQ_PATH_LABEL, id: named }, text, named);
	}

	/** Returns who writes a comment of a step in progress: the instance's principal, and the record name of the step. */
	private commentWriter(): { author: string; step: string } {
		const world = this.getWorld();
		return { author: requirePrincipal(world), step: stepRecordWriting(actualityFeatureOf(world.tag), "A comment") };
	}

	/** Writes the annotation of every `annotate` step, resolves its conversation root, and returns both. Each step only
	 *  shapes the passage and link argument. The principal, store and threading are the same for each step. */
	private async runAnnotate(a: Parameters<typeof writeAnnotation>[3]) {
		const store = this.getWorld().shared.getStore();
		const written = await writeAnnotation(store, this.linkVocabulary, this.commentWriter(), a);
		const contextRoot = await conversationRoot(store, a.id);
		return actionOKWithProducts({ ...written, contextRoot });
	}

	steps = declareSteps({
		checkCitations: {
			// Re-anchors every stored anchored passage against the current text of its source. A quote that doesn't match the
			// current text makes the statements about it stale. The step fails and lists each passage that doesn't resolve.
			gwta: `check citations resolve`,
			description:
				"Re-anchors every stored anchored passage against its source's current text and returns how many citations it checked. It fails and lists each passage that doesn't resolve, including one whose source doesn't hold text.",
			readsAt: Access.private,
			contract: { read: true, products: DOMAIN_CITATIONS_CHECKED },
			action: async () => {
				const store = this.getWorld().shared.getStore();
				const unresolved: string[] = [];
				const bodiesRead = new Map<string, Promise<TQuotedBody[]>>();
				let checked = 0;
				for (const anchor of await readUpTo(store, { label: SPECIFIC_RESOURCE_LABEL }, MAX_PAGE_ROWS)) {
					const quads = await store.query({ subject: String(anchor.id) });
					const sourceQuad = quads.find((q) => q.predicate === LinkRelations.HAS_SOURCE.rel);
					const selectorId = quads.find((q) => q.predicate === LinkRelations.HAS_SELECTOR.rel)?.object;
					if (!sourceQuad || !selectorId) continue;
					const selector = await store.readRecord({ label: TEXT_QUOTE_SELECTOR_LABEL, schema: TextQuoteSelectorSchema }, String(selectorId));
					if (!selector) continue;
					checked++;
					const bodyId = String(sourceQuad.object);
					const said = `${describeAnchor(selector)} (anchor ${String(anchor.id)})`;
					// Anchors into one Body read it once.
					const read = bodiesRead.get(bodyId);
					const reading = read === undefined ? quotedBodiesOf(store, { label: BODY_LABEL, id: bodyId }) : read;
					bodiesRead.set(bodyId, reading);
					const [body] = await reading;
					if (body === undefined) {
						unresolved.push(`Body "${bodyId}" isn't held, so it doesn't state ${said}`);
						continue;
					}
					if (anchorStateOf(String(anchor[SOURCE_DIGEST]), body.digest) === ANCHOR_STATE.stale) unresolved.push(`Body "${bodyId}" changed after the anchor quoted ${said}`);
					else if (!body.forms.some((text) => locateQuoteOffsets(text, selector.exact, selector.prefix, selector.suffix) !== null))
						unresolved.push(`Body "${bodyId}" doesn't state ${said}`);
				}
				if (unresolved.length > 0) return actionNotOK(`${unresolved.length} of ${checked} citations no longer resolve:\n${unresolved.join("\n")}`);
				return actionOKWithProducts({ checked });
			},
		},
		statements: {
			// Reads every statement made with a predicate, with the source of each. A coverage table is this read with the
			// citation predicate. It lists the requirements actuality evidenced and the outcome of each, without a separate
			// report.
			gwta: `statements with {rel: ${DOMAIN_LINK_REL}}`,
			description:
				"Returns the statements made with the stated relation, each with the reading that asserted it and the line that contains that reading. A coverage table is this read with the citation relation.",
			readsAt: Access.private,
			contract: { read: true, products: DOMAIN_STATEMENTS },
			action: async ({ rel }) => {
				const statements = (await statementsWith(this.getWorld().shared.getStore(), rel)) as TStatementRow[];
				return actionOKWithProducts({ statements, ...counted(statements.length) });
			},
		},
		comment: {
			gwta: `comment on {label: ${DOMAIN_PERSISTED_TYPE}} {id: ${DOMAIN_RECORD_ID}} with {text: ${DOMAIN_TEXT}}`,
			kaname: true,
			description:
				"Writes a comment holding the text on the record, authored by the instance's principal, and links it to the record with a narrate edge. It returns the comment's id and the record's conversation root.",
			recordIds: { id: "label" },
			contract: { products: DOMAIN_COMMENT_CREATED, changes: DISCOURSE_CHANGES },
			action: async ({ label, id, text }) => {
				const store = this.getWorld().shared.getStore();
				// The comment's narrate edge reaches its subject. narrate is a sub-property of inReplyTo, so the edge grounds the comment and threads it.
				const commentId = await createComment(store, this.linkVocabulary, this.commentWriter(), text, { edges: { [LinkRelations.NARRATE.rel]: referenceTo(label, id) } });
				await assertCommentGrounded(store, commentId);
				const contextRoot = await conversationRoot(store, id);
				return actionOKWithProducts({ commentId, contextRoot });
			},
		},
		annotate: {
			gwta: `annotate {label: ${DOMAIN_PERSISTED_TYPE}} {id: ${DOMAIN_RECORD_ID}} quoting {exact: ${DOMAIN_TEXT}} with {text: ${DOMAIN_TEXT}}`,
			kaname: true,
			description:
				"Writes an annotation that quotes the passage in the record and holds the note as its body, resolving the quote to one occurrence by an optional prefix and suffix. It returns the comment's id, the anchor's specific resource, and the record's conversation root.",
			recordIds: { id: "label" },
			contract: { products: DOMAIN_ANNOTATION_CREATED, changes: DISCOURSE_CHANGES },
			// The gwta binds label, id, exact and text. UI authoring calls this action over RPC with optional link passages
			// and with a prefix and a suffix from the selection's context. The prefix and suffix resolve the anchor to one
			// occurrence.
			action: async (p) => this.runAnnotate(p),
		},
		annotateLinking: {
			// `linking` follows the id directly, so the `annotate … quoting …` gwta doesn't match this line and the two
			// steps stay unambiguous.
			gwta: `annotate {label: ${DOMAIN_PERSISTED_TYPE}} {id: ${DOMAIN_RECORD_ID}} linking {exact: ${DOMAIN_TEXT}} to {linkExact: ${DOMAIN_TEXT}} with {text: ${DOMAIN_TEXT}}`,
			description:
				"Writes an annotation that anchors on the passage and cross-references the linked passage in the record, with the note as its body. It returns the comment's id, the anchor's specific resource, the linked passage, and the record's conversation root.",
			recordIds: { id: "label" },
			contract: { products: DOMAIN_ANNOTATION_CREATED, changes: DISCOURSE_CHANGES },
			action: async ({ label, id, exact, linkExact, text }) => this.runAnnotate({ label, id, exact, text, links: [{ exact: linkExact }] }),
		},
		annotateNote: {
			// Takes the passage, note, time and cross-reference links in one value. It writes notes the prose forms can't
			// express, such as a dated milestone that links other clauses. `at` dates the note at the time it describes, so
			// time-placed views (gantt) show it at that time. Each link renders as a cross-reference a reader can follow in the document.
			gwta: `annotate note {data: ${ANNOTATION_NOTE_DOMAIN}}`,
			description:
				"Writes an annotation from the note value, which states the anchored passage, the body, the period, and the cross-referenced passages in one value. It returns the comment's id, the anchor's specific resource, the linked passages, and the record's conversation root.",
			contract: { products: DOMAIN_ANNOTATION_CREATED, changes: DISCOURSE_CHANGES },
			action: async ({ data }) => this.runAnnotate(data),
		},
		annotations: {
			readsAt: Access.public,
			gwta: `get annotations for {label: ${DOMAIN_PERSISTED_TYPE}} {id: ${DOMAIN_RECORD_ID}}`,
			kaname: true,
			description: "Returns the annotations anchored in the record, each with the comment's body, its author and times, and the passages it cross-references.",
			recordIds: { id: "label" },
			contract: { read: true, products: DOMAIN_ANNOTATIONS },
			action: async ({ label, id }) => {
				const store = this.getWorld().shared.getStore();
				// Walks the W3C Web Annotation chain backward from the annotated individual's Bodies, each read keyed by the record it
				// starts from, so the walk reads the records of this individual's annotations and not every record of a type.
				// SpecificResource: hasSource → a Body of the individual, hasSelector → TextQuoteSelector.
				// Comment: hasTarget → SpecificResource, and optionally linksTo → another SpecificResource.
				const anchoring = await Promise.all(
					(await unitBodiesOf(store, label, id)).map(async (body) =>
						(await store.query({ predicate: LinkRelations.HAS_SOURCE.rel, object: body.id, namedGraph: SPECIFIC_RESOURCE_LABEL })).map(
							(q) => [String(q.subject), body.id] as const,
						),
					),
				);
				// Each anchor's Body, and the digest of the Body as the anchor quoted it, by which a view reads whether the anchor is stale.
				const bodyOfSr = new Map(anchoring.flat());
				const srIds = [...bodyOfSr.keys()];
				if (srIds.length === 0) return actionOKWithProducts({ annotations: [], ...counted(0) });
				const digestOfSr = new Map((await readUpTo(store, { label: SPECIFIC_RESOURCE_LABEL, named: srIds }, srIds.length)).map((sr) => [String(sr.id), String(sr[SOURCE_DIGEST])]));
				const objectsOf = async (subject: string, predicate: string, namedGraph: string): Promise<string[]> =>
					(await store.query({ subject, predicate, namedGraph })).map((q) => String(q.object));
				const targeting = await Promise.all(
					srIds.map(async (srId) => ({
						srId,
						comments: (await store.query({ predicate: LinkRelations.TARGET.rel, object: srId, namedGraph: COMMENT_LABEL })).map((q) => String(q.subject)),
					})),
				);
				const targetingIds = [...new Set(targeting.flatMap(({ comments }) => comments))];
				const linkSrsOfComment = new Map(
					await Promise.all(targetingIds.map(async (comment) => [comment, await objectsOf(comment, LinkRelations.LINKS_TO.rel, COMMENT_LABEL)] as const)),
				);
				const quotedSrIds = [...new Set([...srIds, ...[...linkSrsOfComment.values()].flat()])];
				const selectorOfSr = new Map(
					(await Promise.all(quotedSrIds.map(async (srId) => [srId, await objectsOf(srId, LinkRelations.HAS_SELECTOR.rel, SPECIFIC_RESOURCE_LABEL)] as const))).flatMap(
						([srId, selectors]) => (selectors.length === 0 ? [] : [[srId, itemAt(selectors, 0)] as const]),
					),
				);
				const selectorById = new Map<string, Record<string, unknown>>();
				const selectorIds = [...new Set(selectorOfSr.values())];
				for (const s of await readUpTo(store, { label: TEXT_QUOTE_SELECTOR_LABEL, named: selectorIds }, selectorIds.length)) selectorById.set(String(s.id), s);
				const quoteOf = (srId: string | undefined): TQuoteAnchor | undefined => {
					const selectorId = srId ? selectorOfSr.get(srId) : undefined;
					const sel = selectorId === undefined ? undefined : selectorById.get(selectorId);
					if (!sel) return undefined;
					return {
						exact: String(sel.exact),
						...(sel.prefix !== undefined ? { prefix: String(sel.prefix) } : {}),
						...(sel.suffix !== undefined ? { suffix: String(sel.suffix) } : {}),
					};
				};
				const anchored = targeting.flatMap(({ srId, comments }) => {
					// A target without a selector doesn't anchor a passage.
					const quote = quoteOf(srId);
					return quote ? comments.map((commentId) => ({ commentId, specificResourceId: srId, quote })) : [];
				});
				if (anchored.length === 0) return actionOKWithProducts({ annotations: [], ...counted(0) });
				const commentIds = [...new Set(anchored.map(({ commentId }) => commentId))];
				const [comments, noteTexts] = await Promise.all([
					readUpTo(store, { label: COMMENT_LABEL, named: commentIds }, commentIds.length),
					bodiesByMediaType(store, COMMENT_LABEL, commentIds, MEDIA_TYPE.markdown),
				]);
				const commentById = new Map(comments.map((comment) => [String(comment.id), comment]));
				const annotations = anchored.flatMap(({ commentId, specificResourceId, quote }) => {
					const comment = commentById.get(commentId);
					if (!comment) return [];
					const noteText = noteTexts.get(commentId);
					const links = (linkSrsOfComment.get(commentId) ?? []).map((srId) => quoteOf(srId)).filter((l): l is NonNullable<typeof l> => l !== undefined);
					return [
						{
							commentId,
							...(comment.author !== undefined ? { author: String(comment.author) } : {}),
							...(comment.generatedAtTime !== undefined ? { generatedAtTime: String(comment.generatedAtTime) } : {}),
							...(comment.startedAtTime !== undefined ? { startedAtTime: String(comment.startedAtTime) } : {}),
							...(comment.endedAtTime !== undefined ? { endedAtTime: String(comment.endedAtTime) } : {}),
							...(noteText !== undefined ? { body: noteText } : {}),
							...quote,
							specificResourceId,
							source: bodyOfSr.get(specificResourceId),
							sourceDigest: digestOfSr.get(specificResourceId),
							...(links.length > 0 ? { links } : {}),
						},
					];
				});
				return actionOKWithProducts({ annotations, ...counted(annotations.length) });
			},
		},
	});

	constructor() {
		super();
	}
}

export default ResourcesStepper;
