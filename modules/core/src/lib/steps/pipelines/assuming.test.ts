/**
 * Counterfactual assertion sets: the store's reads of EARL assertions under `assuming` compose
 * an assertion set's members, a read outside the set doesn't return them, and a call under a hypothesis writes nothing and states no
 * second hypothesis.
 */
import { describe, expect, it } from "vitest";
import { Access, AccessQuery, LinkRelations, NOTE_LABEL, noteDomainDefinition, PRINCIPAL_LABEL, type Visibility } from "../../domains/resources.js";
import { NOTE_EDGE } from "../../domains/note-domain.js";
import { bodyDomainDefinition } from "../../domains/resource-domains.js";
import { ASSUMING_MODE, EARL_ASSERTION_EDGE, EARL_LABEL, EARL_MODE, EARL_OUTCOME, earlDomainDefinitions, TEST_CASE_KIND, type TAssumedSet } from "../../domains/earl.js";
import { ASSUMING_FIELD, ASSUMING_ISSUE, ASSUMING_PLACEHOLDER, callerAt, inCall, runAssuming, runInCall } from "../../domains/capability-context.js";
import { EVERY_ACTION, readAction } from "../../domains/actions.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy } from "../../domains/references.js";
import { REMEDY } from "../../transport/domains/rpc-wire.js";
import { inTestStep, OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { runWritingOf } from "../../records/domains/engine-writes.js";
import { NODE_KEY, referencedNames, referenceTo } from "../../records/domains/unit.js";
import { readUpTo, recordOf } from "../../records/pipelines/record-reads.js";
import { writeEarlAssertions } from "../../records/pipelines/earl-assertions.js";
import { assumedSetOf } from "../../records/pipelines/assertion-sets.js";
import { COMPOSED_EDGE_ISSUE } from "../../records/derivations/unit-parts.js";
import { assumedAssertionId } from "../../records/derivations/assumed-assertions.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import type { AccessLevel } from "../../domains/access-levels.js";
import { personCall } from "../../test/lib.js";

const AT = "2026-12-06T00:00:00.000Z";
const STEP = "1791034142780-1.0.1";
const PERSON = "did:example:person";
const MODEL = "did:example:model";
const SUBJECT = "urn:example:page";
const CRITERION = "urn:example:criterion";
const OTHER_CRITERION = "urn:example:other-criterion";
const DEFINITIONS = [noteDomainDefinition, bodyDomainDefinition, ...earlDomainDefinitions];

/** The call of `principal`, who proved a key, holding every action. */
const callOf = (principal: string) => personCall(principal, [EVERY_ACTION]);
/** The refusal `work` rejects with. */
const refusalOf = async (work: () => Promise<unknown>): Promise<unknown> => {
	try {
		await work();
	} catch (error) {
		return error;
	}
	throw new Error("the work isn't refused");
};

/** A store that holds the person's passed assertions of the criterion and of the other criterion of the subject. */
async function held() {
	const store = storeOfDomains(DEFINITIONS, OPEN_TEST_LEVELS);
	const results = [CRITERION, OTHER_CRITERION].map((id) => ({
		test: { id, name: id, kind: TEST_CASE_KIND.check, accessLevel: Access.unrestricted },
		result: { outcome: EARL_OUTCOME.passed, info: "stored" },
	}));
	await runInCall(callOf(PERSON), () =>
		writeEarlAssertions(
			store,
			{ accessLevel: Access.unrestricted, assertor: { id: PERSON, name: PERSON }, subject: { id: SUBJECT, accessLevel: Access.unrestricted }, step: STEP, results },
			AT,
		),
	);
	return store;
}
type TStore = Awaited<ReturnType<typeof held>>;

/** Writes the person's assertion set of one member, which states the criterion of the subject failed, at `accessLevel`, composed by `mode`. */
const setOf = (store: TStore, mode: (typeof ASSUMING_MODE)[keyof typeof ASSUMING_MODE], accessLevel: AccessLevel, call = callOf(PERSON)) =>
	runInCall(call, () =>
		store.create({
			[NODE_KEY.type]: EARL_LABEL.assertionSet,
			name: "the criterion fails",
			mode,
			members: [{ subject: SUBJECT, test: CRITERION, outcome: EARL_OUTCOME.failed, info: "a person assumes it fails" }],
			generatedAtTime: AT,
			accessLevel,
		}),
	);

/** The set `id` as a call at `level` reads it. */
const assumedAt = (store: TStore, id: string, level: Visibility): Promise<TAssumedSet> =>
	runInCall(callerAt({ held: [readAction(level)], principal: PERSON }), () => assumedSetOf(store, { persistedAs: EARL_LABEL.assertionSet, id }));

/** The outcome of each assertion the store returns to the call in progress, by the assertion's test case. */
async function outcomesRead(store: TStore): Promise<string[]> {
	const assertions = await readUpTo(store, { label: EARL_LABEL.assertion, accessLevel: AccessQuery.all }, MAX_PAGE_ROWS);
	const outcomes = assertions.map(async (assertion) => {
		const [test] = referencedNames(assertion[EARL_ASSERTION_EDGE.test]);
		const [result] = referencedNames(assertion[EARL_ASSERTION_EDGE.result]);
		const read = result === undefined ? undefined : await recordOf(store, result.label, result.id, AccessQuery.all);
		return outcomeOf(String(test?.id), String(read?.outcome));
	});
	return (await Promise.all(outcomes)).sort();
}

/** An outcome as `outcomesRead` states it: the test case's id and the outcome. */
const outcomeOf = (test: string, outcome: string): string => `${test} ${outcome}`;

/** Runs `work` under `assumed`, as a reader of every level. */
const under = <T>(assumed: TAssumedSet, work: () => Promise<T>): Promise<T> => runInCall(callOf(PERSON), () => runAssuming(assumed, [readAction(Access.confidential)], work));

describe("an assertion set", () => {
	it("is written with its maker and its members' mode from the call, as an assertion is, and refuses a mode the call doesn't state", async () => {
		const store = await held();
		const id = await setOf(store, ASSUMING_MODE.inAdditionTo, Access.unrestricted);
		expect(await recordOf(store, EARL_LABEL.assertionSet, id, AccessQuery.all)).toMatchObject({
			testMode: EARL_MODE.manual,
			[LinkRelations.ATTRIBUTED_TO.rel]: [referenceTo(PRINCIPAL_LABEL, PERSON)],
		});
		const modelCall = { ...callOf(PERSON), attributedTo: MODEL };
		expect(
			await refusalOf(() => runInCall(modelCall, () => store.create({ accessLevel: Access.confidential, [NODE_KEY.type]: EARL_LABEL.assertionSet, testMode: EARL_MODE.manual }))),
		).toMatchObject({ refused: { cause: REFUSAL_CAUSE.mismatch, field: "testMode", expected: EARL_MODE.automatic, stated: EARL_MODE.manual } });
	});

	it("refuses an Assertion that states the set it is a member of, since a member is never written as an Assertion", async () => {
		const store = await held();
		const id = await setOf(store, ASSUMING_MODE.inAdditionTo, Access.unrestricted);
		const member = {
			[NODE_KEY.type]: EARL_LABEL.assertion,
			id: "a1",
			accessLevel: Access.unrestricted,
			generatedAtTime: AT,
			[EARL_ASSERTION_EDGE.assumedIn]: referenceTo(EARL_LABEL.assertionSet, id),
		};
		expect(await refusalOf(() => runInCall(callOf(PERSON), () => runWritingOf(EARL_LABEL.assertion, () => store.create(member))))).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.invalid, field: EARL_ASSERTION_EDGE.assumedIn, issue: COMPOSED_EDGE_ISSUE },
			remedy: { do: REMEDY.edit, field: EARL_ASSERTION_EDGE.assumedIn },
		});
	});

	it("is read at the caller's level, and refused as unheld where the caller doesn't read it", async () => {
		const store = await held();
		const id = await setOf(store, ASSUMING_MODE.inAdditionTo, Access.confidential);
		const address = { persistedAs: EARL_LABEL.assertionSet, id };
		expect(await assumedAt(store, id, Access.confidential)).toMatchObject({ set: { label: EARL_LABEL.assertionSet, id }, maker: { label: PRINCIPAL_LABEL, id: PERSON } });
		expect(await refusalOf(() => assumedAt(store, id, Access.unrestricted))).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.unheld, ref: address },
			remedy: individualRemedy(address),
		});
		const note = { persistedAs: NOTE_LABEL, id };
		expect(await refusalOf(() => runInCall(callOf(PERSON), () => assumedSetOf(store, note)))).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.invalid, field: ASSUMING_PLACEHOLDER.set },
		});
	});
});

