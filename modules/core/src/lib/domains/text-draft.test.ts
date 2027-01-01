/**
 * What a store holds of a draft and of its updates by their types' declarations: who reads them, on which text they are written, that a
 * draft and an update are each one record however often they are written, and which octets an update may state.
 */
import { describe, expect, it } from "vitest";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../test/declared-types.js";
import { readUpTo } from "../records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "./counted-pages.js";
import { Access, AccessQuery, type AccessLevel } from "./access-levels.js";
import { EVERY_ACTION, readAction } from "./actions.js";
import { callerAt, runInCall } from "./capability-context.js";
import { MEDIA_TYPE } from "./media-types.js";
import { BODY_LABEL, PRINCIPAL_LABEL, TEXT_DRAFT_LABEL, TEXT_DRAFT_UPDATE_LABEL } from "./record-labels.js";
import { EXCEEDED_BOUND } from "./refusal.js";
import { fieldRefusal, REFUSAL_CAUSE } from "./refusal-terms.js";
import { bodyDomainDefinition, principalDomainDefinition } from "./resource-domains.js";
import { DRAFT_SOURCE, SAVED, TEXT_DRAFT_UPDATE_CHANGES, TextDraftUpdateSchema, UPDATE_DRAFT, UPDATE_NONCE, UPDATE_WRITER } from "./text-draft.js";
import { draftClientOf } from "./draft-change.js";
import { base64url } from "./base64.js";
import { statedChange, updateWriting } from "../test/draft-changes.js";
import { WRITTEN_ONCE_ISSUE } from "../records/derivations/record-edits.js";
import { textDraftDomainDefinition, textDraftUpdateDomainDefinition } from "./text-draft-domains.js";
import { BODY_DIGEST, SOURCE_DIGEST, SOURCE_DIGEST_ISSUE } from "./web-annotation.js";

const AT = "2026-12-24T08:00:00.000Z";
const [BODY, WRITER] = ["body-n1", "did:key:zWriter"];

/** Runs `within` as a caller that proved the key `principal` and holds `held`. */
const as = <T>(held: string[], within: () => Promise<T>, principal = WRITER): Promise<T> => runInCall(callerAt({ held, principal }), within);

/** A store that holds a text at `level`, and the writes and reads of its drafts a caller with every action makes. */
async function holdingText(level: AccessLevel) {
	const store = storeOfDomains([bodyDomainDefinition, principalDomainDefinition, textDraftDomainDefinition, textDraftUpdateDomainDefinition], OPEN_TEST_LEVELS);
	const write = (fields: { accessLevel: AccessLevel; content?: string; mediaType?: string; generatedAtTime?: string }) =>
		as([EVERY_ACTION], () => store.merge({ "@type": BODY_LABEL, "@id": BODY, ...fields }));
	await write({ content: "The cat sat.", mediaType: MEDIA_TYPE.markdown, generatedAtTime: AT, accessLevel: level });
	const text = { [DRAFT_SOURCE]: BODY, [SOURCE_DIGEST]: String(await store.get(BODY, BODY_DIGEST, BODY_LABEL)), generatedAtTime: AT };
	const draft = (accessLevel: AccessLevel, id = "d1") => as([EVERY_ACTION], () => store.merge({ "@type": TEXT_DRAFT_LABEL, id, ...text, accessLevel }));
	const update = (of: string, accessLevel: AccessLevel, words = "Rye", principal = WRITER) =>
		as(
			[EVERY_ACTION],
			() => store.merge({ "@type": TEXT_DRAFT_UPDATE_LABEL, [UPDATE_NONCE]: "u1", [UPDATE_DRAFT]: of, ...text, update: updateWriting("u1", words), accessLevel }),
			principal,
		);
	const updatesReadBy = (held: string[]) => as(held, () => readUpTo(store, { accessLevel: AccessQuery.all, label: TEXT_DRAFT_UPDATE_LABEL }, MAX_PAGE_ROWS));
	return { store, write, draft, update, updatesReadBy };
}

/** The refusal of a record written at `stated`, more widely than the record at `held` that bounds it. */
const wider = (stated: AccessLevel, held: AccessLevel) => ({ refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.accessLevel, stated, held } });

