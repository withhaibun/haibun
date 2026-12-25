/**
 * The records of one text's draft, which a page reads and writes by the calls that every record is read and written by (collab-crdt.md): a
 * draft and an update are created through the create call the text's record offers, the text is written through the record's edit call, and an
 * update is removed through the call its type declares. The page reads them from the instance alone, since the page's own copy may lack an update
 * and holds a long value cut.
 */
import * as z from "zod";
import { recordTimeMs } from "@haibun/core/lib/actuality/domains/record-time.js";
import { bodyDigestOf, formsOfBody, keptBodyFields } from "@haibun/core/lib/records/derivations/bodies.js";
import { BodyTextSchema } from "@haibun/core/lib/records/domains/body.js";
import { AccessQuery, type AccessLevel } from "@haibun/core/lib/domains/access-levels.js";
import { BODY_LABEL, REVISION_LABEL, TEXT_DRAFT_LABEL, TEXT_DRAFT_UPDATE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { DRAFT_SOURCE, DRAFT_UPDATE_LINK, TextDraftSchema, TextDraftUpdateSchema, UPDATE_DRAFT, UPDATE_WRITER } from "@haibun/core/lib/domains/text-draft.js";
import { BODY_DIGEST, LinkRelations, RevisionSchema, SOURCE_DIGEST, statedLevel } from "@haibun/core/lib/domains/resources.js";
import { MAX_PAGE_ROWS, RECORD_REL, type TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import { MODIFIER } from "@haibun/core/lib/domains/modifiers.js";
import { MAX_REACHING_RECORDS, pageBound, recordFieldsOf } from "@haibun/core/lib/quad-types.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { EDGES_FIELD, type TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { isServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { CREATE_PARAM } from "../../domains/claims.js";
import { PageRefused } from "../../domains/refusal.js";
import { callsAmongLinksOf } from "../../derivations/card-model.js";
import { refusalOf } from "../../derivations/refusal.js";
import type { TPageQuery } from "../../pipelines/read-records.js";
import type { TDraftedText } from "../domains/draft-session.js";
import type { THeldText } from "../derivations/draft-state.js";
import type { TDraftRead, TDraftRecordsPort, TReached, TWrittenUpdate } from "../ports.js";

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

export class DraftRecords implements TDraftRecordsPort {
	/** The calls the text's record offers the page's key, read once. */
	#offered: Record<string, TCallLink> | undefined;
	/** The text as the page read it last. */
	#body: TBodyRead | undefined;

	constructor(
		private readonly calls: TDraftCalls,
		private readonly text: TDraftedText,
	) {}

	read(held: ReadonlySet<string>): Promise<TReached<TDraftRead>> {
		return reached(async () => {
			for (let body = await this.#readBody(); ; ) {
				const found = await this.#readDraft(body.text, held);
				// A write of the text between the reads leaves them of two texts, so they are read again.
				const after = await this.#readBody();
				if (after.text.digest === body.text.digest) return found;
				body = after;
			}
		});
	}

	updates(draft: string, ids: readonly string[]): Promise<TReached<readonly TWrittenUpdate[]>> {
		return reached(() => this.#updatesNamed(draft, ids));
	}

	start(sourceDigest: string): Promise<TReached<void>> {
		return reached(async () => void (await this.#create(TEXT_DRAFT_LABEL, { [SOURCE_DIGEST]: sourceDigest })));
	}

	send(draft: string, update: Pick<TWrittenUpdate, "sourceDigest" | "digest" | "update">): Promise<TReached<string>> {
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

	remove(id: string): Promise<TReached<void>> {
		return reached(async () => {
			const remove = this.calls.offered(TEXT_DRAFT_UPDATE_LABEL, id, DRAFT_UPDATE_LINK.remove);
			if (remove === undefined) throw new PageRefused({ error: unofferedRefusal(DRAFT_UPDATE_LINK.remove, { label: TEXT_DRAFT_UPDATE_LABEL, id }) });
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
		if (text === undefined) throw new PageRefused({ error: withoutTextRefusal(this.text.body, this.calls.mediaType) });
		this.#body = { fields, text, accessLevel: statedLevel(vertex[LinkRelations.ACCESS_LEVEL.rel]) };
		return this.#body;
	}

	/** Returns the text a Body's fields hold in the form a person edits, or undefined where they don't hold it. */
	#textIn(fields: Readonly<Record<string, unknown>>): THeldText | undefined {
		const form = BodyTextSchema.safeParse(fields).success ? formsOfBody(fields).find(({ mediaType }) => mediaType === this.calls.mediaType) : undefined;
		return form === undefined ? undefined : { digest: bodyDigestOf(BodyTextSchema.parse(fields)), content: form.content };
	}

	/** Reads the draft of the text `current`, with the updates `held` doesn't hold. The text's earlier versions are read only where a draft started from
	 *  one. */
	async #readDraft(current: THeldText, held: ReadonlySet<string>): Promise<TDraftRead> {
		const { body, accessLevel } = this.text;
		const source = { label: BODY_LABEL, id: body, via: [DRAFT_SOURCE] };
		const drafts = inWrittenOrder((await this.#every({ label: TEXT_DRAFT_LABEL, accessLevel, references: source })).map((fields) => TextDraftSchema.parse(fields)));
		const texts = drafts.every(({ sourceDigest }) => sourceDigest === current.digest) ? [current] : [...(await this.#earlierTexts()), current];
		const draft = drafts.find(({ sourceDigest }) => texts.some(({ digest }) => digest === sourceDigest));
		if (draft === undefined) return { texts, others: drafts.length, updates: [] };
		const part = { label: TEXT_DRAFT_LABEL, id: draft.id, via: [UPDATE_DRAFT] };
		const listed = await this.#every({ label: TEXT_DRAFT_UPDATE_LABEL, accessLevel, references: part, fields: [LinkRelations.IDENTIFIER.rel, "id"] });
		const ids = listed.map((fields) => z.object({ id: z.string() }).parse(fields).id);
		return {
			texts,
			draft,
			others: drafts.length - 1,
			updates: await this.#updatesNamed(
				draft.id,
				ids.filter((id) => !held.has(id)),
			),
		};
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
		if (rows.length >= MAX_PAGE_ROWS) throw new PageRefused({ error: tooManyRefusal(query.label, this.text.body) });
		return rows.map(recordFieldsOf);
	}

	async #updatesNamed(draft: string, ids: readonly string[]): Promise<TWrittenUpdate[]> {
		const groups = Array.from({ length: Math.ceil(ids.length / MAX_REACHING_RECORDS) }, (_, at) => ids.slice(at * MAX_REACHING_RECORDS, (at + 1) * MAX_REACHING_RECORDS));
		const read: TWrittenUpdate[] = [];
		for (const named of groups) {
			const query = { label: TEXT_DRAFT_UPDATE_LABEL, accessLevel: this.text.accessLevel, named, withEdges: named.length, skipCount: true, bound: pageBound(named.length) };
			read.push(...(await this.calls.rows(query)).flatMap((row) => this.#updateOf(draft, row)));
		}
		return read;
	}

	/** Returns the update a row holds, or none where it is of another draft. */
	#updateOf(draft: string, row: Record<string, unknown>): TWrittenUpdate[] {
		const { [UPDATE_DRAFT]: part, id, sourceDigest, digest, update, generatedAtTime } = TextDraftUpdateSchema.parse(recordFieldsOf(row));
		if (part !== draft) return [];
		const writer = EdgesSchema.parse(row[EDGES_FIELD]).find(({ type }) => type === UPDATE_WRITER);
		const named = writer === undefined ? undefined : this.calls.idOf(writer.target);
		return [{ id, sourceDigest, update, generatedAtTime, ...(digest === undefined ? {} : { [BODY_DIGEST]: digest }), ...(named === undefined ? {} : { writer: named }) }];
	}

	/** Creates a record of the draft at the draft's level, and returns its id. */
	async #create(label: string, fields: Readonly<Record<string, unknown>>): Promise<string> {
		const create = await this.#call(RECORD_REL.create);
		const data = { ...fields, [DRAFT_SOURCE]: this.text.body, [LinkRelations.ACCESS_LEVEL.rel]: this.text.accessLevel };
		return await this.calls.write({ ...create, params: { ...create.params, [CREATE_PARAM.label]: label, [CREATE_PARAM.data]: data } });
	}

	/** Returns the call the text's record offers under `rel`. */
	async #call(rel: string): Promise<TCallLink> {
		this.#offered ??= callsAmongLinksOf((await this.calls.record(this.text.record)).vertex);
		const call = this.#offered[rel];
		if (call === undefined) throw new PageRefused({ error: unofferedRefusal(rel, this.text.record) });
		return call;
	}
}
