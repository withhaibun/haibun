/**
 * Corrections of claims: a person's correction of a claim, the correction a reader reads,
 * the store's refusal of an automatic write of a claim a person corrected, and the recall of a claim.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { mapDefinitionsToDomains } from "../../domains/domains.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { Access, AccessQuery, LinkRelations, NOTE_LABEL, noteDomainDefinition, CONCEPT_LABEL, TAGGING_LABEL, PRINCIPAL_LABEL } from "../../domains/resources.js";
import { bodyDomainDefinition } from "../../domains/resource-domains.js";
import { conceptDomainDefinition, taggingDomainDefinition } from "../../domains/taxonomy-domains.js";
import { EARL_LABEL, EARL_MODE, EARL_OUTCOME, earlDomainDefinitions, TEST_CASE_KIND } from "../../domains/earl.js";
import { OA_TAGGING } from "../../domains/vocabularies.js";
import { attributedCall, callerAt, readerAt, runAsInstance, runInCall, runNested, runUnrecorded, verifiedCallerAt } from "../../domains/capability-context.js";
import { EVERY_ACTION } from "../../domains/actions.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { individualRemedy, typeCollectionRemedy } from "../../domains/references.js";
import { PROVE_KEY } from "../../transport/domains/rpc-wire.js";
import { inTestStep, OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { curieOf, NODE_KEY, referenceTo, type TRecordName } from "../domains/unit.js";
import { recordClaimTestCase } from "../derivations/corrections.js";
import { readUpTo, recordOf } from "./record-reads.js";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { claimDeclarationOf, correctionsOfRecords, unreadCorrectionRefusal } from "./corrections.js";
import { recallClaim, sharedTestCaseLevel, writeCorrection, writeEarlAssertions } from "./earl-assertions.js";
import type { AccessLevel } from "../../domains/access-levels.js";
import { personCall } from "../../test/lib.js";
import { HOLDER_KIND } from "../../domains/caveats.js";

const AT = "2026-12-06T00:00:00.000Z";
const LATER = "2026-12-06T00:01:00.000Z";
const STEP = "1791034142780-1.0.1";
const TAGGER = "did:example:tagger";
const CORRECTOR = "did:example:corrector";
const MODEL = "did:example:model";
/** Whoever a model acts for. */
const OPERATOR = "did:example:operator";
const REASON = "the note isn't verified";
const CONCEPT = "verified";
const DEFINITIONS = [noteDomainDefinition, bodyDomainDefinition, conceptDomainDefinition, taggingDomainDefinition, ...earlDomainDefinitions];

/** A store of notes, concepts, taggings and EARL assertions that holds an unrestricted note and an unrestricted concept, and the ports a correction
 *  writes through. */
async function held() {
	const store = storeOfDomains(DEFINITIONS, OPEN_TEST_LEVELS);
	const ports = { store, domains: mapDefinitionsToDomains(DEFINITIONS, resolveOrigin), asInstance: runAsInstance };
	const note = await runAsInstance(() =>
		inTestStep("0.1", async () => {
			await store.create({ [NODE_KEY.type]: CONCEPT_LABEL, id: CONCEPT, prefLabel: CONCEPT, generatedAtTime: AT, accessLevel: Access.unrestricted });
			return await store.create({ [NODE_KEY.type]: NOTE_LABEL, author: TAGGER, generatedAtTime: AT, accessLevel: Access.unrestricted, body: "a tagged note" });
		}),
	);
	return { store, ports, note };
}
type THeld = Awaited<ReturnType<typeof held>>;

/** The call of `principal`, who proved a key, holding every action. */
const callOf = (principal: string | undefined) => (principal === undefined ? callerAt({ held: [EVERY_ACTION], principal }) : personCall(principal, [EVERY_ACTION]));
/** The tagging of the held note with the held concept at `accessLevel`, attributed to `tagger`. */
const tagging = (note: string, tagger: string, accessLevel: AccessLevel) => ({
	[NODE_KEY.type]: TAGGING_LABEL,
	motivatedBy: OA_TAGGING,
	generatedAtTime: AT,
	accessLevel,
	[LinkRelations.TARGET.rel]: referenceTo(NOTE_LABEL, note),
	[LinkRelations.HAS_BODY.rel]: referenceTo(CONCEPT_LABEL, CONCEPT),
	[LinkRelations.ATTRIBUTED_TO.rel]: referenceTo(PRINCIPAL_LABEL, tagger),
});
/** Writes the tagging of the held note by `tagger` in `tagger`'s call, and returns its name. */
const tagged = async ({ store, note }: THeld, tagger: string, accessLevel: AccessLevel): Promise<TRecordName> => ({
	label: TAGGING_LABEL,
	id: await runInCall(callOf(tagger), () => store.create(tagging(note, tagger, accessLevel))),
});
/** Writes `principal`'s correction of `claim`. */
const corrected = (ports: THeld["ports"], principal: string | undefined, claim: TRecordName) =>
	runInCall(callOf(principal), () => writeCorrection(ports, { claim, reason: REASON, at: LATER, step: STEP }));
