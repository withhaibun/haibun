/**
 * Writes the discourse records whose writes read records: a Note with its markdown body, a W3C Web Annotation, and the
 * statements a text's typed links state, as a Reading of the text that undoes the previous Reading of the same text. Reads
 * the previous Reading and each link's target through the read of records.
 */
import { fromJsonText } from "../../domains/json-text.js";
import {
	NOTE_LABEL,
	LinkRelations,
	REL_RANGE,
	type AccessLevel,
	statedLevel,
	READING_LABEL,
	ReadingSchema,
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
	Access,
	AccessQuery,
	broadestOf,
} from "../../domains/resources.js";
import { OA_TAGGING } from "../../domains/vocabularies.js";
import { featureScopeFacts, NOTHING_STATED, textPrerequisites, textStatements, type TTextStatements } from "../../mdld/derivations/statements.js";
import { type TDocumentLocation } from "../../mdld/derivations/link-resolution.js";
import { DECLARED_ROW_TERMS, declarationAnchor, type TLinkedType, type TLinkVocabulary } from "../../mdld/domains/typed-links.js";
import { individualRemedy, partRemedy, typeCollectionRemedy, type TIndividualAddress } from "../../domains/references.js";
import { REFUSAL_CAUSE, RefusalError } from "../../domains/refusal-terms.js";
import { ACCESS_BROADEST_FIRST, readMoreWidely } from "../../domains/access-levels.js";
import { heldLevels, recordOf, recordsNamed, type TRecordReader } from "./record-reads.js";
import { writeAll } from "./write-many.js";
import { runReadingAsTheInstance } from "../../domains/capability-context.js";
import { anchorSourceOf, quotedBodiesOf } from "./anchor-digests.js";
import type { IQuadStore } from "../../steps/ports.js";
import { curieOf, keptLevel, referencedNames, referenceTo, WRITE_VERB, type TRecordName, type TUnitWrite } from "../domains/unit.js";

/** The store a reading writes and reads: the discourse writes and the read of records. */
type TReadingStore = TDiscourseStore & TRecordReader & Pick<IQuadStore, "readRecord">;

/** Who writes a note: its author, the time it is written at (an ISO time), and the level it is written at. */
export type TNoteWriter = { readonly author: string; readonly at: string; readonly accessLevel: AccessLevel };

/** Returns a stable reading id per source, so reading the source again replaces the previous reading and doesn't add one per run. */
export function readingIdFor(sourceLabel: string, sourceId: string): string {
	return `reading:${sourceLabel}:${sourceId}`;
}

/** The state of a record a text declares, which the text alone writes, and the state a write by hand requires. */
export const DECLARED_STATE = { declared: "declared by a text", undeclared: "not declared by a text" } as const;

/** How a refusal states the row of a text its caller doesn't read. */
export const DECLARED_BY_AN_UNREAD_TEXT = "a row of a text this call doesn't read";

/** A text that declares a record, by the reading of it that wrote the record. */
export type TDeclaringText = { readonly reading: string; readonly text: TRecordName };

/** Returns the text whose reading wrote each record of `names`, by its typed CURIE, where a reading of a text wrote it: one read of each
 *  type's records and one of their readings, so a text that declares many records reads their writers at once. */
export async function declaringTexts(store: TRecordReader, names: readonly TRecordName[]): Promise<ReadonlyMap<string, TDeclaringText>> {
	const readingOf = [...(await recordsNamed(store, names, AccessQuery.all))].flatMap(([curie, vertex]) =>
		referencedNames(vertex[LinkRelations.WAS_STATED_BY.rel]).flatMap(({ label, id }) => (label === READING_LABEL ? [[curie, { label, id }] as const] : [])),
	);
	const readings = await recordsNamed(
		store,
		readingOf.map(([, reading]) => reading),
		AccessQuery.all,
	);
	return new Map(
		readingOf.map(([curie, reading]) => {
			const [text] = referencedNames(readings.get(curieOf(reading))?.[LinkRelations.USED.rel]);
			if (text === undefined) throw new Error(`the reading ${reading.id} that wrote ${curie} has no link to the text it read`);
			return [curie, { reading: reading.id, text }];
		}),
	);
}

