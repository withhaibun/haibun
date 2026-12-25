/**
 * What a store holds of a draft and of its updates by their types' declarations: who reads them, on which text they are written, and that a
 * draft and an update are each one record however often they are written.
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
import { DRAFT_SOURCE, UPDATE_DRAFT, UPDATE_WRITER } from "./text-draft.js";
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
	const draft = (accessLevel: AccessLevel) => as([EVERY_ACTION], () => store.merge({ "@type": TEXT_DRAFT_LABEL, ...text, accessLevel }));
	const update = (of: string, accessLevel: AccessLevel, principal?: string) =>
		as([EVERY_ACTION], () => store.merge({ "@type": TEXT_DRAFT_UPDATE_LABEL, [UPDATE_DRAFT]: of, ...text, update: "AQ", accessLevel }), principal);
	const updatesReadBy = (held: string[]) => as(held, () => readUpTo(store, { accessLevel: AccessQuery.all, label: TEXT_DRAFT_UPDATE_LABEL }, MAX_PAGE_ROWS));
	return { store, write, draft, update, updatesReadBy };
}

/** The refusal of a record written at `stated`, more widely than the record at `held` that bounds it. */
const wider = (stated: AccessLevel, held: AccessLevel) => ({ refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.accessLevel, stated, held } });

describe("a draft of a text", () => {
	it("isn't read more widely than its text, nor an update more widely than its draft", async () => {
		const priv = await holdingText(Access.private);
		await expect(priv.draft(Access.public)).rejects.toMatchObject(wider(Access.public, Access.private));
		const pub = await holdingText(Access.public);
		const kept = await pub.draft(Access.private);
		await expect(pub.update(kept, Access.public)).rejects.toMatchObject(wider(Access.public, Access.private));
	});

	it("takes no update at the level it was started at once its text is narrowed, since the update can hold words of the narrower text", async () => {
		const { write, draft, update } = await holdingText(Access.public);
		const started = await draft(Access.public);
		await write({ accessLevel: Access.private });
		await expect(update(started, Access.public)).rejects.toMatchObject(wider(Access.public, Access.private));
	});

	it("is written, as its updates are, only on the text the store holds", async () => {
		const { write, draft, update } = await holdingText(Access.private);
		const started = await draft(Access.private);
		await write({ content: "The cat slept.", mediaType: MEDIA_TYPE.markdown, accessLevel: Access.private });
		const changed = fieldRefusal(SOURCE_DIGEST, SOURCE_DIGEST_ISSUE.changed);
		await expect(update(started, Access.private)).rejects.toMatchObject(changed);
		await expect(draft(Access.private)).rejects.toMatchObject(changed);
	});

	it("stays at its level where its text is widened, so a reader of the wider level starts another draft and doesn't read its updates", async () => {
		const { write, draft, update, updatesReadBy } = await holdingText(Access.private);
		const started = await draft(Access.private);
		await update(started, Access.private);
		await write({ accessLevel: Access.public });
		expect(await updatesReadBy([readAction(Access.public)])).toEqual([]);
		expect(await updatesReadBy([readAction(Access.private)])).toHaveLength(1);
		expect(await draft(Access.public)).not.toBe(started);
	});

	it("is one record however often it is started at one level, and an update names its writer and is one record however often it is sent", async () => {
		const { store, draft, update, updatesReadBy } = await holdingText(Access.private);
		const started = await draft(Access.private);
		expect(await draft(Access.private)).toBe(started);
		const sent = await update(started, Access.private);
		expect(await update(started, Access.private)).toBe(sent);
		expect(await updatesReadBy([EVERY_ACTION])).toHaveLength(1);
		const [writer] = await store.query({ subject: sent, predicate: UPDATE_WRITER, namedGraph: TEXT_DRAFT_UPDATE_LABEL });
		expect([writer?.objectType, writer?.object]).toEqual([PRINCIPAL_LABEL, WRITER]);
	});
});
