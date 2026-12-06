/**
 * Writes the discourse records whose writes read records: a Note with its markdown body, a W3C Web Annotation, and the
 * statements a text's typed links state, as a Reading of the text that undoes the previous Reading of the same text. Reads
 * the previous Reading and each link's target through the read of records.
 */
import { fromJsonText } from "../../domains/json-text.js";
import {
	NOTE_LABEL,
	LinkRelations,
	type AccessLevel,
	statedLevel,
	READING_LABEL,
	ReadingSchema,
	SEQ_PATH_LABEL,
	SPECIFIC_RESOURCE_LABEL,
	StatedRecordSchema,
	anchorPart,
	assertNoteGrounded,
	textName,
	type TDiscourseStore,
	type TPart,
	type TAnchorSource,
	type TQuotedBody,
	type TQuoteAnchor,
	type TStatedRecord,
	CONCEPT_LABEL,
	TAGGING_LABEL,
	AccessQuery,
} from "../../domains/resources.js";
import { OA_TAGGING } from "../../domains/vocabularies.js";
import { typedLinkFacts } from "../derivations/typed-link-facts.js";
import type { TLinkVocabulary, TTypedLinkFact } from "../../domains/typed-links.js";
import { recordOf, type TRecordReader } from "./record-reads.js";
import { anchorSourceOf, quotedBodiesOf } from "./anchor-digests.js";
import type { IQuadStore } from "../../steps/ports.js";
import { runWritingAt } from "../../domains/capability-context.js";
import { referenceTo } from "../domains/unit.js";

/** The store a reading writes and reads: the discourse writes and the read of records. */
type TReadingStore = TDiscourseStore & TRecordReader & Pick<IQuadStore, "readRecord">;

/** Who writes a note: its author, the record name of the step that writes it, and the time it is written at (an ISO time). */
export type TNoteWriter = { readonly author: string; readonly step: string; readonly at: string };

/** Returns a stable reading id per source, so reading the source again replaces the previous reading and doesn't add one per run. */
export function readingIdFor(sourceLabel: string, sourceId: string): string {
	return `reading:${sourceLabel}:${sourceId}`;
}

/** Undoes the previous reading of this source. It retracts the reading's statements, deletes the anchors it wrote and removes the reading. */
async function retractReading(store: TReadingStore, readingId: string): Promise<void> {
	const prior = await store.readRecord({ label: READING_LABEL, schema: ReadingSchema }, readingId, AccessQuery.all);
	if (!prior) return;
	for (const entry of prior.stated) {
		const record = fromJsonText(StatedRecordSchema).parse(entry);
		if (record.kind === "edge") await store.remove({ label: record.sLabel, id: record.s, edge: { rel: record.rel, to: { label: record.oLabel, id: record.o } } });
		else await store.remove(record);
	}
	await store.remove({ label: READING_LABEL, id: readingId });
}

/**
 * Writes the facts a text's links state, with `source` as their subject.
 *
 * Every statement connects two records of registered types. One is the text, which is already a record of its own
 * type. The other is the individual its link names by `#Type:id`. The persisted-type registry defines the link
 * targets. An untyped link to an absent record is prose and doesn't state a fact. A typed link to an absent record
 * throws. A typed link's part is a passage or a fragment of media. `anchorPart` anchors it on the W3C Web Annotation
 * types and labels it with the link text.
 *
 * A Reading records what it read (`prov:used`), the step that read it and every statement it made, and each anchor it wrote
 * links it through `prov:wasGeneratedBy`. Reading a rewritten text then undoes the previous reading and leaves statements
 * asserted by hand unchanged. The Reading and each anchor state `at` (an ISO time) as their `generatedAtTime`.
 */
