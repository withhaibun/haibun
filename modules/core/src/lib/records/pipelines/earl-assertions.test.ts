import { describe, it, expect } from "vitest";
import {
	ATTESTATION_STATE,
	attestationAssertions,
	attestationId,
	EARL_ASSERTION_EDGE,
	EARL_LABEL,
	EARL_MODE,
	EARL_OUTCOME,
	EARL_RESULT_EDGE,
	earlDomainDefinitions,
	quorumTestCase,
	TEST_CASE_KIND,
	TestCaseSchema,
	waypointAssertions,
	type TAttested,
	type TEarlAssertions,
} from "../../domains/earl.js";
import { attestationsOf, claimAssertions, writeAttestation, writeEarlAssertions } from "./earl-assertions.js";
import { attributedCall, runAsInstance, runInCall } from "../../domains/capability-context.js";
import { EVERY_ACTION } from "../../domains/actions.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { carriedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { curieOf, referenceTo } from "../domains/unit.js";
import { individualRemedy } from "../../domains/references.js";
import { QUORUM_NAMESPACE } from "../../domains/vocabularies.js";
import { PRINCIPAL_LABEL } from "../../domains/record-labels.js";
import { buildConcernCatalog, getJsonLdContext, MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { toRegisteredDomain } from "../../domains/domains.js";
import { Access, HAIBUN_NS, SEQ_PATH_LABEL, AccessQuery } from "../../domains/resources.js";
import { itemAt } from "../../domains/item-at.js";
import { readUpTo, recordOf } from "./record-reads.js";
import { declaredTypeOf, storeDeclaring, TEST_LEVELS } from "../../test/declared-types.js";
import {
	EARL_ASSERTED_BY,
	EARL_ASSERTION,
	EARL_ASSERTOR,
	EARL_INFO,
	EARL_OUTCOME_PROPERTY,
	EARL_POINTER,
	EARL_RESULT,
	EARL_SUBJECT,
	EARL_TEST,
	EARL_TEST_CASE,
	EARL_TEST_CRITERION,
	EARL_TEST_RESULT,
	EARL_TEST_SUBJECT,
	NAMESPACE,
	WAS_STATED_BY,
	PROV_USED,
	PTR_EXPRESSION,
	PTR_POINTER,
	RDFS_SUB_CLASS_OF,
	hbnTerm,
	SCHEMA_IS_PART_OF,
} from "../../domains/vocabularies.js";
import { resolveOrigin } from "../../adapters/source-files.js";
import { personCall } from "../../test/lib.js";

/** The EARL types, declared so the store reads their records. */
const EARL_TYPES = Object.fromEntries(earlDomainDefinitions.map(declaredTypeOf));

const registered = Object.fromEntries(earlDomainDefinitions.map((definition) => [definition.selectors[0], toRegisteredDomain(definition, resolveOrigin)]));

const STEP = "1791034142780-1.0.1.2";
/** The time the assertions are written at. */
const AT = "2026-11-30T00:00:00.000Z";
/** A time after AT. */
const LATER = "2026-12-01T00:00:00.000Z";
/** The page the checker tested. */
const PAGE = "https://example.com/page";
const IMAGE_ALT = { id: "https://example.com/rules/image-alt", name: "Images must have alternative text", kind: TEST_CASE_KIND.check, tags: ["wcag2a", "wcag111"] };
const TITLE = { id: "https://example.com/rules/document-title", name: "Documents must have a title", kind: TEST_CASE_KIND.check };
const assertions = (step: string): TEarlAssertions => ({
	accessLevel: Access.confidential,
	assertor: { id: "https://example.com/checker/1.0", name: "checker 1.0" },
	subject: { id: PAGE, url: PAGE },
	step,
	results: [
		{ test: IMAGE_ALT, result: { outcome: EARL_OUTCOME.failed, info: "Fix the image", pointers: ["#hero img"], impact: "critical" } },
		{ test: TITLE, result: { outcome: EARL_OUTCOME.passed } },
	],
});

describe("EARL types", () => {
	it("are persisted types the concern catalog accepts, each assertion edge reaching its EARL class", () => {
		const catalog = buildConcernCatalog(registered, []);
		expect(catalog.persisted[EARL_LABEL.assertion]?.edges).toMatchObject({
			[EARL_ASSERTION_EDGE.assertedBy]: { targets: [EARL_LABEL.assertor, PRINCIPAL_LABEL] },
			[EARL_ASSERTION_EDGE.subject]: { targets: [EARL_LABEL.testSubject] },
			[EARL_ASSERTION_EDGE.test]: { targets: [EARL_LABEL.testCase] },
			[EARL_ASSERTION_EDGE.result]: { targets: [EARL_LABEL.testResult] },
			[EARL_ASSERTION_EDGE.wasStatedBy]: { targets: [SEQ_PATH_LABEL] },
		});
	});
	it("serve each class as a subclass of its EARL class, and each property as its EARL term", () => {
		const served = getJsonLdContext(registered, HAIBUN_NS);
		const context = served["@context"] as Record<string, { "@id": string; "@context": Record<string, { "@id": string }> }>;
		const superclassOf = (label: string): unknown => served["@graph"].find((node) => node["@id"] === context[label]?.["@id"])?.[RDFS_SUB_CLASS_OF];
		const assertion = context[EARL_LABEL.assertion];
		expect(superclassOf(EARL_LABEL.assertion)).toContainEqual({ "@id": EARL_ASSERTION });
		expect(Object.fromEntries(Object.values(EARL_ASSERTION_EDGE).map((edge) => [edge, assertion?.["@context"][edge]?.["@id"]]))).toEqual({
			assertedBy: EARL_ASSERTED_BY,
			subject: EARL_SUBJECT,
			test: EARL_TEST,
			result: EARL_RESULT,
			wasStatedBy: WAS_STATED_BY,
			used: PROV_USED,
			assumedIn: SCHEMA_IS_PART_OF,
		});
		const result = context[EARL_LABEL.testResult];
		expect(superclassOf(EARL_LABEL.testResult)).toContainEqual({ "@id": EARL_TEST_RESULT });
		expect([result?.["@context"].outcome, result?.["@context"].pointers, result?.["@context"].info]).toEqual([
			{ "@id": EARL_OUTCOME_PROPERTY, "@type": "@vocab", "@context": { "@vocab": NAMESPACE.earl } },
			{ "@id": EARL_POINTER, "@type": "@id" },
			{ "@id": EARL_INFO },
		]);
		expect(assertion?.["@context"].mode).toEqual({ "@id": "earl:mode", "@type": "@vocab", "@context": { "@vocab": NAMESPACE.earl } });
		const pointer = context[EARL_LABEL.pointer];
		expect(superclassOf(EARL_LABEL.pointer)).toContainEqual({ "@id": PTR_POINTER });
		expect(pointer?.["@context"].expression?.["@id"]).toBe(PTR_EXPRESSION);
		for (const [label, earl] of [
			[EARL_LABEL.assertor, EARL_ASSERTOR],
			[EARL_LABEL.testSubject, EARL_TEST_SUBJECT],
			[EARL_LABEL.testCase, EARL_TEST_CASE],
		] as const)
			expect(superclassOf(label)).toContainEqual({ "@id": earl });
	});
	it("serve a test case as a test criterion, EARL's root of what is tested, with its kind as a term of its own", () => {
		const served = getJsonLdContext(registered, HAIBUN_NS);
		const context = served["@context"] as Record<string, { "@id": string; "@context": Record<string, { "@id": string }> }>;
		const testCase = context[EARL_LABEL.testCase];
		expect(served["@graph"].find((node) => node["@id"] === testCase?.["@id"])?.[RDFS_SUB_CLASS_OF]).toContainEqual({ "@id": EARL_TEST_CRITERION });
		expect(testCase?.["@context"].kind?.["@id"]).toBe(hbnTerm("testKind"));
	});
	it("serve a test subject's file by its path, and the subject it is part of", () => {
		const subject = (getJsonLdContext(registered, HAIBUN_NS)["@context"] as Record<string, { "@context": Record<string, { "@id": string }> }>)[EARL_LABEL.testSubject];
		expect(subject?.["@context"].isPartOf?.["@id"]).toBe(SCHEMA_IS_PART_OF);
		expect(subject?.["@context"].sourcePath).toBeDefined();
	});
});

describe("a test case's kind", () => {
	const stated = { id: "urn:test:case", name: "a case", accessLevel: Access.unrestricted, generatedAtTime: AT };
	it("is required, so a writer that doesn't state it is refused", () => {
		expect(TestCaseSchema.safeParse(stated).success).toBe(false);
		expect(TestCaseSchema.safeParse({ ...stated, kind: "Other" }).success).toBe(false);
		expect(TestCaseSchema.safeParse({ ...stated, kind: TEST_CASE_KIND.feature }).success).toBe(true);
	});
	it("is a waypoint for a waypoint's verdict, a quorum for an attestation and a check for a claim the reasoner tests", () => {
		const asserted = { step: STEP, info: "", used: [], accessLevel: Access.confidential, testCaseLevel: Access.confidential };
		const waypoint = waypointAssertions({ id: "urn:test:a", name: "a" }, { id: PAGE }, { ...asserted, verdict: "proved", outcome: "Supper is served" });
		expect(waypoint.results[0]?.test.kind).toBe(TEST_CASE_KIND.waypoint);
		const attestation = attestationAssertions({ id: "urn:test:a", name: "a" }, { label: "Proposal", id: "p1" }, { ...asserted, outcome: EARL_OUTCOME.passed });
		expect(attestation.results[0]?.test.kind).toBe(TEST_CASE_KIND.quorum);
		const [claims] = claimAssertions(STEP, [{ subject: { label: "Note", id: "n1" }, test: "consistent", verdict: "proved", proof: "" }], Access.confidential);
		expect(claims?.results[0]?.test.kind).toBe(TEST_CASE_KIND.check);
	});
});

describe("writeEarlAssertions", () => {
	it("states a test case again at a later time without changing its version, so an update of it from an earlier read isn't refused", async () => {
		const store = storeDeclaring(EARL_TYPES, TEST_LEVELS);
		await runAsInstance(() => writeEarlAssertions(store, assertions(STEP), AT));
		const test = { label: EARL_LABEL.testCase, id: IMAGE_ALT.id };
		const read = await store.versionOf(test);
		await runAsInstance(() => writeEarlAssertions(store, assertions(`${STEP}.1`), LATER));
		expect(await store.versionOf(test)).toBe(read);
		await store.update({ accessLevel: Access.confidential, "@type": EARL_LABEL.testCase, "@id": IMAGE_ALT.id, name: "Images need alternative text" }, read);
		expect(await recordOf(store, EARL_LABEL.testCase, IMAGE_ALT.id, AccessQuery.all)).toMatchObject({ name: "Images need alternative text", generatedAtTime: AT });
	});

	it("records each result as an assertion the step made, linked to the assertor, the subject, the test case and the result", async () => {
		const store = storeDeclaring(EARL_TYPES, TEST_LEVELS);
		const ids = await runAsInstance(() => writeEarlAssertions(store, assertions(STEP), AT));
		expect(ids).toEqual([`${STEP} ${PAGE} ${IMAGE_ALT.id}`, `${STEP} ${PAGE} ${TITLE.id}`]);
		const edges = await store.query({ subject: itemAt(ids, 0), namedGraph: EARL_LABEL.assertion });
		const target = (edge: string) => edges.find((quad) => quad.predicate === edge);
		expect(target(EARL_ASSERTION_EDGE.assertedBy)).toMatchObject({ object: "https://example.com/checker/1.0", objectType: EARL_LABEL.assertor });
		expect(target(EARL_ASSERTION_EDGE.subject)).toMatchObject({ object: PAGE, objectType: EARL_LABEL.testSubject });
		expect(target(EARL_ASSERTION_EDGE.test)).toMatchObject({ object: IMAGE_ALT.id, objectType: EARL_LABEL.testCase });
		expect(target(EARL_ASSERTION_EDGE.wasStatedBy)).toMatchObject({ object: STEP, objectType: SEQ_PATH_LABEL });
		const resultId = String(target(EARL_ASSERTION_EDGE.result)?.object);
		expect(await recordOf(store, EARL_LABEL.testResult, resultId, AccessQuery.all)).toMatchObject({ outcome: EARL_OUTCOME.failed, info: "Fix the image", impact: "critical" });
		const resultEdges = await store.query({ subject: resultId, namedGraph: EARL_LABEL.testResult });
		const pointerEdge = resultEdges.find((quad) => quad.predicate === EARL_RESULT_EDGE.pointer);
		expect(pointerEdge).toMatchObject({ objectType: EARL_LABEL.pointer });
		expect(await recordOf(store, EARL_LABEL.pointer, String(pointerEdge?.object), AccessQuery.all)).toMatchObject({ expression: "#hero img" });
		expect(await recordOf(store, EARL_LABEL.assertion, itemAt(ids, 0), AccessQuery.all)).toMatchObject({ mode: EARL_MODE.automatic });
	});
	it("shares one record of a test case, an assertor and a subject among the assertions that name them", async () => {
		const store = storeDeclaring(EARL_TYPES, TEST_LEVELS);
		await runAsInstance(() => writeEarlAssertions(store, assertions(STEP), AT));
		await runAsInstance(() => writeEarlAssertions(store, assertions(`${STEP}.1`), AT));
		expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.assertion }, MAX_PAGE_ROWS)).toHaveLength(4);
		expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.testResult }, MAX_PAGE_ROWS)).toHaveLength(4);
		expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.testCase }, MAX_PAGE_ROWS)).toHaveLength(2);
		expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.assertor }, MAX_PAGE_ROWS)).toHaveLength(1);
		expect(await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.testSubject }, MAX_PAGE_ROWS)).toHaveLength(1);
	});

	it("holds an assertion's assertor, subject, test case and result at the level each states, so a confidential assertion isn't read at unrestricted", async () => {
		const store = storeDeclaring(EARL_TYPES, TEST_LEVELS);
		const accessLevel = Access.confidential;
		await runAsInstance(() =>
			writeEarlAssertions(
				store,
				{
					accessLevel,
					assertor: { id: "urn:test:inbox", name: "an inbox", accessLevel },
					subject: { id: PAGE, url: PAGE, accessLevel },
					step: STEP,
					results: [{ test: { ...TITLE, accessLevel }, result: { outcome: EARL_OUTCOME.failed } }],
				},
				AT,
			),
		);
		for (const label of [EARL_LABEL.assertor, EARL_LABEL.testSubject, EARL_LABEL.testCase, EARL_LABEL.testResult]) {
			expect(await readUpTo(store, { label, accessLevel: Access.unrestricted }, MAX_PAGE_ROWS), `${label} at unrestricted`).toEqual([]);
			expect(await readUpTo(store, { label, accessLevel }, MAX_PAGE_ROWS), `${label} at confidential`).toHaveLength(1);
		}
	});
});