/** Returns the text whose reading wrote the record `name`, or undefined where a reading of a text didn't write it. A Reading is confidential, so
 *  it is read as the instance reads it: the text is the record's one writer whether or not the caller reads its Reading. */
export const declaringText = async (store: TRecordReader, name: TRecordName): Promise<TDeclaringText | undefined> =>
	(await runReadingAsTheInstance(() => declaringTexts(store, [name]))).get(curieOf(name));

/** Returns the refusal of a write of the record `name`, which the text `text` declares: the text is the one writer of the records it
 *  declares. The remedy opens the row of the text that declares the record, where a change of the record is a change of the row and a
 *  reading of the text again. A caller that doesn't read the text isn't told which text it is, and the remedy opens the record. */
export async function declaredRefusal(store: TRecordReader, name: TRecordName, text: TRecordName, why: string): Promise<RefusalError> {
	const record = { persistedAs: name.label, id: name.id };
	const row = declarationAnchor(record);
	const [declaring, remedy] = (await heldLevels(store, [text])).has(curieOf(text))
		? [`the row ${row} of ${curieOf(text)}`, partRemedy({ persistedAs: text.label, id: text.id }, { exact: row })]
		: [DECLARED_BY_AN_UNREAD_TEXT, individualRemedy(record)];
	return new RefusalError(
		{ cause: REFUSAL_CAUSE.lifecycle, record, state: DECLARED_STATE.declared, requires: [DECLARED_STATE.undeclared] },
		remedy,
		`${curieOf(name)} is declared by ${declaring}, which is its one writer: ${why}. Change the row, and read the text again`,
	);
}

/** Returns the key of what a reading states, by which two readings of a text that state the same link, record or reference are found to. */
const statementKey = (stated: TStatedRecord): string =>
	stated.kind === "edge" ? `${curieOf({ label: stated.sLabel, id: stated.s })} ${stated.rel} ${curieOf({ label: stated.oLabel, id: stated.o })}` : curieOf(stated);

/** Removes each of `retracted`, which a text stated and no longer states: its edges, then its records, and each reference that no edge reaches any more. */
async function retract(store: TReadingStore, retracted: readonly TStatedRecord[]): Promise<void> {
	// An edge is retracted before the records, so a reference the reading wrote is removed once no edge reaches it.
	for (const record of retracted)
		if (record.kind === "edge") await store.remove({ label: record.sLabel, id: record.s, edge: { rel: record.rel, to: { label: record.oLabel, id: record.o } } });
	for (const record of retracted) {
		if (record.kind === "individual") await store.remove({ label: record.label, id: record.id });
		else if (record.kind === "reference") await store.remove({ label: record.label, id: record.id, reference: true });
	}
}

/** Returns the level a reading writes a record of a type at: the text's level where the type declares it, else the most widely read
 *  level of the type that isn't read more widely than the text, so a reader of that level reads the text. A type whose levels are each
 *  read more widely than the text's gets its least widely read level. */
// X-DECISION: a record a text states is written at the text's level bounded by its type's levels, never read more widely than the text
// unless the type declares no level as narrow as the text's.
export function levelWithin(textLevel: AccessLevel, levels: readonly AccessLevel[]): AccessLevel {
	const within = ACCESS_BROADEST_FIRST.filter((level) => levels.includes(level) && !readMoreWidely(level, textLevel));
	return within.at(-1) ?? broadestOf(levels);
}

/** Returns the type `persistedAs` as the grammar reads it. Throws where the vocabulary doesn't declare it, since a statement names a
 *  record of a persisted type. */