export async function readTypedLinks(
	store: TReadingStore,
	vocab: TLinkVocabulary,
	source: { label: string; id: string },
	markdown: string | undefined,
	at: string,
	provenance?: { seqPath?: string; facts?: TTypedLinkFact[] },
): Promise<{ readingId: string; statements: number } | undefined> {
	const readingId = readingIdFor(source.label, source.id);
	await retractReading(store, readingId);
	// A caller that already parsed the text passes its facts, so a prose line is parsed once.
	const facts = provenance?.facts ?? (markdown ? typedLinkFacts(markdown, vocab) : []);
	if (facts.length === 0) return undefined;
	const stated: TStatedRecord[] = [];
	const reading = { label: READING_LABEL, id: readingId };
	/** Anchors a part inside a record and returns the SpecificResource an edge can target. The SpecificResource owns its selector,
	 *  so the reading's removal of it removes the anchor pair. */
	// Each record the text links into reads its Bodies once, whatever number of passages the text quotes of it.
	const bodiesRead = new Map<string, Promise<TQuotedBody[]>>();
	const bodiesOf = (base: { label: string; id: string }): Promise<TQuotedBody[]> => {
		const key = `${base.label}:${base.id}`;
		const held = bodiesRead.get(key);
		const reading = held === undefined ? quotedBodiesOf(store, base) : held;
		bodiesRead.set(key, reading);
		return reading;
	};
	const anchored = async (base: { label: string; id: string }, part: TPart, linkText?: string): Promise<{ label: string; id: string }> => {
		const { specificResourceId } = await anchorPart(store, anchorSourceOf(base, await bodiesOf(base), part), part, at, {
			...(linkText ? { label: linkText } : {}),
			generatedBy: reading,
		});
		const written = { label: SPECIFIC_RESOURCE_LABEL, id: specificResourceId };
		stated.push({ kind: "individual", ...written });
		return written;
	};
	for (const fact of facts) {
		const named = { label: fact.target.persistedAs, id: fact.target.id };
		// The target must exist. Creating an id-only record as the target would add a node that doesn't hold a property.
		if (!(await recordOf(store, named.label, named.id, AccessQuery.all))) {
			if (!fact.typed) continue;
			throw new Error(`typed link "${fact.linkText ?? fact.rel}" refers to ${named.label} "${named.id}", which isn't a record that exists. Write that record first.`);
		}
		// Only a typed link anchors its passage. An untyped link derives only the record-level edge, and its passage stays
		// in the link, so plain cross-references don't add anchor records.
		const target = fact.typed && fact.target.anchor ? await anchored(named, fact.target.anchor, fact.linkText) : named;
		await store.merge({ "@type": source.label, "@id": source.id, [fact.rel]: referenceTo(target.label, target.id) });
		stated.push({ kind: "edge", s: source.id, sLabel: source.label, rel: fact.rel, o: target.id, oLabel: target.label });
	}
	// The reading records its statements and the text it read once it has made them.
	await store.create({
		"@type": READING_LABEL,
		id: readingId,
		[LinkRelations.GENERATED_AT_TIME.rel]: at,
		...(provenance?.seqPath ? { seqPath: provenance.seqPath } : {}),
		stated: stated.map((record) => JSON.stringify(record)),
		[LinkRelations.USED.rel]: referenceTo(source.label, source.id),
	});
	return { readingId, statements: stated.filter((d) => d.kind === "edge").length };
}

/** Reads a feature's prose line as a text at `at` (an ISO time): its links become facts about the prose step, whose record `step`
 *  names. Prose without a fact leaves the records as they are, and the facts parsed here pass to `readTypedLinks`, so the text is
 *  parsed once. */
export async function readProseLinks(store: TReadingStore, vocab: TLinkVocabulary, source: { label: string; id: string }, prose: string, step: string, at: string): Promise<void> {
	const facts = typedLinkFacts(prose, vocab);
	if (facts.length === 0) return;
	await readTypedLinks(store, vocab, source, prose, at, { seqPath: step, facts });
}

/** Creates a Note individual that owns its markdown body as a Body, with the period it describes and the edges `stated` adds,
 *  and returns its id. `step` is the record name of the step that writes it, which with its author and its text is the Note's
 *  key, and `at` (an ISO time) is the Note's `generatedAtTime`. The `note` and `annotate` acts both call it. `name` titles the node by the truncated note text and not by its id. The
 *  note is markdown, so readTypedLinks derives the facts its links state with the Note as their subject. */