describe("a draft of a text", () => {
	it("isn't read more widely than its text, nor an update more widely than its draft", async () => {
		const priv = await holdingText(Access.confidential);
		await expect(priv.draft(Access.unrestricted)).rejects.toMatchObject(wider(Access.unrestricted, Access.confidential));
		const pub = await holdingText(Access.unrestricted);
		const kept = await pub.draft(Access.confidential);
		await expect(pub.update(kept, Access.unrestricted)).rejects.toMatchObject(wider(Access.unrestricted, Access.confidential));
	});

	it("takes no update at the level it was started at once its text is narrowed, since the update can hold words of the narrower text", async () => {
		const { write, draft, update } = await holdingText(Access.unrestricted);
		const started = await draft(Access.unrestricted);
		await write({ accessLevel: Access.confidential });
		await expect(update(started, Access.unrestricted)).rejects.toMatchObject(wider(Access.unrestricted, Access.confidential));
	});

	it("is written, as its updates are, only on the text the store holds", async () => {
		const { write, draft, update } = await holdingText(Access.confidential);
		const started = await draft(Access.confidential);
		await write({ content: "The cat slept.", mediaType: MEDIA_TYPE.markdown, accessLevel: Access.confidential });
		const changed = fieldRefusal(SOURCE_DIGEST, SOURCE_DIGEST_ISSUE.changed);
		await expect(update(started, Access.confidential)).rejects.toMatchObject(changed);
		await expect(draft(Access.confidential)).rejects.toMatchObject(changed);
	});

	it("stays at its level where its text is widened, so a reader of the wider level starts another draft and doesn't read its updates", async () => {
		const { write, draft, update, updatesReadBy } = await holdingText(Access.confidential);
		const started = await draft(Access.confidential);
		await update(started, Access.confidential);
		await write({ accessLevel: Access.unrestricted });
		expect(await updatesReadBy([readAction(Access.unrestricted)])).toEqual([]);
		expect(await updatesReadBy([readAction(Access.confidential)])).toHaveLength(1);
		expect(await draft(Access.unrestricted, "d2")).not.toBe(started);
		await expect(draft(Access.unrestricted), "the id of a draft of the narrower level").rejects.toMatchObject(fieldRefusal("accessLevel", WRITTEN_ONCE_ISSUE));
	});

	it("is one record however often it is started, as an update is however often it is sent, whose words and writer don't change", async () => {
		const { store, draft, update, updatesReadBy } = await holdingText(Access.confidential);
		const started = await draft(Access.confidential);
		expect(await draft(Access.confidential)).toBe(started);
		const sent = await update(started, Access.confidential);
		expect(await update(started, Access.confidential)).toBe(sent);
		expect(await updatesReadBy([EVERY_ACTION])).toHaveLength(1);
		const [writer] = await store.query({ subject: sent, predicate: UPDATE_WRITER, namedGraph: TEXT_DRAFT_UPDATE_LABEL });
		expect([writer?.objectType, writer?.object]).toEqual([PRINCIPAL_LABEL, WRITER]);
		await expect(update(started, Access.confidential, "Barley"), "other words under its client").rejects.toMatchObject(fieldRefusal("update", WRITTEN_ONCE_ISSUE));
		await expect(update(started, Access.confidential, "Barley", "did:key:zOther"), "another writer's words").rejects.toMatchObject({ refused: { cause: REFUSAL_CAUSE.unheld } });
	});
});

describe("the update of a draft", () => {
	const [ID, OWN] = ["u1", draftClientOf("u1")];
	const record = (fields: Record<string, unknown>) => ({
		id: ID,
		[UPDATE_NONCE]: ID,
		accessLevel: Access.confidential,
		[UPDATE_DRAFT]: "d1",
		[DRAFT_SOURCE]: BODY,
		[SOURCE_DIGEST]: "digest",
		generatedAtTime: AT,
		...fields,
	});
	/** The fields of an update that its schema refuses. */
	const refusedFields = (fields: Record<string, unknown>) => {
		const read = TextDraftUpdateSchema.safeParse(record(fields));
		return read.success ? [] : read.error.issues.map(({ path }) => path.join("."));
	};
	const change = (octets: Uint8Array) => ({ update: base64url(octets) });
	const inserts = (count: number) => Array.from({ length: count }, () => ({ text: "x", before: [99, 0] as const }));

	it("is a change of the text by the client its nonce names, or a save of a text with the updates it holds", () => {
		expect(refusedFields(change(statedChange(OWN, [{ text: "Rye 🌾" }, { text: "!", before: [OWN, 3], after: [99, 2] }], [{ client: 99, clock: 4, length: 2 }], 0)))).toEqual([]);
		expect(refusedFields(change(statedChange(OWN, [], [{ client: 99, clock: 4, length: 2 }], 0)))).toEqual([]);
		expect(refusedFields({ [BODY_DIGEST]: "saved", [SAVED]: ["u0"] })).toEqual([]);
		expect(refusedFields({ [UPDATE_NONCE]: '["text"]', [BODY_DIGEST]: "saved", [SAVED]: [] }), "a nonce that names a change each page computes").toEqual([UPDATE_NONCE]);
		expect(refusedFields({ [BODY_DIGEST]: "saved" }), "a save that names no updates").toEqual(["update"]);
		expect(refusedFields({ ...change(statedChange(OWN, [{ text: "Rye" }], [], 0)), [BODY_DIGEST]: "saved", [SAVED]: [] })).toEqual([BODY_DIGEST]);
	});

	it.each<[string, Uint8Array]>([
		["another client's words", statedChange(draftClientOf("u2"), [{ text: "Rye" }], [], 0)],
		["words after those it leaves out", statedChange(OWN, [{ text: "Rye" }], [], 1)],
		["words beside one it hasn't written yet", statedChange(OWN, [{ text: "Rye", before: [OWN, 0] }], [], 0)],
		["the deletion of words its client didn't write", statedChange(OWN, [{ text: "Rye" }], [{ client: OWN, clock: 2, length: 2 }], 0)],
		["a piece without characters", statedChange(OWN, [{ text: "" }], [], 0)],
		["nothing", statedChange(OWN, [], [], 0)],
		["octets after the change", Uint8Array.from([...statedChange(OWN, [{ text: "Rye" }], [], 0), 0])],
		["octets that end within a piece", statedChange(OWN, [{ text: "Rye" }], [], 0).slice(0, -3)],
		["more clients than its own", Uint8Array.from([2, 0, 0])],
		["more changes than one update may", statedChange(OWN, inserts(TEXT_DRAFT_UPDATE_CHANGES + 1), [], 0)],
	])("isn't %s", (_, octets) => {
		expect(refusedFields(change(octets))).toEqual(["update"]);
	});

	it("is read in a time that grows as its size, so an update of many changes is refused before any is applied", () => {
		const many = change(statedChange(OWN, inserts(100_000), [], 0));
		const began = performance.now();
		expect(refusedFields(many)).toEqual(["update"]);
		expect(performance.now() - began).toBeLessThan(500);
	});
});