function linkedType(vocab: TLinkVocabulary, persistedAs: string): TLinkedType {
	const type = vocab.typeOf(persistedAs);
	if (type === undefined) throw new Error(`${persistedAs} isn't a persisted type, so a text can't declare a record of that type`);
	return type;
}

/** Returns the field of `type` a vocabulary term maps to. Throws where the type doesn't map it. */
function fieldOfTerm(type: TLinkedType, persistedAs: string, term: string): string {
	const field = type.fieldOf(term);
	if (field === undefined) throw new Error(`the type ${persistedAs} has no field for the term ${term}, which a record declared in a text uses`);
	return field;
}

/**
 * Writes the records a text's rows declare and the facts its links state.
 *
 * Every statement connects two records of registered types. One is the text, which is already a record of its own type, or a record
 * one of its rows declares (`textStatements`). The other is the individual its link names by `#Type:id`. The persisted-type registry
 * defines the link targets. An untyped link to an absent record is prose and doesn't state a fact. A typed link to an absent record
 * writes a reference in its place, which a later write of the record replaces, and a typed link that names a part of an absent
 * record is refused, since a part is anchored in the record's text. A typed link's part is a passage or a fragment of media.
 * `anchorPart` anchors it on the W3C Web Annotation types and labels it with the link text.
 *
 * A record a row declares and a reference are each written at the level of the text, narrowed to the broadest level its type declares,
 * so a reader who doesn't read the text doesn't read what it states either, and each write passes the store's gate of the writer's
 * levels. A row's record names the reading as its `hbn:wasStatedBy`, which makes the text its one writer: a row of another text
 * that declares it, and a row that declares a record written by hand, are refused.
 *
 * A Reading records what it read (`prov:used`), the step that read it and every statement it made, and each anchor it wrote
 * links it through `hbn:wasStatedBy`. Reading a rewritten text then undoes the previous reading and leaves statements
 * asserted by hand unchanged. The Reading, each anchor and each declared record state `at` (an ISO time) as their `generatedAtTime`.
 * The Reading is held at confidential, the one level its type declares, each anchor at the text's level, and an edge a link writes from a
 * record states the level the store holds the record at. A text read as a `document` names records by links a markdown renderer follows.
 *
 * The reading hands the store its writes as two batches of units, so the store states the reads and the writes of a reading once: the
 * records its rows declare, then the references for the records its links name that the store doesn't hold and the edges those links state,
 * one unit per record and relation. The declared records are the first batch because an anchor is written into the record it names, which
 * may be one the text declares; the references and edges are the second because an edge may reach a record a reference of the same batch
 * writes, and an anchor is written between them, into a record the store already holds or one the first batch wrote. The level of a record
 * an edge starts from is read before its batch is sent, or taken from the levels the reading set for the records it writes, so no level of
 * a unit the batch hasn't written yet is read from the store. The reading's own two writes, which name what the text stated before and then state what it states,
 * stay single: a statement the store refuses throws before the reading states any, so a reading that stopped partway states none.
 */