/** The id of the claim that a refusal of a corrected claim names. */
const refusedClaimOf = (refusal: unknown): string => z.object({ refused: z.object({ claim: z.object({ id: z.string() }) }) }).parse(refusal).refused.claim.id;
/** The refusal `write` rejects with. */
const refusalOf = async (write: Promise<unknown>): Promise<unknown> => {
	try {
		await write;
	} catch (error) {
		return error;
	}
	throw new Error("the write isn't refused");
};

describe("a person's correction of a claim", () => {
	it("states the claim's invalidatedAtTime and one manual assertion of the corrector, at the claim's level, which a reader reads as held", async () => {
		const at = await held();
		const claim = await tagged(at, TAGGER, Access.unrestricted);
		const correction = await corrected(at.ports, CORRECTOR, claim);
		expect(await recordOf(at.store, TAGGING_LABEL, claim.id, AccessQuery.all)).toMatchObject({ invalidatedAtTime: LATER });
		expect(await recordOf(at.store, EARL_LABEL.assertion, correction.id, AccessQuery.all)).toMatchObject({ mode: EARL_MODE.manual, accessLevel: Access.unrestricted });
		const reads = await runInCall(readerAt(Access.unrestricted), () => correctionsOfRecords(at.ports, [claim]));
		expect(reads.get(`${TAGGING_LABEL}:${claim.id}`)).toMatchObject({
			assertion: correction.id,
			assertedBy: CORRECTOR,
			mode: EARL_MODE.manual,
			outcome: EARL_OUTCOME.failed,
			info: REASON,
			accessLevel: Access.unrestricted,
		});
	});

	it("is automatic from an agent's call, through each call derived from it, and from a forwarded call, and doesn't hold over a person's assertion of the claim as a person's correction does", async () => {
		const forwarded = verifiedCallerAt({
			held: [EVERY_ACTION],
			principal: CORRECTOR,
			restsOn: {
				capabilities: ["urn:root", "urn:cap:a", "urn:cap:b"],
				controllers: ["did:example:root", "did:example:a", CORRECTOR],
				delegators: [],
				delegation: { label: "Capability", id: "urn:cap:b" },
				holder: HOLDER_KIND.agent,
			},
		});
		const byAgent = attributedCall(personCall(CORRECTOR, [EVERY_ACTION]), MODEL);
		const calls: [string, (write: () => Promise<TRecordName>) => Promise<TRecordName>][] = [
			["an agent's call", (write) => runInCall(byAgent, write)],
			["the work beneath it", (write) => runInCall(byAgent, () => runNested(write))],
			["outside its step", (write) => runInCall(byAgent, () => runUnrecorded(write))],
			["a call another host forwarded", (write) => runInCall(forwarded, write)],
		];
		const correctionOf = async (at: THeld, claim: TRecordName) =>
			(await runInCall(readerAt(Access.unrestricted), () => correctionsOfRecords(at.ports, [claim]))).get(curieOf(claim));
		for (const [name, within] of calls) {
			const at = await held();
			const claim = await tagged(at, TAGGER, Access.unrestricted);
			const declaration = claimDeclarationOf(at.ports.domains, TAGGING_LABEL);
			const test = declaration && recordClaimTestCase(TAGGING_LABEL, declaration, (await recordOf(at.store, TAGGING_LABEL, claim.id, AccessQuery.all)) ?? {});
			if (test === undefined) throw new Error("the tagging states its claim");
			const stated = {
				accessLevel: Access.unrestricted,
				subject: { id: curieOf(claim), accessLevel: Access.unrestricted },
				step: `${STEP}.1`,
				assertor: { id: TAGGER, name: TAGGER, accessLevel: Access.unrestricted },
			};
			const passed = { test: { id: test.id, name: "the tagging's claim", kind: TEST_CASE_KIND.claim, accessLevel: Access.unrestricted }, result: { outcome: EARL_OUTCOME.passed } };
			await runInCall(callOf(TAGGER), () => writeEarlAssertions(at.store, { ...stated, results: [passed] }, AT));
			const correction = await within(() => writeCorrection(at.ports, { claim, reason: REASON, at: LATER, step: STEP }));
			expect(await recordOf(at.store, EARL_LABEL.assertion, correction.id, AccessQuery.all), name).toMatchObject({ mode: EARL_MODE.automatic });
			expect((await recordOf(at.store, EARL_LABEL.testCase, test.id, AccessQuery.all))?.kind, `${name}: the correction's test case is a claim`).toBe(TEST_CASE_KIND.claim);
			expect((await recordOf(at.store, TAGGING_LABEL, claim.id, AccessQuery.all))?.invalidatedAtTime, `${name}: the claim isn't marked`).toBeUndefined();
			expect(await correctionOf(at, claim), `${name}: the person's assertion that the claim passed holds over it`).toBeUndefined();
			await runInCall(callOf(CORRECTOR), () => writeCorrection(at.ports, { claim, reason: REASON, at: LATER, step: `${STEP}.2` }));
			expect(await correctionOf(at, claim), `${name}: a person's correction holds`).toMatchObject({ assertedBy: CORRECTOR, mode: EARL_MODE.manual });
		}
	});

	it("from an agent's call, writes the automatic assertion alone, which doesn't mark the claim or read as its correction", async () => {
		const at = await held();
		const claim = await tagged(at, TAGGER, Access.unrestricted);
		const correction = await runInCall(attributedCall(personCall(CORRECTOR, [EVERY_ACTION]), MODEL), () =>
			writeCorrection(at.ports, { claim, reason: REASON, at: LATER, step: STEP }),
		);
		expect(await recordOf(at.store, EARL_LABEL.assertion, correction.id, AccessQuery.all)).toMatchObject({ mode: EARL_MODE.automatic });
		expect((await recordOf(at.store, TAGGING_LABEL, claim.id, AccessQuery.all))?.invalidatedAtTime).toBeUndefined();
		expect((await runInCall(readerAt(Access.unrestricted), () => correctionsOfRecords(at.ports, [claim]))).get(curieOf(claim))).toBeUndefined();
	});

	it("names one test case for each record of one statement, held at the most widely read level that asserts it", async () => {
		const at = await held();
		const claim = await tagged(at, TAGGER, Access.unrestricted);
		const another = await tagged(at, CORRECTOR, Access.confidential);
		await corrected(at.ports, CORRECTOR, claim);
		const reads = await runAsInstance(() => correctionsOfRecords(at.ports, [another]));
		expect(reads.get(`${TAGGING_LABEL}:${another.id}`), "another tagger's record of the statement reads the correction").toMatchObject({ assertedBy: CORRECTOR });
		const declaration = claimDeclarationOf(at.ports.domains, TAGGING_LABEL);
		if (declaration === undefined) throw new Error("Tagging declares a claim");
		const testCase = recordClaimTestCase(TAGGING_LABEL, declaration, (await recordOf(at.store, TAGGING_LABEL, claim.id, AccessQuery.all)) ?? {});
		if (testCase === undefined) throw new Error("the tagging states its claim");
		expect(await runAsInstance(() => sharedTestCaseLevel(at.store, testCase, Access.confidential))).toBe(Access.unrestricted);
		expect(await runAsInstance(() => sharedTestCaseLevel(at.store, { ...testCase, id: `${testCase.id}-unheld` }, Access.confidential))).toBe(Access.confidential);
	});

	it("isn't read at unrestricted where it was written at confidential", async () => {
		const at = await held();
		const claim = await tagged(at, TAGGER, Access.confidential);
		const shown = await tagged(at, CORRECTOR, Access.unrestricted);
		await corrected(at.ports, CORRECTOR, claim);
		expect(await runInCall(readerAt(Access.unrestricted), () => correctionsOfRecords(at.ports, [shown]))).toEqual(new Map());
		expect((await runAsInstance(() => correctionsOfRecords(at.ports, [shown]))).size).toBe(1);
	});

	it("refuses a type that doesn't declare a claim, a claim the caller doesn't read, and a caller that didn't prove a key", async () => {
		const at = await held();
		expect(await refusalOf(corrected(at.ports, CORRECTOR, { label: NOTE_LABEL, id: at.note }))).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.invalid, field: "claim" },
			remedy: typeCollectionRemedy(NOTE_LABEL),
		});
		expect(await refusalOf(corrected(at.ports, CORRECTOR, { label: TAGGING_LABEL, id: "unheld" }))).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: TAGGING_LABEL, id: "unheld" } },
			remedy: typeCollectionRemedy(TAGGING_LABEL),
		});
		const claim = await tagged(at, TAGGER, Access.unrestricted);
		expect(await refusalOf(corrected(at.ports, undefined, claim))).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY });
	});
});

