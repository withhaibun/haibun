/**
 * Test requirements through the reasoner: the types whose class is a subclass of earl:TestRequirement, directly or through another type,
 * the verdict of each requirement as Belnap's conjunction of its parts, the criteria among the requirements, and the proof of one
 * requirement's verdict.
 */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { Access, LinkRelations, PersistedVertexSchema } from "@haibun/core/lib/domains/resources.js";
import { UNSERVED_RECORDS } from "@haibun/core/lib/domains/resource-identity.js";
import { EARL_LABEL, EARL_OUTCOME, TEST_CASE_KIND, earlDomainDefinitions, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { EARL_TEST_REQUIREMENT, HAIBUN_URN } from "@haibun/core/lib/domains/vocabularies.js";
import { runAsInstance } from "@haibun/core/lib/domains/capability-context.js";
import { INVALIDATION_DOMAINS, InvalidationSchema, type TInvalidation } from "@haibun/core/lib/records/domains/invalidation.js";
import { rootInvalidation } from "@haibun/core/lib/records/derivations/dependencies.js";
import { NODE_KEY, referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import type { TCriteriaRead, TLatestAssertion } from "@haibun/core/lib/records/domains/task-state.js";
import { writeEarlAssertions } from "@haibun/core/lib/records/pipelines/earl-assertions.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "@haibun/core/lib/test/declared-types.js";
import { directStaleRecordsPorts } from "@haibun/core/lib/test/stale-records-ports.js";
import { reasoner } from "../root.js";
import { earlFacts } from "../derivations/earl-rules.js";
import { recordTermsOf } from "./record-terms.js";
import { TestRequirements, notCriterionSaid, notRequirementSaid } from "./requirements.js";

const [ROW, SECTION, DOCUMENT, NOTE] = ["Row", "Section", "Document", "Remark"];
const Identified = PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string() });
const Named = Identified.extend({ name: z.string() });
const requirementType = (persistedAs: string, subClassOf: string | undefined) =>
	declareDomain({
		selectors: [persistedAs.toLowerCase()],
		schema: Named,
		description: `A ${persistedAs.toLowerCase()} of a plan.`,
		topology: {
			persistedAs,
			id: "id",
			...(subClassOf === undefined ? {} : { subClassOf }),
			accessLevel: [Access.private, Access.public],
			properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel },
			displayLabel: "name",
			edges: {
				[LinkRelations.PART_OF.rel]: { rel: LinkRelations.PART_OF.rel, range: [ROW, SECTION], reference: true },
				[LinkRelations.CONFORMS_TO.rel]: { rel: LinkRelations.CONFORMS_TO.rel, range: [EARL_LABEL.testCase, DOCUMENT], reference: true },
			},
		},
	});
const DEFINITIONS = [
	requirementType(ROW, EARL_TEST_REQUIREMENT),
	requirementType(SECTION, ROW),
	requirementType(NOTE, undefined),
	declareDomain({
		selectors: ["document"],
		schema: Identified,
		description: "A document, whose id is its path.",
		topology: { persistedAs: DOCUMENT, id: "id", accessLevel: [Access.private, Access.public], properties: { id: LinkRelations.IDENTIFIER.rel } },
	}),
	...earlDomainDefinitions,
	...INVALIDATION_DOMAINS,
];
const DOMAINS = mapDefinitionsToDomains(DEFINITIONS, resolveOrigin);
const TYPES = [ROW, SECTION];
const AT = "2026-12-06T00:00:00.000Z";

const row = (id: string) => ({ persistedAs: ROW, id, name: id });
const testCase = (id: string) => ({ persistedAs: EARL_LABEL.testCase, id });
const document = (id: string) => ({ persistedAs: DOCUMENT, id });
const edge = (subject: { persistedAs: string; id: string }, object: { persistedAs: string; id: string }) => ({
	subject: { persistedAs: subject.persistedAs, id: subject.id },
	object: { persistedAs: object.persistedAs, id: object.id },
});
/** The invalidation that flags a test's assertion. */
const FLAGGING = InvalidationSchema.parse(rootInvalidation({ label: EARL_LABEL.assertion, id: "assertion flagged" }, new Date("2026-01-01T00:00:00.000Z"), Access.private));
const latest = (id: string, outcome: TLatestAssertion["outcome"], invalidation: TInvalidation | null = null): TLatestAssertion => ({
	assertion: `assertion ${id}`,
	result: `result ${id}`,
	outcome,
	generatedBy: `step ${id}`,
	invalidation,
});
const test = (id: string, assertion?: TLatestAssertion) => ({
	...testCase(id),
	name: id,
	kind: TEST_CASE_KIND.waypoint,
	...(assertion === undefined ? {} : { latest: assertion }),
});

