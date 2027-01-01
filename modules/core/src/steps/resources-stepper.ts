/**
 * ResourcesStepper implements generic graph-resource steps.
 *
 * It implements `note on …` and the `annotate …` steps over any graph resource, and the `get annotations for …` read.
 * The `annotate …` steps quote a passage or link one passage to another, and `annotate note …` states a passage with its context.
 * records/pipelines/discourse-writes.ts implements the writes (createNote, writeAnnotation), so other callers reuse them with any store.
 *
 * It also implements the reads of what a text states. It reads a feature's prose as facts, checks that every cited
 * passage still resolves, and reads the statements made with a predicate.
 */
import { MODIFIER_USE, withModifiers } from "../lib/domains/modifiers.js";
import { RECORD_UPDATES } from "../lib/records/domains/queue-updates.js";
import { callLevelOf } from "../lib/domains/capability-context.js";
import { NOTE_LEVELS } from "../lib/domains/note-domain.js";
import { RDF_STATEMENT } from "../lib/domains/vocabularies.js";
import { HYPERMEDIA, VERDICT } from "../lib/domains/protocol.js";
import { listOf } from "../lib/domains/lists.js";
import { CountedFields, counted, MAX_PAGE_ROWS } from "../lib/domains/hypermedia.js";
import * as z from "zod";
import { AStepper, IHasCycles, IStepperCycles, type TAfterStepResult, type TBeforeStep, declareSteps } from "../lib/steps/domains/stepper.js";
import { actionOKWithProducts, actionRefuted } from "../lib/domains/util.js";
import { requirePrincipal, writingPrincipal } from "../lib/pipelines/principal.js";
import {
	NOTE_LABEL,
	TAGGING_LABEL,
	FRAGMENT_SELECTOR_LABEL,
	READING_LABEL,
	SEQ_PATH_LABEL,
	DOMAIN_PERSISTED_TYPE,
	LinkRelations,
	SPECIFIC_RESOURCE_LABEL,
	TEXT_QUOTE_SELECTOR_LABEL,
	ANNOTATION_NOTE_DOMAIN,
	noteDomainDefinition,
	conceptDomainDefinition,
	taggingDomainDefinition,
	likeDomainDefinition,
	emojiReactDomainDefinition,
	conversationRoot,
	assertNoteGrounded,
	TextQuoteSelectorSchema,
	AnnotationListSchema,
	DOMAIN_ANNOTATIONS,
	type TQuoteAnchor,
	Access,
	BODY_LABEL,
	SOURCE_DIGEST,
	type TQuotedBody,
	AccessQuery,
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
import { textDraftDomainDefinition, textDraftUpdateDomainDefinition } from "../lib/domains/text-draft-domains.js";
import { readUpTo } from "../lib/records/pipelines/record-reads.js";
import { NOTE_UPDATES } from "../lib/records/domains/note-updates.js";
import { readAnnotations } from "../lib/records/pipelines/annotation-reads.js";
import { createNote, readProseLinks, writeAnnotation, writeTagging, type TNoteWriter } from "../lib/records/pipelines/discourse-writes.js";
import { recordTime } from "../lib/actuality/domains/record-time.js";
import { DOMAIN_LINK_REL, DOMAIN_RECORD_ID, DOMAIN_TEXT, linkVocabularyFor } from "../lib/domains/domains.js";
import { actualityFeatureOf, formatRecordName } from "../lib/actuality/domains/seq-path.js";
import { runWritingActivity } from "../lib/records/domains/engine-writes.js";
import { stepRecordWriting } from "../lib/actuality/domains/step-in-flight.js";
import { logMessageDomainDefinition } from "../lib/domains/log-message.js";
import { runArtifactDomainDefinition } from "../lib/domains/run-artifact.js";
import { statementsWith, unresolvedReferences, type TStatementRow } from "../lib/steps/pipelines/statements.js";
import { OpenRefSchema, refutedResult } from "../lib/transport/domains/rpc-wire.js";
import { referenceTo } from "../lib/records/domains/unit.js";
import { recordChange, UNITS_GIVEN } from "../lib/steps/domains/contract.js";
import type { TActionResult } from "../lib/domains/protocol.js";
import { DOMAIN_INDIVIDUAL_ADDRESS, type TIndividualAddress, unheldRefusal } from "../lib/domains/references.js";
import { recallClaim } from "../lib/records/pipelines/earl-assertions.js";
import { declareDomain } from "../lib/domains/declared-at.js";
import { FEATURE_WAYPOINTS_LABEL } from "../lib/actuality/domains/feature-waypoints.js";
import { declaresType } from "../lib/records/pipelines/stale-reads.js";
import { incompleteTasks } from "../lib/records/pipelines/task-states.js";
import { incompleteSaid } from "../lib/records/domains/task-state.js";
import { CAUSE } from "../lib/actuality/domains/feature-trace.js";
import { refusalSaid } from "../lib/transport/domains/rpc-wire.js";

/** The records each note and annotate step writes beyond its products: the note, the anchor of each passage it states,
 *  each selector that resolves an anchor, and the Reading that records the statements its links state. */
/** The action phrase of each step of the resources stepper, which a step offered on a record is labelled by. */
export const RESOURCES_PHRASES = {
	checkCitations: "check citations resolve",
	statements: "statements with",
	note: "note on",
	annotate: "annotate quoting",
	annotateLinking: "annotate linking",
	annotateNote: "annotate note",
	recallClaim: "recall because",
	annotations: "read the record's annotations",
} as const;

const DISCOURSE_CHANGES = [
	recordChange(NOTE_LABEL),
	recordChange(READING_LABEL),
	recordChange(SPECIFIC_RESOURCE_LABEL),
	recordChange(TEXT_QUOTE_SELECTOR_LABEL),
	recordChange(FRAGMENT_SELECTOR_LABEL),
];

/** The records an annotate step that takes the annotation as one value writes: a note's records, or a tagging of a passage. */
const ANNOTATION_CHANGES = [...DISCOURSE_CHANGES, recordChange(TAGGING_LABEL)] as const;

/** Describes an anchored passage for a message: the quote, and the recorded words before and after it. */
function describeAnchor(selector: TQuoteAnchor): string {
	const between = [selector.prefix ? `after "${selector.prefix}"` : "", selector.suffix ? `before "${selector.suffix}"` : ""].filter(Boolean).join(" and ");
	return between ? `"${selector.exact}" ${between}` : `"${selector.exact}"`;
}

/** The passage an anchor quotes, named with the anchor's id, as a refusal states it. */
export const anchorSaid = (selector: TQuoteAnchor, anchorId: string): string => `${describeAnchor(selector)} (anchor ${anchorId})`;

/** The refusal of a citation whose Body `bodyId` changed after the anchor quoted `said`. */
export const anchorChangedRefusal = (bodyId: string, said: string): string => `Body "${bodyId}" changed after the anchor quoted ${said}`;

/** The refusal of a check where `unresolved` of its `checked` citations no longer resolve, one line each. */
export const citationsNoLongerResolveRefusal = (unresolved: readonly string[], checked: number): string =>
	`${unresolved.length} of ${checked} citations no longer resolve:\n${unresolved.join("\n")}`;

const ReferenceSchema = z.object({ "@id": z.string(), "@type": z.string() });
/** What resolves a reference the store holds in place of a record: the remedies that open the record's address and its type's records. */
const UnresolvedSchema = z.object({ remedies: z.array(OpenRefSchema) });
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
			unresolved: UnresolvedSchema.optional(),
		}),
	),
	...CountedFields,
});
/** The annotations anchored in a record, as a counted list. A page reads them as `AnnotationListSchema` states them. */
const AnnotationsListSchema = AnnotationListSchema.extend(CountedFields);
/** Product domains of this stepper's steps. */
const DOMAIN_CITATIONS_CHECKED = "citations-checked";
const DOMAIN_STATEMENTS = "statements";
const DOMAIN_NOTE_CREATED = "note-created";
const DOMAIN_ANNOTATION_CREATED = "annotation-created";
/** How many citations a check read, and each reference a reading wrote that the store still holds in place of its record. */
const CitationsCheckedSchema = z.object({ checked: z.number(), unresolved: z.array(UnresolvedSchema.extend({ reference: ReferenceSchema, reading: ReferenceSchema })) });
const NoteCreatedSchema = z.object({ noteId: z.string(), contextRoot: z.string() });
/** An annotation a step anchored: a note, with the passages it links, or a tagging of the passage. */
const AnnotationCreatedSchema = z.union([
	z.object({ noteId: z.string(), specificResourceId: z.string(), linkedSpecificResourceIds: z.array(z.string()).optional(), contextRoot: z.string() }),
	z.object({ taggingId: z.string(), specificResourceId: z.string(), contextRoot: z.string() }),
]);