describe("an automatic write of a claim a person corrected", () => {
	it("is refused for the instance acting as itself and for a call attributed to a model, naming the claim and the correction to a caller who reads it", async () => {
		const at = await held();
		const claim = await tagged(at, TAGGER, Access.unrestricted);
		const correction = await corrected(at.ports, CORRECTOR, claim);
		const address = { persistedAs: EARL_LABEL.assertion, id: correction.id };
		const expected = { refused: { cause: REFUSAL_CAUSE.corrected, correction: address }, remedy: individualRemedy(address) };
		expect(await refusalOf(runAsInstance(() => at.store.create(tagging(at.note, MODEL, Access.unrestricted))))).toMatchObject(expected);
		const modelCall = { ...callOf(OPERATOR), attributedTo: MODEL };
		expect(await refusalOf(runInCall(modelCall, () => at.store.create(tagging(at.note, OPERATOR, Access.confidential))))).toMatchObject(expected);
	});

	it("is refused for a component whose delegation confines its reads to other types, which reads no correction itself", async () => {
		const at = await held();
		const claim = await tagged(at, TAGGER, Access.confidential);
		await corrected(at.ports, CORRECTOR, claim);
		const component = callerAt({ held: [EVERY_ACTION], principal: MODEL, reads: [NOTE_LABEL] });
		const write = runInCall(component, () => at.store.create(tagging(at.note, MODEL, Access.confidential)));
		const refusal = await refusalOf(write);
		const refused = { cause: REFUSAL_CAUSE.corrected, claim: { persistedAs: TAGGING_LABEL, id: expect.any(String) } };
		expect(refusal).toMatchObject({ refused, message: unreadCorrectionRefusal({ label: TAGGING_LABEL, id: refusedClaimOf(refusal) }) });
		expect(JSON.stringify([refusal, String(refusal)]), "names no correction, nor who made it, when or why").not.toMatch(
			new RegExp([EARL_LABEL.assertion, CORRECTOR, LATER, REASON].join("|")),
		);
	});

	it("is written where the claim is broader than the correction, and a person's write of a corrected claim is written", async () => {
		const at = await held();
		const claim = await tagged(at, TAGGER, Access.confidential);
		await corrected(at.ports, CORRECTOR, claim);
		expect(await runAsInstance(() => at.store.create(tagging(at.note, MODEL, Access.unrestricted))), "an unrestricted claim doesn't read a confidential correction").toEqual(
			expect.any(String),
		);
		expect(await runInCall(callOf(CORRECTOR), () => at.store.create(tagging(at.note, CORRECTOR, Access.confidential)))).toEqual(expect.any(String));
	});
});

describe("the recall of a claim", () => {
	it("removes a claim the caller made without a correction, and corrects another's claim", async () => {
		const at = await held();
		const own = await tagged(at, TAGGER, Access.unrestricted);
		const recall = (claim: TRecordName) => runInCall(callOf(TAGGER), () => recallClaim({ ...at.ports, store: at.store }, TAGGER, { claim, reason: REASON, at: LATER, step: STEP }));
		expect(await recall(own)).toEqual(own);
		expect(await recordOf(at.store, TAGGING_LABEL, own.id, AccessQuery.all)).toBeUndefined();
		expect(await readUpTo(at.store, { label: EARL_LABEL.assertion, accessLevel: AccessQuery.all }, MAX_PAGE_ROWS), "no correction is written").toEqual([]);
		const another = await tagged(at, CORRECTOR, Access.unrestricted);
		expect(await recall(another)).toMatchObject({ label: EARL_LABEL.assertion });
		expect(await recordOf(at.store, TAGGING_LABEL, another.id, AccessQuery.all)).toMatchObject({ invalidatedAtTime: LATER });
	});
});