export async function createNote(
	store: TReadingStore,
	vocab: TLinkVocabulary,
	written: TNoteWriter,
	text: string,
	stated?: { start?: string; end?: string; edges?: Readonly<Record<string, unknown>> },
	provenance?: { seqPath?: string },
): Promise<string> {
	const noteId = await store.create({
		"@type": NOTE_LABEL,
		author: written.author,
		[LinkRelations.GENERATED_AT_TIME.rel]: written.at,
		[LinkRelations.WAS_GENERATED_BY.rel]: referenceTo(SEQ_PATH_LABEL, written.step),
		body: text,
		...(stated?.start ? { startedAtTime: stated.start } : {}),
		...(stated?.end ? { endedAtTime: stated.end } : {}),
		...stated?.edges,
	});
	await readTypedLinks(store, vocab, { label: NOTE_LABEL, id: noteId }, text, written.at, provenance);
	return noteId;
}

/** The audience edge of a note posted in `audience` as a reply to the record `label` `id`: the edge of the annotated record, which is
 *  posted in that audience, so the note is posted beside the record. Refuses an audience other than the record's. */
async function audienceOfAnnotated(
	store: Pick<IQuadStore, "query" | "readRecords">,
	label: string,
	id: string,
	audience: string,
): Promise<{ edge: Record<string, unknown>; level: AccessLevel }> {
	const [posted, ...others] = await store.query({ subject: id, predicate: LinkRelations.AUDIENCE.rel, namedGraph: label });
	if (posted === undefined || others.length > 0 || posted.object !== audience || posted.objectType === undefined)
		throw new Error(
			`the annotation of ${label} "${id}" states the audience ${audience}, and the record ${posted === undefined ? "isn't posted in one" : `is posted in ${String(posted.object)}`}: a reply is posted in the audience of the record it annotates`,
		);
	const record = await recordOf(store, label, id, AccessQuery.all);
	if (record === undefined)
		throw new Error(
			`the annotation of ${label} "${id}" names a record that the store doesn't hold. A reply in its audience takes that record's level. Write the annotated record first`,
		);
	const level = statedLevel(record[LinkRelations.ACCESS_LEVEL.rel]);
	return { edge: { [LinkRelations.AUDIENCE.rel]: referenceTo(String(posted.objectType), audience) }, level };
}

/** The passage of a record an annotation quotes: the record, the quote with the words around it, and the Body its writer showed, where
 *  it showed one. */
type TAnnotatedPassage = { label: string; id: string; exact: string; prefix?: string; suffix?: string; quoted?: TAnchorSource };

/** Anchors the passage `a` quotes at `at` (an ISO time), titled `label` where one is stated, and each further passage of the record
 *  `links` names, each in the Body of the record that quotes it, and returns the ids of the anchors, the passage's first. Every
 *  annotation of a passage anchors it here. */
async function anchorPassages(
	store: TReadingStore,
	a: TAnnotatedPassage,
	links: readonly TQuoteAnchor[],
	at: string,
	label?: string,
): Promise<{ specificResourceId: string; linkedSpecificResourceIds: string[] }> {
	// A part's own fields, without the annotation's, are what its anchor's selector states.
	const part = { exact: a.exact, ...(a.prefix === undefined ? {} : { prefix: a.prefix }), ...(a.suffix === undefined ? {} : { suffix: a.suffix }) };
	const bodies = await quotedBodiesOf(store, a);
	const [source, ...linked] = [part, ...links].map((quoted) => anchorSourceOf(a, bodies, quoted, a.quoted));
	if (source === undefined) throw new Error(`the annotation of ${a.label} "${a.id}" doesn't state the passage it anchors`);
	const { specificResourceId } = await anchorPart(store, source, part, at, label === undefined ? undefined : { label });
	const linkedSpecificResourceIds: string[] = [];
	for (const [index, link] of links.entries()) {
		const linkSource = linked[index];
		if (linkSource === undefined) throw new Error(`the annotation of ${a.label} "${a.id}" doesn't read the Body of its link ${index}`);
		linkedSpecificResourceIds.push((await anchorPart(store, linkSource, link, at)).specificResourceId);
	}
	return { specificResourceId, linkedSpecificResourceIds };
}

