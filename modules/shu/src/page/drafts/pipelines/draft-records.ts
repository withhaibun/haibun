/**
 * The records of one text's draft, which a page reads and writes by the calls that every record is read and written by (collab-crdt.md): a
 * draft and an update are created through the create call the text's record offers, the text is written through the record's edit call, and an
 * update is removed through the call its type declares. The page reads them from the instance alone, since the page's own copy may lack an update
 * and holds a long value cut.
 */
import { instructed } from "@haibun/core/lib/domains/refusal-terms.js";
import * as z from "zod";
import { recordTimeMs } from "@haibun/core/lib/actuality/domains/record-time.js";
import { bodyDigestOf, formsOfBody, keptBodyFields } from "@haibun/core/lib/records/derivations/bodies.js";
import { BodyTextSchema } from "@haibun/core/lib/records/domains/body.js";
import { AccessQuery, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { BODY_LABEL, REVISION_LABEL, TEXT_DRAFT_LABEL, TEXT_DRAFT_UPDATE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { changeOfUpdate, DRAFT_SOURCE, TextDraftSchema, TextDraftUpdateSchema, UPDATE_DRAFT, UPDATE_WRITER, type TTextDraftUpdate } from "@haibun/core/lib/domains/text-draft.js";
import { LinkRelations, RevisionSchema, SOURCE_DIGEST, statedLevel } from "@haibun/core/lib/domains/resources.js";
import { MAX_PAGE_ROWS, RECORD_REL, type TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import { MODIFIER } from "@haibun/core/lib/domains/modifiers.js";
import { MAX_REACHING_RECORDS, pageBound, recordFieldsOf } from "@haibun/core/lib/quad-types.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { EDGES_FIELD, type TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { isServerUnreachable, PROVE_KEY } from "@haibun/core/lib/rpc-wire.js";
import { CREATE_PARAM } from "../../domains/claims.js";
import { PageRefused } from "../../domains/refusal.js";
import { callsAmongLinksOf } from "../../derivations/card-model.js";
import { refusalOf } from "../../derivations/refusal.js";
import type { TPageQuery } from "../../pipelines/read-records.js";
import type { TDraftedText } from "../domains/draft-session.js";
import type { THeldText } from "../derivations/draft-state.js";
import type { TDraftRead, TDraftRecordsPort, TReached, TSentUpdate, TWrittenUpdate } from "../ports.js";

/** The page's calls that a draft's records are read and written by. Each throws the instance's refusal, or the failure to reach it. */
export type TDraftCalls = {
	/** Reads a record from the instance, with the calls it offers. */
	record(name: TRecordName): Promise<TIndividualWithEdges>;
	/** Reads the rows a query names from the instance. */
	rows(query: TPageQuery): Promise<readonly Record<string, unknown>[]>;
	/** Calls a write and returns the id of the record it wrote. */
	write(link: TCallLink): Promise<string>;
	/** Returns the call that a type declares under `rel` for its record `id`. */
	offered(label: string, id: string, rel: string): TCallLink | undefined;
	/** The media type of the content field that holds the text. */
	mediaType: string;
	/** Returns the id of the record a link names. */
	idOf(record: Record<string, unknown>): string | undefined;
};

/** The refusal of a write whose call the instance doesn't offer the page's key. */
export const unofferedRefusal = (rel: string, { label, id }: TRecordName): string => `the ${label} "${id}" doesn't offer this page's key its ${rel} call`;
/** The refusal of a text the page's key may not read. */
export const withoutTextRefusal = (body: string, mediaType: string): string => `the text "${body}" holds no ${mediaType} that this page's key may read`;

/** The refusal of a text with more records of a type than one read returns, whose draft can't be computed from a part of them. */
export const tooManyRefusal = (label: string, body: string): string => `the text "${body}" has ${MAX_PAGE_ROWS} or more ${label} records, more than this page reads`;

/** What a row states of each edge of its record (`EDGES_FIELD`). */
const EdgesSchema = z.array(z.object({ type: z.string(), target: z.record(z.string(), z.unknown()) }));

/** What a list of updates states of each. */
const ListedSchema = z.object({ id: z.string(), [SOURCE_DIGEST]: z.string() });
/** What the page reads of an update that its type may refuse. */
const WrittenSchema = ListedSchema.extend({ [UPDATE_DRAFT]: z.string(), [DRAFT_SOURCE]: z.string(), generatedAtTime: z.string() });

/** Returns the change an update states, or the save. */
function statedBy({ nonce, update, digest, saved }: TTextDraftUpdate): Pick<TWrittenUpdate, "change" | "save"> {
	if (update === undefined) return digest === undefined || saved === undefined ? {} : { save: { digest, holds: new Set(saved) } };
	const change = changeOfUpdate({ nonce, update });
	return "refused" in change ? {} : { change };
}

/** The text a record holds: its Body's fields, the form a person edits and its digest, and the level it is held at. */
type TBodyRead = { readonly fields: Readonly<Record<string, unknown>>; readonly text: THeldText; readonly accessLevel: AccessLevel };

/** Returns what `call` returns, or its refusal with whether the instance was reached. */
async function reached<T>(call: () => Promise<T>): Promise<TReached<T>> {
	try {
		return { ok: true, value: await call() };
	} catch (err) {
		return { ok: false, reached: !isServerUnreachable(err), refusal: refusalOf(err) };
	}
}

/** Returns `records` in the order they were written, and those of one time in the order of their ids. A read of the records that reach another is
 *  in the order of their ids, whatever field it states (`readOrder`). */
const inWrittenOrder = <T extends { readonly id: string; readonly generatedAtTime: string }>(records: readonly T[]): T[] =>
	[...records].sort((a, b) => recordTimeMs(a.generatedAtTime) - recordTimeMs(b.generatedAtTime) || (a.id < b.id ? -1 : 1));

/** Makes a new record of the text it is given, which replies where the edited record did. */
export type TForksText = (text: string) => Promise<void>;

export class DraftRecords implements TDraftRecordsPort {
	/** The calls the text's record offers the page's key, read once. */
	#offered: Record<string, TCallLink> | undefined;
	/** The text as the page read it last. */
	#body: TBodyRead | undefined;

	constructor(
		private readonly calls: TDraftCalls,
		private readonly text: TDraftedText,
		/** Makes a new record of a text that replies where the text's record did, where saving an edit of the record forks it. */
		private readonly forks?: TForksText,
	) {}

	read(held: ReadonlySet<string>): Promise<TReached<TDraftRead>> {
		return reached(async () => {
			for (let body = await this.#readBody(); ; ) {
				const found = await this.#readDrafts(body.text, held);
				// A write of the text between the reads leaves them of two texts, so they are read again.
				const after = await this.#readBody();
				if (after.text.digest === body.text.digest) return found;
				body = after;
			}
		});
	}

	updates(ids: readonly string[]): Promise<TReached<readonly TWrittenUpdate[]>> {
		return reached(() => this.#updatesNamed(ids));
	}

	start(id: string, sourceDigest: string): Promise<TReached<void>> {
		return reached(() => this.#create(TEXT_DRAFT_LABEL, { id, [SOURCE_DIGEST]: sourceDigest }));
	}

	send(draft: string, update: TSentUpdate): Promise<TReached<void>> {
		return reached(() => this.#create(TEXT_DRAFT_UPDATE_LABEL, { [UPDATE_DRAFT]: draft, ...update }));
	}

	save(text: string, replacing: string): Promise<TReached<void>> {
		return reached(async () => {
			const { accessLevel } = this.#held();
			const edit = await this.#call(RECORD_REL.edit);
			const data = { [this.text.field]: text, [LinkRelations.ACCESS_LEVEL.rel]: accessLevel };
			await this.calls.write({ ...edit, params: { ...edit.params, [CREATE_PARAM.data]: data, [MODIFIER.replacing.slot]: replacing } });
		});
	}

	fork(text: string): Promise<TReached<void>> {
		return reached(async () => {
			if (this.forks === undefined)
				throw new PageRefused({ error: `saving an edit of a ${this.text.record.label} changes it in place, so no fork of it is made`, remedy: instructed("save the edit") });
			await this.forks(text);
		});
	}

	remove(id: string): Promise<TReached<void>> {
		return reached(async () => {
			const remove = this.calls.offered(TEXT_DRAFT_LABEL, id, RECORD_REL.remove);
			if (remove === undefined) throw new PageRefused({ error: unofferedRefusal(RECORD_REL.remove, { label: TEXT_DRAFT_LABEL, id }), remedy: PROVE_KEY });
			await this.calls.write(remove);
		});
	}

	digestOf(text: string): string {
		const { fields } = this.#held();
		return bodyDigestOf(BodyTextSchema.parse(keptBodyFields({ mediaType: this.calls.mediaType, content: text }, formsOfBody(fields), `Body "${this.text.body}"`)));
	}

	#held(): TBodyRead {
		if (this.#body === undefined) throw new Error(`the page writes the text "${this.text.body}" before it has read it`);
		return this.#body;
	}

	async #readBody(): Promise<TBodyRead> {
		const { vertex } = await this.calls.record({ label: BODY_LABEL, id: this.text.body });
		const [fields, text] = [recordFieldsOf(vertex), this.#textIn(vertex)];
		if (text === undefined) throw new PageRefused({ error: withoutTextRefusal(this.text.body, this.calls.mediaType), remedy: PROVE_KEY });
		this.#body = { fields, text, accessLevel: statedLevel(vertex[LinkRelations.ACCESS_LEVEL.rel]) };
		return this.#body;
	}

	/** Returns the text a Body's fields hold in the form a person edits, or undefined where they don't hold it. */
	#textIn(fields: Readonly<Record<string, unknown>>): THeldText | undefined {
		const form = BodyTextSchema.safeParse(fields).success ? formsOfBody(fields).find(({ mediaType }) => mediaType === this.calls.mediaType) : undefined;
		return form === undefined ? undefined : { digest: bodyDigestOf(BodyTextSchema.parse(fields)), content: form.content };
	}

	/** Reads the drafts of the text `current`, with the updates `held` doesn't hold. The text's earlier versions are read only where an update was written on
	 *  one. */
	async #readDrafts(current: THeldText, held: ReadonlySet<string>): Promise<TDraftRead> {
		const { body, accessLevel } = this.text;
		const ofText = { accessLevel, references: { label: BODY_LABEL, id: body, via: [DRAFT_SOURCE] } };
		const drafts = (await this.#every({ ...ofText, label: TEXT_DRAFT_LABEL })).map((fields) => TextDraftSchema.parse(fields));
		const listed = (await this.#every({ ...ofText, label: TEXT_DRAFT_UPDATE_LABEL, fields: ["id", SOURCE_DIGEST] })).map((fields) => ListedSchema.parse(fields));
		const texts = listed.every(({ sourceDigest }) => sourceDigest === current.digest) ? [current] : [...(await this.#earlierTexts()), current];
		const ids = listed.map(({ id }) => id);
		return { texts, drafts: drafts.sort((a, b) => (a.id < b.id ? -1 : 1)), ids: new Set(ids), updates: await this.#updatesNamed(ids.filter((id) => !held.has(id))) };
	}

	/** Reads the texts the record held before, in the order they were replaced. */
	async #earlierTexts(): Promise<THeldText[]> {
		const references = { label: BODY_LABEL, id: this.text.body, via: [LinkRelations.REVISION_OF.rel] };
		const revisions = (await this.#every({ label: REVISION_LABEL, accessLevel: AccessQuery.all, references })).map((fields) => RevisionSchema.parse(fields));
		return inWrittenOrder(revisions).flatMap(({ fields, generatedAtTime }) => {
			const text = this.#textIn(JSON.parse(fields));
			return text === undefined ? [] : [{ ...text, replacedAt: generatedAtTime }];
		});
	}

	/** Returns the fields of every record that `query` names. */
	async #every(query: Omit<TPageQuery, "bound" | "skipCount"> & { label: string }): Promise<Record<string, unknown>[]> {
		const rows = await this.calls.rows({ ...query, skipCount: true, bound: pageBound(MAX_PAGE_ROWS) });
		if (rows.length >= MAX_PAGE_ROWS) throw new PageRefused({ error: tooManyRefusal(query.label, this.text.body), remedy: instructed("save the text, which ends its drafts") });
		return rows.map(recordFieldsOf);
	}

	async #updatesNamed(ids: readonly string[]): Promise<TWrittenUpdate[]> {
		const groups = Array.from({ length: Math.ceil(ids.length / MAX_REACHING_RECORDS) }, (_, at) => ids.slice(at * MAX_REACHING_RECORDS, (at + 1) * MAX_REACHING_RECORDS));
		const read: TWrittenUpdate[] = [];
		for (const named of groups) {
			const query = { label: TEXT_DRAFT_UPDATE_LABEL, accessLevel: this.text.accessLevel, named, withEdges: named.length, skipCount: true, bound: pageBound(named.length) };
			read.push(...(await this.calls.rows(query)).flatMap((row) => this.#updateOf(row)));
		}
		return read;
	}

	/** Returns the update a row holds, or none where it is of another text. An update that its type refuses, as another program could have written it, is returned
	 *  without what it states. */
	#updateOf(row: Record<string, unknown>): TWrittenUpdate[] {
		const fields = recordFieldsOf(row);
		const { id, isPartOf: draft, hasSource, sourceDigest, generatedAtTime } = WrittenSchema.parse(fields);
		if (hasSource !== this.text.body) return [];
		const edge = EdgesSchema.parse(row[EDGES_FIELD]).find(({ type }) => type === UPDATE_WRITER);
		const writer = edge === undefined ? undefined : this.calls.idOf(edge.target);
		const stated = TextDraftUpdateSchema.safeParse(fields);
		return [{ id, draft, sourceDigest, generatedAtTime, ...(writer === undefined ? {} : { writer }), ...(stated.success ? statedBy(stated.data) : {}) }];
	}

	/** Creates a record of the draft at the draft's level. */
	async #create(label: string, fields: Readonly<Record<string, unknown>>): Promise<void> {
		const create = await this.#call(RECORD_REL.create);
		const data = { ...fields, [DRAFT_SOURCE]: this.text.body, [LinkRelations.ACCESS_LEVEL.rel]: this.text.accessLevel };
		await this.calls.write({ ...create, params: { ...create.params, [CREATE_PARAM.label]: label, [CREATE_PARAM.data]: data } });
	}

	/** Returns the call the text's record offers under `rel`. */
	async #call(rel: string): Promise<TCallLink> {
		this.#offered ??= callsAmongLinksOf((await this.calls.record(this.text.record)).vertex);
		const call = this.#offered[rel];
		if (call === undefined) throw new PageRefused({ error: unofferedRefusal(rel, this.text.record), remedy: PROVE_KEY });
		return call;
	}
}