describe("a read under assuming", () => {
	it("returns the stored assertions and the members of a set inAdditionTo, and a read outside the set returns the stored ones alone", async () => {
		const store = await held();
		const assumed = await assumedAt(store, await setOf(store, ASSUMING_MODE.inAdditionTo, Access.unrestricted), Access.unrestricted);
		const stored = [outcomeOf(CRITERION, EARL_OUTCOME.passed), outcomeOf(OTHER_CRITERION, EARL_OUTCOME.passed)];
		expect(await under(assumed, () => outcomesRead(store))).toEqual([outcomeOf(CRITERION, EARL_OUTCOME.failed), ...stored].sort());
		expect(await runInCall(callOf(PERSON), () => outcomesRead(store))).toEqual(stored);
	});

	it("reads a member as an assertion of the set's maker, mode, level and time, part of the set, whose result states its outcome", async () => {
		const store = await held();
		const id = await setOf(store, ASSUMING_MODE.inAdditionTo, Access.unrestricted);
		const assumed = await assumedAt(store, id, Access.unrestricted);
		const member = assumedAssertionId(assumed.set, 0);
		expect(await under(assumed, () => recordOf(store, EARL_LABEL.assertion, member, AccessQuery.all))).toMatchObject({
			mode: EARL_MODE.manual,
			accessLevel: Access.unrestricted,
			generatedAtTime: AT,
			[EARL_ASSERTION_EDGE.assertedBy]: [referenceTo(PRINCIPAL_LABEL, PERSON)],
			[EARL_ASSERTION_EDGE.subject]: [referenceTo(EARL_LABEL.testSubject, SUBJECT)],
			[EARL_ASSERTION_EDGE.assumedIn]: [referenceTo(EARL_LABEL.assertionSet, id)],
		});
		expect(await under(assumed, () => store.get(member, EARL_ASSERTION_EDGE.test, EARL_LABEL.assertion))).toBe(CRITERION);
		expect(await under(assumed, () => store.query({ namedGraph: EARL_LABEL.testResult, predicate: "outcome", object: EARL_OUTCOME.failed }))).toHaveLength(1);
		expect(await recordOf(store, EARL_LABEL.assertion, member, AccessQuery.all), "outside the set").toBeUndefined();
	});

	it("leaves out each stored assertion of a subject and a test case a member of a set inPlaceOf names, with its result", async () => {
		const store = await held();
		const assumed = await assumedAt(store, await setOf(store, ASSUMING_MODE.inPlaceOf, Access.unrestricted), Access.unrestricted);
		expect(await under(assumed, () => outcomesRead(store))).toEqual([outcomeOf(CRITERION, EARL_OUTCOME.failed), outcomeOf(OTHER_CRITERION, EARL_OUTCOME.passed)]);
		expect(await under(assumed, () => store.query({ namedGraph: EARL_LABEL.testResult, predicate: "outcome", object: EARL_OUTCOME.passed })), "the replaced result").toHaveLength(
			1,
		);
	});
});