/** Writes a W3C Web Annotation anchored in (label, id): the anchor passage (oa:hasTarget), the note and, for a linking
 *  annotation, each further anchored passage the note cross-references (oa:hasBody linksTo). The quote carries optional
 *  prefix and suffix context so the annotated passage resolves to one occurrence. Every annotate variant calls it. */
export async function writeAnnotation(
	store: TReadingStore,
	vocab: TLinkVocabulary,
	written: TNoteWriter,
	a: TAnnotatedPassage & { text: string; at?: string; until?: string; links?: TQuoteAnchor[]; audience?: string },
): Promise<{ noteId: string; specificResourceId: string; linkedSpecificResourceIds?: string[] }> {
	// `at` and `until` bound the period the note describes, such as a milestone's week. They are stored as
	// startedAtTime and endedAtTime so time-placed views such as gantt show the note over its period. `generatedAtTime`
	// holds the time the record was written. The two are different facts.
	// The anchored passage is titled by the note's text, by the same rule that titles a Note. Every view then shows
	// the anchor as the note's statement and not as the bare quote.
	const { specificResourceId, linkedSpecificResourceIds } = await anchorPassages(store, a, a.links === undefined ? [] : a.links, written.at, textName(a.text));
	const reference = (id: string) => referenceTo(SPECIFIC_RESOURCE_LABEL, id);
	const links = linkedSpecificResourceIds.length === 0 ? {} : { [LinkRelations.LINKS_TO.rel]: linkedSpecificResourceIds.map(reference) };
	const posted = a.audience === undefined ? undefined : await audienceOfAnnotated(store, a.label, a.id, a.audience);
	const edges = { [LinkRelations.TARGET.rel]: reference(specificResourceId), ...links, ...(posted === undefined ? {} : posted.edge) };
	// A reply posted in an audience is held at the level of the record it replies to, so it reaches that audience's readers alone.
	const write = () => createNote(store, vocab, written, a.text, { start: a.at, end: a.until, edges });
	const noteId = await (posted === undefined ? write() : runWritingAt(posted.level, write));
	await assertNoteGrounded(store, noteId);
	return { noteId, specificResourceId, ...(linkedSpecificResourceIds.length > 0 ? { linkedSpecificResourceIds } : {}) };
}

/** Writes a Tagging (`oa:tagging`) at `at` (an ISO time) of the passage of (label, id) that `a` quotes with the Concept `a.concept`
 *  names, which the store holds, and returns its id and its anchor's. The anchor and the tagging take the level of the record, as a tag of the record does, and the store
 *  states the tagging's maker, the caller, so a reader tags a passage with a concept once. Refuses a record the store doesn't hold. */
export async function writeTagging(store: TReadingStore, a: TAnnotatedPassage & { concept: string }, at: string): Promise<{ taggingId: string; specificResourceId: string }> {
	const record = await recordOf(store, a.label, a.id, AccessQuery.all);
	if (record === undefined) throw new Error(`the tag of a passage of ${a.label} "${a.id}" names a record the store doesn't hold. Write the record first`);
	const level = statedLevel(record[LinkRelations.ACCESS_LEVEL.rel]);
	return runWritingAt(level, async () => {
		const { specificResourceId } = await anchorPassages(store, a, [], at);
		const taggingId = await store.merge({
			"@type": TAGGING_LABEL,
			[LinkRelations.GENERATED_AT_TIME.rel]: at,
			motivatedBy: OA_TAGGING,
			[LinkRelations.ACCESS_LEVEL.rel]: level,
			[LinkRelations.TARGET.rel]: referenceTo(SPECIFIC_RESOURCE_LABEL, specificResourceId),
			[LinkRelations.HAS_BODY.rel]: referenceTo(CONCEPT_LABEL, a.concept),
		});
		return { taggingId, specificResourceId };
	});
}