export async function readTypedLinks(
	store: TReadingStore,
	vocab: TLinkVocabulary,
	source: { label: string; id: string },
	markdown: string | undefined,
	at: string,
	provenance?: { seqPath?: string; statements?: TTextStatements; document?: TDocumentLocation },
): Promise<{ readingId: string; statements: number } | undefined> {
	const readingId = readingIdFor(source.label, source.id);
	// A caller that already parsed the text passes its statements, so a prose line is parsed once.
	const { declared, facts, labels } = provenance?.statements ?? (markdown ? textStatements(markdown, vocab, provenance?.document) : NOTHING_STATED);
	const declaredNames = declared.map(({ persistedAs, id }) => ({ label: persistedAs, id }));
	// C-DECISION: the text's previous Reading, and who writes each record its rows declare, are read as the instance reads them. A Reading is
	// confidential, so a writer that doesn't read confidential records reads its own text again, and doesn't take over a record another text declares.
	const [writers, before, prior] = await runReadingAsTheInstance(() =>
		Promise.all([
			declaringTexts(store, declaredNames),
			heldLevels(store, declaredNames),
			store.readRecord({ label: READING_LABEL, schema: ReadingSchema }, readingId, AccessQuery.all),
		]),
	);
	for (const name of declaredNames) {
		const writer = writers.get(curieOf(name));
		if (writer !== undefined && writer.reading !== readingId) throw await declaredRefusal(store, name, writer.text, `the text ${curieOf(source)} declares it as well`);
		// X-DECISION: a text doesn't take over a record written by hand; the record is removed first, or the row is.
		if (writer === undefined && before.get(curieOf(name)) !== undefined)
			throw new RefusalError(
				{ cause: REFUSAL_CAUSE.lifecycle, record: { persistedAs: name.label, id: name.id }, state: DECLARED_STATE.undeclared, requires: [DECLARED_STATE.declared] },
				individualRemedy({ persistedAs: name.label, id: name.id }),
				`${curieOf(name)} is a record written by hand, and the text ${curieOf(source)} declares it. Remove the record, or the row that declares it`,
			);
	}
	const reading = { label: READING_LABEL, id: readingId };
	const declares = new Set(declaredNames.map(curieOf));
	const statedBefore = prior === undefined ? [] : prior.stated.map((entry) => fromJsonText(StatedRecordSchema).parse(entry));
	if (declared.length === 0 && facts.length === 0) {
		if (prior === undefined) return undefined;
		await retract(store, statedBefore);
		await store.remove(reading);
		return undefined;
	}
	// The reading names its text, what the text stated before and the records it declares before it writes any, so a reading that stops partway is one its
	// text reads again, and that later reading removes what the text no longer states.
	const declaring: TStatedRecord[] = declared.map(({ persistedAs, id }) => ({ kind: "individual", label: persistedAs, id }));
	await store.merge({
		"@type": READING_LABEL,
		id: readingId,
		[LinkRelations.ACCESS_LEVEL.rel]: Access.confidential,
		[LinkRelations.GENERATED_AT_TIME.rel]: at,
		seqPath: provenance?.seqPath ?? null,
		stated: [...statedBefore, ...declaring].map((record) => JSON.stringify(record)),
		[LinkRelations.USED.rel]: referenceTo(source.label, source.id),
	});
	// A record whose row the text no longer holds is removed before a link of the text is written, so a link that still names it reaches a reference in its place.
	await retract(
		store,
		statedBefore.filter((record) => record.kind === "individual" && record.label !== SPECIFIC_RESOURCE_LABEL && !declares.has(curieOf(record))),
	);
	const stated: TStatedRecord[] = [];
	const linked = facts
		.flatMap(({ target, subject }) => [target, ...(subject === undefined ? [] : [subject])])
		.map(({ persistedAs, id }) => ({ label: persistedAs, id }))
		.filter((name) => !declares.has(curieOf(name)));
	// The text and each record its links name that no row of it declares, as the store holds them before the reading writes.
	const held = await heldLevels(store, [source, ...linked]);
	const textLevel = held.get(curieOf(source));
	if (textLevel === undefined) throw new Error(`${curieOf(source)} isn't in the store, so its links aren't read`);
	const levelFor = (persistedAs: string): AccessLevel => levelWithin(textLevel, linkedType(vocab, persistedAs).levels);
	// Each record an edge may reach, by typed CURIE: those held, those the rows declare and each reference the reading writes.
	const reachable = new Set([...held.keys(), ...declares]);
	// The records the text's rows declare are units of one batch, written before the reading anchors a passage or links a record: an
	// anchor is written into the record it names, and an edge starts from a record the text may declare in this very batch.
	const declaredWrites: TUnitWrite[] = [];
	for (const record of declared) {
		const type = linkedType(vocab, record.persistedAs);
		const field = (term: string) => fieldOfTerm(type, record.persistedAs, term);
		// A field of the row's terms, or of a label its text declares, that the row no longer states is removed, so the record holds what the row states.
		const literal = labels.filter(({ rel }) => vocab.relRange(rel) !== REL_RANGE.iri).map(({ rel }) => rel);
		const unstated = [DECLARED_ROW_TERMS.description, DECLARED_ROW_TERMS.status, ...literal]
			.map((term) => type.fieldOf(term))
			.filter((name): name is string => name !== undefined && record.fields[name] === undefined);
		const partOf = record.partOf === undefined ? {} : { [field(DECLARED_ROW_TERMS.partOf)]: referenceTo(record.partOf.persistedAs, record.partOf.id) };
		declaredWrites.push({
			verb: WRITE_VERB.merge,
			node: {
				"@type": record.persistedAs,
				[type.id]: record.id,
				...Object.fromEntries(unstated.map((name) => [name, null])),
				...record.fields,
				...partOf,
				[LinkRelations.GENERATED_AT_TIME.rel]: at,
				[LinkRelations.ACCESS_LEVEL.rel]: levelFor(record.persistedAs),
				[LinkRelations.WAS_STATED_BY.rel]: referenceTo(READING_LABEL, readingId),
			},
		});
		stated.push({ kind: "individual", label: record.persistedAs, id: record.id });
		if (record.partOf !== undefined)
			stated.push({ kind: "edge", s: record.id, sLabel: record.persistedAs, rel: field(DECLARED_ROW_TERMS.partOf), o: record.partOf.id, oLabel: record.partOf.persistedAs });
	}
	await writeAll(store, declaredWrites);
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
			accessLevel: textLevel,
			...(linkText ? { label: linkText } : {}),
			statedBy: reading,
		});
		const written = { label: SPECIFIC_RESOURCE_LABEL, id: specificResourceId };
		stated.push({ kind: "individual", ...written });
		return written;
	};
	// A reference for each record a link names that the store doesn't hold, and one unit per record and relation for the edges the links
	// state, wait for one batch after the anchors: an edge may reach a record a reference of the same batch writes.
	const references: TUnitWrite[] = [];
	const edgesOf = new Map<string, { subject: TRecordName; rel: string; targets: TRecordName[] }>();
	for (const fact of facts) {
		const named = { label: fact.target.persistedAs, id: fact.target.id };
		if (!reachable.has(curieOf(named))) {
			if (!fact.typed) continue;
			const address = { persistedAs: named.label, id: named.id };
			// A part is anchored in the text of the record it names, so a link to a part of an absent record is refused.
			if (fact.target.anchor !== undefined)
				throw new RefusalError(
					{ cause: REFUSAL_CAUSE.unheld, ref: address },
					typeCollectionRemedy(named.label),
					`typed link "${fact.linkText ?? fact.rel}" names a part of ${named.label} "${named.id}", which isn't a record that exists, so the part isn't anchored in its text. Write that record first`,
				);
			// A record the store holds and the text's writer doesn't read isn't among those read, so the write keeps the level it is held at.
			references.push({ verb: WRITE_VERB.merge, node: { "@type": named.label, "@id": named.id, [LinkRelations.ACCESS_LEVEL.rel]: keptLevel(levelFor(named.label)) } });
			reachable.add(curieOf(named));
			const { definedBy } = fact.target;
			stated.push({ kind: "reference", ...named, ...(definedBy === undefined ? {} : { [LinkRelations.IS_DEFINED_BY.rel]: { label: definedBy.persistedAs, id: definedBy.id } }) });
		}
		// Only a typed link anchors its passage. An untyped link derives only the record-level edge, and its passage stays
		// in the link, so plain cross-references don't add anchor records.
		const target = fact.typed && fact.target.anchor ? await anchored(named, fact.target.anchor, fact.linkText) : named;
		const subject = fact.subject === undefined ? source : { label: fact.subject.persistedAs, id: fact.subject.id };
		const key = `${curieOf(subject)} ${fact.rel}`;
		const link = edgesOf.get(key) ?? { subject, rel: fact.rel, targets: [] };
		edgesOf.set(key, link);
		if (!link.targets.some((each) => each.label === target.label && each.id === target.id)) link.targets.push(target);
		stated.push({ kind: "edge", s: subject.id, sLabel: subject.label, rel: fact.rel, o: target.id, oLabel: target.label });
	}
	const edges: TUnitWrite[] = [...edgesOf.values()].map(({ subject, rel, targets }) => {
		// A record several links of one relation reach states each target it reaches as one field's values.
		const reached = targets.map((each) => referenceTo(each.label, each.id));
		return {
			verb: WRITE_VERB.merge,
			node: { "@type": subject.label, "@id": subject.id, [LinkRelations.ACCESS_LEVEL.rel]: keptLevel(), [rel]: reached.length === 1 ? reached[0] : reached },
		};
	});
	await writeAll(store, [...references, ...edges]);
	// C-DECISION: what the text still states stays as the store holds it, so a second reading of an unchanged text changes no record that the text names, and a record's latest writer is the
	// reading that changed it. What the text no longer states is removed once the rest is written, since an anchor's id is drawn from the passage as the store holds it.
	const still = new Set(stated.map(statementKey));
	await retract(
		store,
		statedBefore.filter((record) => !still.has(statementKey(record))),
	);
	// The reading states its own statements only once the store wrote every one of them. A unit the store refused throws before this write, so a reading that stopped partway still
	// names what the text stated before, and the reading of the text again removes what it no longer states.
	await store.merge({ "@type": READING_LABEL, id: readingId, [LinkRelations.ACCESS_LEVEL.rel]: Access.confidential, stated: stated.map((record) => JSON.stringify(record)) });
	return { readingId, statements: stated.filter((d) => d.kind === "edge").length };
}