describe("a call under assuming", () => {
	it("refuses each write, and holds the call's principal at the narrower of its ceiling and the actions it holds", async () => {
		const store = await held();
		const assumed = await assumedAt(store, await setOf(store, ASSUMING_MODE.inAdditionTo, Access.unrestricted), Access.unrestricted);
		const refused = {
			refused: { cause: REFUSAL_CAUSE.invalid, field: ASSUMING_FIELD, issue: ASSUMING_ISSUE.writes },
			remedy: { do: REMEDY.edit, field: ASSUMING_PLACEHOLDER.statements },
		};
		const note = { [NODE_KEY.type]: NOTE_LABEL, author: PERSON, accessLevel: Access.unrestricted, generatedAtTime: AT, body: "under a hypothesis" };
		expect(await refusalOf(() => under(assumed, () => store.create(note)))).toMatchObject(refused);
		expect(await refusalOf(() => under(assumed, () => store.remove({ label: EARL_LABEL.assertionSet, id: assumed.set.id })))).toMatchObject(refused);
		expect(await under(assumed, () => Promise.resolve(inCall()))).toMatchObject({
			principal: PERSON,
			held: [readAction(Access.confidential)],
			unrecorded: true,
			assuming: assumed,
		});
	});

	it("refuses an assuming inside another, which doesn't replace the outer hypothesis", async () => {
		const store = await held();
		const assumed = await assumedAt(store, await setOf(store, ASSUMING_MODE.inAdditionTo, Access.unrestricted), Access.unrestricted);
		expect(await refusalOf(() => under(assumed, () => runAssuming(assumed, [readAction(Access.unrestricted)], () => Promise.resolve())))).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.invalid, field: ASSUMING_FIELD, issue: ASSUMING_ISSUE.nested },
			remedy: { do: REMEDY.edit, field: ASSUMING_FIELD },
		});
	});
});

describe("a Note that records a verdict under a set", () => {
	it("isn't read more widely than its set", async () => {
		const store = await held();
		const id = await setOf(store, ASSUMING_MODE.inAdditionTo, Access.confidential);
		const note = (accessLevel: AccessLevel) => ({
			[NODE_KEY.type]: NOTE_LABEL,
			author: PERSON,
			generatedAtTime: AT,
			body: `the verdict at ${accessLevel}`,
			accessLevel,
			[NOTE_EDGE.assuming]: referenceTo(EARL_LABEL.assertionSet, id),
		});
		expect(await runInCall(callOf(PERSON), () => inTestStep("0.1", () => store.create(note(Access.confidential))))).toEqual(expect.any(String));
		expect(await refusalOf(() => runInCall(callOf(PERSON), () => inTestStep("0.1", () => store.create(note(Access.unrestricted)))))).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.accessLevel, stated: Access.unrestricted, held: Access.confidential },
		});
	});
});