const cycles = (stepper: ResourcesStepper): IStepperCycles => ({
	startFeature: ({ resolvedFeature }) => {
		stepper.feature = resolvedFeature.path;
	},
	beforeStep: (beforeStep) => stepper.readFeatureProse(beforeStep),
	afterStep: () => stepper.requiredGate(),
	getConcerns: () => ({
		phrases: RESOURCES_PHRASES,
		updates: [...RECORD_UPDATES, ...NOTE_UPDATES],
		domains: [
			bodyDomainDefinition,
			revisionDomainDefinition,
			textDraftDomainDefinition,
			textDraftUpdateDomainDefinition,
			noteDomainDefinition,
			conceptDomainDefinition,
			taggingDomainDefinition,
			likeDomainDefinition,
			emojiReactDomainDefinition,
			declareDomain({
				selectors: [DOMAIN_CITATIONS_CHECKED],
				schema: CitationsCheckedSchema,
				list: listOf(CitationsCheckedSchema, "unresolved"),
				description: "How many citations a check read, and the unresolved references",
			}),
			declareDomain({
				selectors: [DOMAIN_STATEMENTS],
				schema: StatementsSchema,
				list: listOf(StatementsSchema, "statements"),
				description: "The statements made with a predicate",
			}),
			declareDomain({ selectors: [DOMAIN_NOTE_CREATED], schema: NoteCreatedSchema, description: "A note a step wrote" }),
			declareDomain({ selectors: [DOMAIN_ANNOTATION_CREATED], schema: AnnotationCreatedSchema, description: "An annotation a step anchored in a record" }),
			declareDomain({
				selectors: [DOMAIN_ANNOTATIONS],
				schema: AnnotationsListSchema,
				list: listOf(AnnotationsListSchema, "annotations"),
				description: "The annotations anchored in a record",
			}),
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
	description = "Graph-resource steps: note on vertices, annotate passages, get annotations, check citations and read statements";

	cycles = cycles(this);

	/** The path of the feature that runs, which names the record of its waypoints, or undefined before a feature starts. */
	feature: string | undefined;
	/** The records the prose line in progress states as prerequisites of the feature, which the line's afterStep reads. */
	private required: readonly TIndividualAddress[] = [];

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
		this.required = [];
		if (!featureStep.action.step.prose) return;
		const text = featureStep.in;
		// The prose step's record id: its path within its actuality feature.
		const named = formatRecordName({ actuality: actualityFeatureOf(this.getWorld().tag), path: featureStep.seqPath });
		const { domains, shared } = this.getWorld();
		const feature = this.feature !== undefined && declaresType(domains, FEATURE_WAYPOINTS_LABEL) ? { label: FEATURE_WAYPOINTS_LABEL, id: this.feature } : undefined;
		this.required = await runWritingActivity(named, () =>
			readProseLinks(shared.getStore(), this.linkVocabulary, { label: SEQ_PATH_LABEL, id: named }, text, named, recordTime(this.getWorld()), feature),
		);
	}

	// X-DECISION: a feature's prerequisites gate a run of planned features (--once) alone, and a feature a person runs directly runs on demand
	// (knowledge-environment.md §6.4).
	/** Returns the instruction that stops a planned feature untested at a prose line that requires a task that isn't completed, with each
	 *  such task as the cause, which a plan states as it states a service that doesn't respond. Undefined for a feature run directly. */
	async requiredGate(): Promise<TAfterStepResult | undefined> {
		const { required } = this;
		this.required = [];
		const world = this.getWorld();
		const cause = this.feature === undefined ? undefined : world.runtime.featureCauses?.[this.feature];
		if (required.length === 0 || cause === undefined || cause.kind === CAUSE.requested) return undefined;
		const incomplete = await incompleteTasks(world.recordStatesPorts(world), required);
		if ("refused" in incomplete) return { failed: `the read of the tasks the feature requires is refused: ${refusalSaid(incomplete.refused, incomplete.remedy)}` };
		return incomplete.length === 0 ? undefined : { failed: incompleteSaid(incomplete), verdict: VERDICT.unknown, untested: true };
	}

	/** Returns who writes a note of a step in progress: the instance's principal, the time on actuality's clock, and the level the call writes a note at. */
	private noteWriter(): TNoteWriter {
		const world = this.getWorld();
		return { author: requirePrincipal(world), at: recordTime(world), accessLevel: callLevelOf(NOTE_LEVELS) };
	}

	/** Writes the annotation of every `annotate` step, a note or a tagging of a passage, resolves its conversation root, and returns
	 *  both. Each step only shapes the passage and link argument. The principal, store and threading are the same for each step. */
	private async runAnnotate(a: Parameters<typeof writeAnnotation>[3] | Parameters<typeof writeTagging>[1]) {
		const store = this.getWorld().shared.getStore();
		const written = "concept" in a ? await writeTagging(store, a, recordTime(this.getWorld())) : await writeAnnotation(store, this.linkVocabulary, this.noteWriter(), a);
		const contextRoot = await conversationRoot(store, a.id);
		return actionOKWithProducts({ ...written, contextRoot });
	}

	/** Recalls the claim `record` states for `reason` (`recallClaim`), dated by the world's clock, and returns the correction it wrote or
	 *  the claim it removed. */
	private async recalled(record: TIndividualAddress, reason: string): Promise<TActionResult> {
		const world = this.getWorld();
		const step = stepRecordWriting(actualityFeatureOf(world.tag), "A correction");
		const claim = { label: record.persistedAs, id: record.id };
		const ports = { store: world.shared.getStore(), domains: world.domains };
		const recalled = await recallClaim(ports, writingPrincipal(world), { claim, reason, at: recordTime(world), step });
		return actionOKWithProducts({ persistedAs: recalled.label, id: recalled.id });
	}

	steps = declareSteps({
		checkCitations: {
			// Re-anchors every stored anchored passage against the current text of its source. A quote that doesn't match the
			// current text makes the statements about it stale. The step fails and lists each passage that doesn't resolve.
			gwta: `check citations resolve`,
			description:
				"Re-anchors every stored anchored passage against its source's current text and returns how many citations it checked. It fails and lists each passage that doesn't resolve, including one whose source doesn't hold text. It is refused while a reading's reference names a record the store doesn't hold, and lists each with its remedies.",
			readsRecordsAt: Access.confidential,
			contract: { products: DOMAIN_CITATIONS_CHECKED },
			action: async () => {
				const store = this.getWorld().shared.getStore();
				const unresolved: string[] = [];
				const bodiesRead = new Map<string, Promise<TQuotedBody[]>>();
				let checked = 0;
				for (const anchor of await readUpTo(store, { accessLevel: AccessQuery.all, label: SPECIFIC_RESOURCE_LABEL }, MAX_PAGE_ROWS)) {
					const quads = await store.query({ subject: String(anchor.id) });
					const sourceQuad = quads.find((q) => q.predicate === LinkRelations.HAS_SOURCE.rel);
					const selectorId = quads.find((q) => q.predicate === LinkRelations.HAS_SELECTOR.rel)?.object;
					if (!sourceQuad || !selectorId) continue;
					const selector = await store.readRecord({ label: TEXT_QUOTE_SELECTOR_LABEL, schema: TextQuoteSelectorSchema }, String(selectorId), AccessQuery.all);
					if (!selector) continue;
					checked++;
					const bodyId = String(sourceQuad.object);
					const said = anchorSaid(selector, String(anchor.id));
					// Anchors into one Body read it once.
					const read = bodiesRead.get(bodyId);
					const reading = read === undefined ? quotedBodiesOf(store, { label: BODY_LABEL, id: bodyId }) : read;
					bodiesRead.set(bodyId, reading);
					const [body] = await reading;
					if (body === undefined) {
						unresolved.push(`Body "${bodyId}" isn't held, so it doesn't state ${said}`);
						continue;
					}
					if (anchorStateOf(String(anchor[SOURCE_DIGEST]), body.digest) === ANCHOR_STATE.stale) unresolved.push(anchorChangedRefusal(bodyId, said));
					else if (!body.forms.some((text) => locateQuoteOffsets(text, selector.exact, selector.prefix, selector.suffix) !== null))
						unresolved.push(`Body "${bodyId}" doesn't state ${said}`);
				}
				if (unresolved.length > 0) return actionRefuted(citationsNoLongerResolveRefusal(unresolved, checked));
				// A reference a reading wrote for a record the store doesn't hold yet is a citation that doesn't resolve until a write of the record.
				const references = await unresolvedReferences(store);
				const [first] = references;
				if (first === undefined) return actionOKWithProducts({ checked, unresolved: references });
				const ref = { persistedAs: first.reference["@type"], id: first.reference["@id"] };
				return refutedResult(unheldRefusal({ label: ref.persistedAs, id: ref.id }), { products: { checked, unresolved: references } });
			},
		},
		statements: {
			// Reads every statement made with a predicate, with the source of each. A coverage table is this read with the
			// citation predicate. It lists the requirements actuality evidenced and the outcome of each, without a separate
			// report.
			gwta: `statements with {rel: ${DOMAIN_LINK_REL}}`,
			description:
				"Returns the statements made with the stated relation, each with the reading that asserted it and the line that contains that reading. A coverage table is this read with the citation relation.",
			readsRecordsAt: Access.confidential,
			contract: { products: DOMAIN_STATEMENTS },
			action: async ({ rel }) => {
				const statements = (await statementsWith(this.getWorld().shared.getStore(), rel)) as TStatementRow[];
				return actionOKWithProducts({ statements, ...counted(statements.length) });
			},
		},
		note: {
			gwta: `note on {label: ${DOMAIN_PERSISTED_TYPE}} {id: ${DOMAIN_RECORD_ID}} with {text: ${DOMAIN_TEXT}}`,
			kaname: true,
			description:
				"Writes a note holding the text on the record, authored by the instance's principal, and links it to the record with a narrate edge. It returns the note's id and the record's conversation root.",
			recordIds: { id: "label" },
			contract: { products: DOMAIN_NOTE_CREATED, changes: DISCOURSE_CHANGES },
			action: async ({ label, id, text }) => {
				const store = this.getWorld().shared.getStore();
				// The note's narrate edge reaches its subject. narrate is a sub-property of inReplyTo, so the edge grounds the note and threads it.
				const noteId = await createNote(store, this.linkVocabulary, this.noteWriter(), text, { edges: { [LinkRelations.NARRATE.rel]: referenceTo(label, id) } });
				await assertNoteGrounded(store, noteId);
				const contextRoot = await conversationRoot(store, id);
				return actionOKWithProducts({ noteId, contextRoot });
			},
		},
		annotate: {
			gwta: `annotate {label: ${DOMAIN_PERSISTED_TYPE}} {id: ${DOMAIN_RECORD_ID}} quoting {exact: ${DOMAIN_TEXT}} with {text: ${DOMAIN_TEXT}}`,
			kaname: true,
			description:
				"Writes an annotation that quotes the passage in the record and holds the note as its body, resolving the quote to one occurrence by an optional prefix and suffix. It returns the note's id, the anchor's specific resource, and the record's conversation root.",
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
				"Writes an annotation that anchors on the passage and cross-references the linked passage in the record, with the note as its body. It returns the note's id, the anchor's specific resource, the linked passage, and the record's conversation root.",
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
				"Writes an annotation from the note value, which states the anchored passage and either the body, the period and the cross-referenced passages, or a concept that tags the passage, at the record's level, in one value. It returns the note's or the tagging's id, the anchor's specific resource, the linked passages, and the record's conversation root.",
			contract: { products: DOMAIN_ANNOTATION_CREATED, changes: ANNOTATION_CHANGES },
			action: async ({ data }) => this.runAnnotate(data),
		},
		recallClaim: {
			// X-DECISION: the step returns the correction it wrote, or the claim it removed, by its address, so a reader reads which by its type.
			gwta: withModifiers(`recall {record: ${DOMAIN_INDIVIDUAL_ADDRESS}}`, { because: MODIFIER_USE.required }),
			description:
				"Recalls the claim the record states, for the reason. A claim the caller made is removed, which writes no correction. Another's claim is kept, and a failed EARL assertion of the claim's test case, made by the caller, at the claim's level, is written beside it. A person's own call writes it manual, which is the claim's correction: the claim states its invalidatedAtTime, and a later proof, turn and view read it. An agent's or the instance's call writes it automatic, which is an assertion alone and doesn't mark the claim. Returns the assertion, or the removed claim. Refuses a record the caller doesn't read, and one whose type doesn't declare a claim.",
			// X-DECISION: the step writes the invalidatedAtTime of the claim its argument names, of any type that declares a claim, so its
			// contract lists the types of the units it gives the store; the correction's EARL records record what actuality did.
			contract: { products: DOMAIN_INDIVIDUAL_ADDRESS, changes: [UNITS_GIVEN] },
			action: ({ record, reason }) => this.recalled(record, reason),
		},
		annotations: {
			readsRecordsAt: Access.unrestricted,
			gwta: `get annotations for {label: ${DOMAIN_PERSISTED_TYPE}} {id: ${DOMAIN_RECORD_ID}}`,
			kaname: true,
			description:
				"Returns each record that links to a passage of the record by a relation its type declares, such as a Note's hasTarget or an extraction's citesAsEvidence, with the passage's quote, the record, its text where it has one, and the passages it links. The products state each kind, a type and its relation, with its count, which a view offers as the kinds it shows.",
			recordIds: { id: "label" },
			contract: { products: DOMAIN_ANNOTATIONS },
			action: async ({ label, id }) => {
				const { annotations, kinds } = await readAnnotations(this.getWorld().shared.getStore(), label, id);
				return actionOKWithProducts({ annotations, kinds, ...counted(annotations.length), [HYPERMEDIA.ABOUT]: { persistedAs: label, id } });
			},
		},
	});

	constructor() {
		super();
	}
}

export default ResourcesStepper;