/** The records that conform to `feature` (a `conformsTo` edge reaches it), each as its type and id. */
const conformingTo = async (store: Pick<TDiscourseStore, "query">, feature: TRecordName): Promise<TIndividualAddress[]> =>
	(await store.query({ predicate: LinkRelations.CONFORMS_TO.rel, object: feature.id }))
		.filter(({ objectType }) => objectType === feature.label)
		.map(({ namedGraph, subject }) => ({ persistedAs: namedGraph, id: subject }));

/** Reads a feature's prose line as a text at `at` (an ISO time): its links become facts about the prose step, whose record `step`
 *  names. A prerequisite or a conformance the line states is stated again of `feature`, the record of the feature's waypoints, and of
 *  each record that conforms to it, so a traversal from the feature or from such a record reaches it in one edge. A run that holds no
 *  record of the feature's waypoints states them of the step alone. Prose without a statement leaves the records as they are, and the statements parsed here pass to `readTypedLinks`, so the text is parsed once.
 *  Returns the records the line states as prerequisites of the feature as a whole. */
export async function readProseLinks(
	store: TReadingStore,
	vocab: TLinkVocabulary,
	source: { label: string; id: string },
	prose: string,
	step: string,
	at: string,
	feature?: TRecordName,
): Promise<TIndividualAddress[]> {
	const { declared, facts, labels } = textStatements(prose, vocab);
	if (facts.length === 0 && declared.length === 0) return [];
	const holders = feature === undefined ? [] : [{ persistedAs: feature.label, id: feature.id }, ...(await conformingTo(store, feature))];
	await readTypedLinks(store, vocab, source, prose, at, { seqPath: step, statements: { declared, labels, facts: [...facts, ...featureScopeFacts(facts, holders)] } });
	return textPrerequisites(facts);
}