describe("requirementClasses", () => {
	it("derives each type whose class is a subclass of earl:TestRequirement, directly or through another type, and no other", async () => {
		expect((await new TestRequirements(reasoner()).requirementClasses(DOMAINS)).sort()).toEqual(TYPES);
	});
});

describe("verdictsOf", () => {
	const passed = test("passed", latest("passed", EARL_OUTCOME.passed));
	const failed = test("failed", latest("failed", EARL_OUTCOME.failed));
	const flagged = test("flagged", latest("flagged", EARL_OUTCOME.passed, FLAGGING));
	const unasserted = test("unasserted");
	const READ: TCriteriaRead = {
		requirements: ["one", "both", "file", "bare file", "parent", "gapped", "child", "loop a", "loop b", "stale", "unasserted", "unread", "dead parent", "dead a", "dead b"].map(
			row,
		),
		conformsTo: [
			edge(row("one"), passed),
			edge(row("both"), passed),
			edge(row("both"), failed),
			edge(row("file"), document("release.feature")),
			edge(row("bare file"), document("untested.feature")),
			edge(row("loop a"), passed),
			edge(row("stale"), flagged),
			edge(row("unasserted"), unasserted),
			edge(row("unread"), testCase("unread")),
			edge(row("dead parent"), passed),
		],
		partOf: [
			edge(row("one"), row("parent")),
			edge(row("file"), row("parent")),
			edge(row("one"), row("gapped")),
			edge(row("child"), row("gapped")),
			edge(row("loop a"), row("loop b")),
			edge(row("loop b"), row("loop a")),
			edge(row("dead a"), row("dead parent")),
			edge(row("dead a"), row("dead b")),
			edge(row("dead b"), row("dead a")),
		],
		definedBy: [edge(passed, document("release.feature"))],
		tests: [passed, failed, flagged, unasserted],
	};
	const verdicts = async () => {
		const terms = await recordTermsOf(DOMAINS, UNSERVED_RECORDS);
		const { requirements, tests } = await new TestRequirements(reasoner()).verdictsOf({ read: READ, terms, facts: earlFacts(READ, TYPES, terms) });
		return {
			requirements: new Map(requirements.map(({ id, verdict, stale }) => [id, { verdict, stale }])),
			parts: new Map(requirements.map(({ id, tests, parts }) => [id, [...tests, ...parts].map((part) => part.id).sort()])),
			tests: new Map(tests.map(({ id, verdict }) => [id, verdict])),
		};
	};

	it("proves a requirement whose every part is told true, and refutes one where a part is told false", async () => {
		const { requirements } = await verdicts();
		expect(requirements.get("one")).toEqual({ verdict: VERDICT.proved, stale: false });
		expect(requirements.get("both")).toEqual({ verdict: VERDICT.refuted, stale: false });
		expect(requirements.get("file"), "a file's part is each test it defines").toEqual({ verdict: VERDICT.proved, stale: false });
		expect(requirements.get("parent"), "a requirement's part is each requirement that is part of it").toEqual({ verdict: VERDICT.proved, stale: false });
	});

	it("leaves unknown a requirement with a part that is told neither: a file no test defines, a test without an assertion, or a requirement without a test", async () => {
		const { requirements } = await verdicts();
		expect(requirements.get("bare file")?.verdict).toBe(VERDICT.unknown);
		expect(requirements.get("unasserted")?.verdict).toBe(VERDICT.unknown);
		expect(requirements.get("gapped")?.verdict).toBe(VERDICT.unknown);
	});

	it("lists as criteria only the requirements that conform to a target, directly or through a part, and reads a cycle of parts once", async () => {
		const { requirements } = await verdicts();
		expect(requirements.has("child"), "a requirement that conforms to no target isn't a criterion").toBe(false);
		expect(requirements.get("loop a")?.verdict).toBe(VERDICT.proved);
		expect(requirements.get("loop b")?.verdict).toBe(VERDICT.proved);
	});

	it("leaves unknown a requirement with parts that are part of each other and reach no test, though its own test passed", async () => {
		const { requirements } = await verdicts();
		expect(requirements.get("dead parent")?.verdict).toBe(VERDICT.unknown);
		expect(requirements.has("dead a"), "requirements that reach no test aren't criteria").toBe(false);
	});

	it("lists as a requirement's parts its tests and the criteria that are part of it, and not a requirement that isn't a criterion", async () => {
		const { parts } = await verdicts();
		expect(parts.get("gapped")).toEqual(["one"]);
		expect(parts.get("dead parent")).toEqual(["passed"]);
	});

	it("lists of a requirement's tests those the caller reads, and names the other by the target it conforms to, which leaves it unknown", async () => {
		const terms = await recordTermsOf(DOMAINS, UNSERVED_RECORDS);
		const { requirements, tests } = await new TestRequirements(reasoner()).verdictsOf({ read: READ, terms, facts: earlFacts(READ, TYPES, terms) });
		const listed = new Set(tests.map(({ id }) => id));
		expect(requirements.flatMap((requirement) => requirement.tests).filter(({ id }) => !listed.has(id))).toEqual([]);
		expect(requirements.find(({ id }) => id === "unread")).toMatchObject({ targets: [testCase("unread")], verdict: VERDICT.unknown });
	});

	it("states a requirement stale where an invalidation flags the assertion of a test beneath it, and each test's own verdict", async () => {
		const { requirements, tests } = await verdicts();
		expect(requirements.get("stale")).toEqual({ verdict: VERDICT.proved, stale: true });
		expect(Object.fromEntries(tests)).toEqual({ passed: VERDICT.proved, failed: VERDICT.refuted, flagged: VERDICT.proved, unasserted: VERDICT.unknown });
	});
});