describe("an attestation", () => {
	const [REQUESTER, GRANTOR] = ["did:example:requester", "did:example:grantor"];
	const CHANGE = { label: "Proposal", id: "p1" };
	const TEST = quorumTestCase(CHANGE).id;
	const SUBJECT = curieOf(CHANGE);
	const ASSERTOR = { id: "urn:test:autonomic", name: "the autonomic stepper" };
	const attested: TAttested = { step: STEP, outcome: EARL_OUTCOME.passed, info: "granted", used: [], accessLevel: Access.confidential, testCaseLevel: Access.confidential };
	const asPrincipal = <T>(principal: string, within: () => Promise<T>) => runInCall(personCall(principal, [EVERY_ACTION]), within);
	const attest = (store: ReturnType<typeof storeDeclaring>, principal: string) => asPrincipal(principal, () => writeAttestation(store, ASSERTOR, CHANGE, attested, AT));

	it("names the record's quorum test case, by the record's typed CURIE", () => {
		expect(quorumTestCase(CHANGE)).toEqual({ label: EARL_LABEL.testCase, id: `${QUORUM_NAMESPACE}${encodeURIComponent(SUBJECT)}` });
	});
	it("is the call's principal's, by its subject, its test, its assertor and its mode, held at the record's level", async () => {
		const store = storeDeclaring(EARL_TYPES, TEST_LEVELS);
		const written = await attest(store, GRANTOR);
		expect(written).toEqual({ label: EARL_LABEL.assertion, id: attestationId(SUBJECT, TEST, GRANTOR, EARL_MODE.manual) });
		const edges = await store.query({ subject: written.id, namedGraph: EARL_LABEL.assertion });
		expect(edges.find((quad) => quad.predicate === EARL_ASSERTION_EDGE.assertedBy)).toMatchObject({ object: GRANTOR, objectType: PRINCIPAL_LABEL });
		expect(await recordOf(store, EARL_LABEL.assertion, written.id, AccessQuery.all)).toMatchObject({ mode: EARL_MODE.manual, accessLevel: Access.confidential });
		expect(await readUpTo(store, { label: EARL_LABEL.assertion, accessLevel: Access.unrestricted }, MAX_PAGE_ROWS)).toEqual([]);
	});
	it("leaves the record and the quorum test case another attestation named as they are, so a write from an earlier read of them isn't refused", async () => {
		const store = storeDeclaring(EARL_TYPES, TEST_LEVELS);
		await attest(store, REQUESTER);
		const versions = () => Promise.all([store.versionOf(quorumTestCase(CHANGE)), store.versionOf({ label: EARL_LABEL.testSubject, id: SUBJECT })]);
		const read = await versions();
		await asPrincipal(GRANTOR, () => writeAttestation(store, ASSERTOR, CHANGE, attested, LATER));
		expect(await versions()).toEqual(read);
	});
	it("names the instance's declared assertor where the instance acts as itself", async () => {
		const store = storeDeclaring(EARL_TYPES, TEST_LEVELS);
		expect(await runAsInstance(() => writeAttestation(store, ASSERTOR, CHANGE, attested, AT))).toEqual({
			label: EARL_LABEL.assertion,
			id: attestationId(SUBJECT, TEST, ASSERTOR.id, EARL_MODE.automatic),
		});
	});
	it("stands beside the automatic attestation of a model that acted for its principal, each held under its own mode", async () => {
		const store = storeDeclaring(EARL_TYPES, TEST_LEVELS);
		const asModel = runInCall(attributedCall(personCall(GRANTOR, [EVERY_ACTION]), "capitalize/tools"), () => writeAttestation(store, ASSERTOR, CHANGE, attested, AT));
		expect(await asModel).toEqual({ label: EARL_LABEL.assertion, id: attestationId(SUBJECT, TEST, GRANTOR, EARL_MODE.automatic) });
		expect(await attest(store, GRANTOR)).toEqual({ label: EARL_LABEL.assertion, id: attestationId(SUBJECT, TEST, GRANTOR, EARL_MODE.manual) });
		const read = await runAsInstance(() => attestationsOf(store, CHANGE));
		expect(read.map(({ assertedBy, mode }) => `${assertedBy} ${mode}`).sort()).toEqual([`${GRANTOR} ${EARL_MODE.automatic}`, `${GRANTOR} ${EARL_MODE.manual}`]);
	});
	it("holds the signed request its call arrived as, which a read of the record's attestations returns", async () => {
		const store = storeDeclaring(EARL_TYPES, TEST_LEVELS);
		const signedRequest = { method: "POST", url: "http://space.test/rpc/grant", headers: { host: "space.test", signature: "sig" }, body: "{}" };
		const signed = { ...personCall(GRANTOR, [EVERY_ACTION]), signedRequest };
		await runInCall(signed, () => writeAttestation(store, ASSERTOR, CHANGE, attested, AT));
		const [read] = await runAsInstance(() => attestationsOf(store, CHANGE));
		expect(read?.signedRequest && JSON.parse(read.signedRequest)).toEqual(signedRequest);
	});
	it("is written once by one principal, and is read once for each principal that attested the record", async () => {
		const store = storeDeclaring(EARL_TYPES, TEST_LEVELS);
		await attest(store, REQUESTER);
		const again = await attest(store, REQUESTER).then(() => ({}), carriedRefusal);
		expect(again).toEqual({
			refused: {
				cause: REFUSAL_CAUSE.lifecycle,
				record: { persistedAs: CHANGE.label, id: CHANGE.id },
				state: ATTESTATION_STATE.attested,
				requires: [ATTESTATION_STATE.unattested],
			},
			remedy: individualRemedy({ persistedAs: CHANGE.label, id: CHANGE.id }),
		});
		expect((await runAsInstance(() => attestationsOf(store, CHANGE))).map(({ assertedBy }) => assertedBy)).toEqual([REQUESTER]);
		await attest(store, GRANTOR);
		const read = await runAsInstance(() => attestationsOf(store, CHANGE));
		expect(read.map(({ assertedBy }) => assertedBy).sort()).toEqual([GRANTOR, REQUESTER]);
	});
	it("is refused by the store under another id, so a writer doesn't take the id of another principal's attestation", async () => {
		const store = storeDeclaring(EARL_TYPES, TEST_LEVELS);
		const refusalOf = (write: Promise<unknown>) => write.then(() => ({}), carriedRefusal);
		const stepKeyed = asPrincipal(REQUESTER, () => writeEarlAssertions(store, attestationAssertions(ASSERTOR, CHANGE, attested), AT));
		const expected = attestationId(SUBJECT, TEST, REQUESTER, EARL_MODE.manual);
		expect(await refusalOf(stepKeyed)).toEqual({
			refused: { cause: REFUSAL_CAUSE.mismatch, field: "id", expected, stated: `${STEP} ${SUBJECT} ${TEST}` },
			remedy: { do: REMEDY.edit, field: "id" },
		});
		const asGrantor = asPrincipal(REQUESTER, () =>
			store.create({
				accessLevel: Access.confidential,
				"@type": EARL_LABEL.assertion,
				id: attestationId(SUBJECT, TEST, GRANTOR, EARL_MODE.manual),
				generatedAtTime: AT,
				[EARL_ASSERTION_EDGE.subject]: referenceTo(EARL_LABEL.testSubject, SUBJECT),
				[EARL_ASSERTION_EDGE.test]: referenceTo(EARL_LABEL.testCase, TEST),
			}),
		);
		expect(await refusalOf(asGrantor)).toMatchObject({
			refused: { cause: REFUSAL_CAUSE.mismatch, field: "id", expected, stated: attestationId(SUBJECT, TEST, GRANTOR, EARL_MODE.manual) },
		});
	});
});