/** Creates a Note individual that owns its markdown body as a Body, with the period it describes and the edges `stated` adds,
 *  and returns its id, which the step in progress, its author and its text derive. `written.at` (an ISO time) is the Note's `generatedAtTime`. The `note` and `annotate` acts both call it. `name` titles the node by the truncated note text and not by its id. The
 *  note is markdown, so readTypedLinks derives the facts its links state with the Note as their subject, or records `provenance.statements`
 *  in their place. */
export async function createNote(
	store: TReadingStore,
	vocab: TLinkVocabulary,
	written: TNoteWriter,
	text: string,
	stated?: { start?: string; end?: string; edges?: Readonly<Record<string, unknown>> },
	provenance?: { seqPath?: string; statements?: TTextStatements },
): Promise<string> {
	const noteId = await store.create({
		"@type": NOTE_LABEL,
		author: written.author,
		[LinkRelations.ACCESS_LEVEL.rel]: written.accessLevel,
		[LinkRelations.GENERATED_AT_TIME.rel]: written.at,
		body: text,
		...(stated?.start ? { startedAtTime: stated.start } : {}),
		...(stated?.end ? { endedAtTime: stated.end } : {}),
		...stated?.edges,
	});
	await readTypedLinks(store, vocab, { label: NOTE_LABEL, id: noteId }, text, written.at, provenance);
	return noteId;
}