describe("requirementDerivation", () => {
	const WAYPOINT = waypointTestCase("the release is signed").id;
	const stored = async () => {
		const store = storeOfDomains(DEFINITIONS, OPEN_TEST_LEVELS);
		const ports = directStaleRecordsPorts(store, DOMAINS);
		const node = (persistedAs: string, id: string, edges: Record<string, unknown> = {}) => ({
			[NODE_KEY.type]: persistedAs,
			id,
			name: id,
			generatedAtTime: AT,
			accessLevel: Access.public,
			...edges,
		});
		await store.merge(node(ROW, "signed", { [LinkRelations.CONFORMS_TO.rel]: referenceTo(EARL_LABEL.testCase, WAYPOINT) }));
		await store.merge(node(ROW, "heading"));
		await store.merge(node(NOTE, "remark"));
		await runAsInstance(() =>
			writeEarlAssertions(
				store,
				{
					accessLevel: Access.private,
					assertor: { id: HAIBUN_URN.actuality, name: "the test's actuality" },
					subject: { id: "urn:test:config" },
					step: "step 1",
					results: [{ test: { id: WAYPOINT, name: "the release is signed", kind: TEST_CASE_KIND.waypoint }, result: { outcome: EARL_OUTCOME.failed } }],
				},
				AT,
			),
		);
		return ports;
	};

	it("states the verdict of a requirement with the frames of its proof, which name the test told false", async () => {
		const derivation = await new TestRequirements(reasoner()).requirementDerivation(await stored(), UNSERVED_RECORDS, row("signed"));
		if ("refused" in derivation) throw new Error(`the read was refused: ${JSON.stringify(derivation)}`);
		expect(derivation.verdict).toBe(VERDICT.refuted);
		expect(derivation.calls).toEqual([]);
		expect(
			derivation.frames.some(({ nodes }) => nodes.includes(WAYPOINT)),
			"a frame names the test the requirement conforms to",
		).toBe(true);
		expect(derivation.reason).toContain(`${EARL_LABEL.testCase}:${WAYPOINT}`);
	});

	it("refuses a record that isn't a requirement, and a requirement that conforms to no test", async () => {
		const ports = await stored();
		await expect(new TestRequirements(reasoner()).requirementDerivation(ports, UNSERVED_RECORDS, { persistedAs: NOTE, id: "remark" })).rejects.toThrow(
			notRequirementSaid(`${NOTE}:remark`, TYPES),
		);
		await expect(new TestRequirements(reasoner()).requirementDerivation(ports, UNSERVED_RECORDS, row("heading"))).rejects.toThrow(notCriterionSaid(`${ROW}:heading`));
	});
});