/** The refusal of a reply addressed to an audience other than the one its annotated record is posted in, which names the record's audience, if it has one. */
export const replyAudienceRefusal = (label: string, id: string, audience: string, postedIn: string | undefined): string =>
	`the annotation of the ${label} "${id}" is addressed to the audience ${audience}, but that record ${postedIn === undefined ? "isn't posted in any audience" : `is posted in ${postedIn}`}. A reply must be posted in the same audience as the record it annotates.`;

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
		throw new Error(replyAudienceRefusal(label, id, audience, posted === undefined ? undefined : String(posted.object)));
	const record = await recordOf(store, label, id, AccessQuery.all);
	if (record === undefined)
		throw new Error(
			`the annotation of the ${label} "${id}" refers to a record that isn't in the store. A reply posted in an audience is written at that record's access level, so write the annotated record first.`,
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
	stated: { accessLevel: AccessLevel; label?: string },
): Promise<{ specificResourceId: string; linkedSpecificResourceIds: string[] }> {
	// A part's own fields, without the annotation's, are what its anchor's selector states.
	const part = { exact: a.exact, ...(a.prefix === undefined ? {} : { prefix: a.prefix }), ...(a.suffix === undefined ? {} : { suffix: a.suffix }) };
	const bodies = await quotedBodiesOf(store, a);
	const [source, ...linked] = [part, ...links].map((quoted) => anchorSourceOf(a, bodies, quoted, a.quoted));
	if (source === undefined) throw new Error(`the annotation of the ${a.label} "${a.id}" doesn't give the passage it anchors`);
	const { specificResourceId } = await anchorPart(store, source, part, at, stated);
	const linkedSpecificResourceIds: string[] = [];
	for (const [index, link] of links.entries()) {
		const linkSource = linked[index];
		if (linkSource === undefined) throw new Error(`no Body was found for link ${index} of the annotation of the ${a.label} "${a.id}"`);
		linkedSpecificResourceIds.push((await anchorPart(store, linkSource, link, at, { accessLevel: stated.accessLevel })).specificResourceId);
	}
	return { specificResourceId, linkedSpecificResourceIds };
}

/** Writes a W3C Web Annotation anchored in (label, id): the anchor passage (oa:hasTarget), the note and, for a linking
 *  annotation, each further anchored passage the note cross-references (dcterms:references linksTo). The quote carries optional
 *  prefix and suffix context so the annotated passage resolves to one occurrence. `statements` is what the note's text states, where
 *  its writer didn't write the text itself. Every annotate variant calls it. */
export async function writeAnnotation(
	store: TReadingStore,
	vocab: TLinkVocabulary,
	written: TNoteWriter,
	a: TAnnotatedPassage & { text: string; at?: string; until?: string; links?: TQuoteAnchor[]; audience?: string; statements?: TTextStatements },
): Promise<{ noteId: string; specificResourceId: string; linkedSpecificResourceIds?: string[] }> {
	// `at` and `until` bound the period the note describes, such as a milestone's week. They are stored as
	// startedAtTime and endedAtTime so time-placed views such as gantt show the note over its period. `generatedAtTime`
	// holds the time the record was written. The two are different facts.
	// The anchored passage is titled by the note's text, by the same rule that titles a Note. Every view then shows
	// the anchor as the note's statement and not as the bare quote.
	// A reply posted in an audience is held at the level of the record it replies to, so it reaches that audience's readers alone. Its
	// anchors are held at the note's level.
	const posted = a.audience === undefined ? undefined : await audienceOfAnnotated(store, a.label, a.id, a.audience);
	const accessLevel = posted === undefined ? written.accessLevel : posted.level;
	const { specificResourceId, linkedSpecificResourceIds } = await anchorPassages(store, a, a.links === undefined ? [] : a.links, written.at, {
		accessLevel,
		label: textName(a.text),
	});
	const reference = (id: string) => referenceTo(SPECIFIC_RESOURCE_LABEL, id);
	const links = linkedSpecificResourceIds.length === 0 ? {} : { [LinkRelations.LINKS_TO.rel]: linkedSpecificResourceIds.map(reference) };
	const edges = { [LinkRelations.TARGET.rel]: reference(specificResourceId), ...links, ...(posted === undefined ? {} : posted.edge) };
	const noteId = await createNote(
		store,
		vocab,
		{ ...written, accessLevel },
		a.text,
		{ start: a.at, end: a.until, edges },
		a.statements === undefined ? undefined : { statements: a.statements },
	);
	await assertNoteGrounded(store, noteId);
	return { noteId, specificResourceId, ...(linkedSpecificResourceIds.length > 0 ? { linkedSpecificResourceIds } : {}) };
}

/** The refusal of a tag of a passage of the record `label` `id`, which the store doesn't hold. */
export const passageOfMissingRecordRefusal = (label: string, id: string): string =>
	`a passage of the ${label} "${id}" can't be tagged because that record isn't in the store. Write the record first.`;

/** Writes a Tagging (`oa:tagging`) at `at` (an ISO time) of the passage of (label, id) that `a` quotes with the Concept `a.concept`
 *  names, which the store holds, and returns its id and its anchor's. The anchor and the tagging take the level of the record, as a tag of the record does, and the store
 *  states the tagging's maker, the caller, so a reader tags a passage with a concept once. Refuses a record the store doesn't hold. */
export async function writeTagging(store: TReadingStore, a: TAnnotatedPassage & { concept: string }, at: string): Promise<{ taggingId: string; specificResourceId: string }> {
	const record = await recordOf(store, a.label, a.id, AccessQuery.all);
	if (record === undefined) throw new Error(passageOfMissingRecordRefusal(a.label, a.id));
	const level = statedLevel(record[LinkRelations.ACCESS_LEVEL.rel]);
	const { specificResourceId } = await anchorPassages(store, a, [], at, { accessLevel: level });
	const taggingId = await store.merge({
		"@type": TAGGING_LABEL,
		[LinkRelations.GENERATED_AT_TIME.rel]: at,
		motivatedBy: OA_TAGGING,
		[LinkRelations.ACCESS_LEVEL.rel]: level,
		[LinkRelations.TARGET.rel]: referenceTo(SPECIFIC_RESOURCE_LABEL, specificResourceId),
		[LinkRelations.HAS_BODY.rel]: referenceTo(CONCEPT_LABEL, a.concept),
	});
	return { taggingId, specificResourceId };
}
