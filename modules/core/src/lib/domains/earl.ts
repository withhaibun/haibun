/**
 * Test results as records, in the W3C Evaluation and Report Language (EARL 1.0, https://www.w3.org/TR/EARL10-Schema/).
 *
 * An assertion states that an assertor tested a subject against a test case, and links the result: its outcome, where in
 * the subject it applies, and what the assertor states about it. Each is a record of its own, as EARL defines each as a
 * class, so a test case or a subject that several assertions name is one record they share. An assertion links to the
 * step that made it, so what a step found is read the same way as what a step produced. Each type records a check actuality made,
 * so actuality writes an assertion while any step is in progress, and a step's contract doesn't list it.
 */
import { MAKER } from "./domain-topology.js";
import { MADE_HERE, namedByItself } from "./record-identity.js";
import {
	DCTERMS_DESCRIPTION,
	EARL_ASSERTED_BY,
	EARL_ASSERTION,
	EARL_ASSERTOR,
	EARL_INFO,
	EARL_MODE_PROPERTY,
	EARL_OUTCOME_PROPERTY,
	EARL_POINTER,
	EARL_RESULT,
	EARL_SUBJECT,
	EARL_TEST,
	EARL_TEST_CASE,
	EARL_TEST_CRITERION,
	EARL_TEST_RESULT,
	EARL_TEST_SUBJECT,
	hbnTerm,
	NAMESPACE,
	PROV_AGENT,
	PROV_BUNDLE,
	PTR_EXPRESSION,
	PTR_POINTER,
	WATCHED_NAMESPACE,
	WAYPOINT_NAMESPACE,
	CLAIM_NAMESPACE,
	QUORUM_NAMESPACE,
	SCHEMA_IS_PART_OF,
	SEC_PROOF,
	HAIBUN_URN,
} from "./vocabularies.js";
import type { TIndividualAddress } from "./references.js";
import type { TUnleveledRecord } from "./resource-identity.js";
import { TEXT_COLUMN } from "./note-domain.js";
import { VERDICT, type TVerdict } from "./protocol.js";
import { curieOf, type TRecordName, type TReference } from "../records/domains/unit.js";
import { canonicalJson, contentHash } from "./content-address.js";
import * as z from "zod";
import {
	ACCESS_BROADEST_FIRST,
	AccessLevelSchema,
	ASSERTION_SET_LABEL,
	LinkRelations,
	type AccessLevel,
	PersistedVertexSchema,
	PRINCIPAL_LABEL,
	RESOURCE_LABEL,
	SEQ_PATH_LABEL,
	type TDomainDefinition,
} from "./resources.js";
import { declareDomain } from "./declared-at.js";
import type { TTypeLevels } from "./domain-topology.js";
import { MAX_PAGE_ROWS } from "./counted-pages.js";
import { MEDIA_TYPE } from "./media-types.js";

/** The types the EARL classes are recorded as, and the type of a set of assertions a hypothesis states (`prov:Bundle`). */
export const EARL_LABEL = {
	assertion: "Assertion",
	assertor: "Assertor",
	testSubject: "TestSubject",
	testCase: "TestCase",
	testResult: "TestResult",
	pointer: "Pointer",
	assertionSet: ASSERTION_SET_LABEL,
} as const;

/** The domain of a test case. */
export const TEST_CASE_DOMAIN = "earl-test-case";

/** The kinds of test case, each stated by the writer of its assertion: a waypoint's proof, a statement a subscriber watches, a feature of a
 *  config's run, the claim a record states, a record's quorum, and a check an assertor names by its own id, such as an accessibility rule. */
export const TEST_CASE_KIND = { waypoint: "Waypoint", watchedStatement: "WatchedStatement", feature: "Feature", claim: "Claim", quorum: "Quorum", check: "Check" } as const;
export type TTestCaseKind = (typeof TEST_CASE_KIND)[keyof typeof TEST_CASE_KIND];

// C-DECISION: a waypoint, a watched statement and a feature are judged by a proof or a run this instance makes, so the instance alone tests them. Another principal's assertion of one is held and
// read as that principal's, and states no verdict of the test case.
/** The kinds of test case that this instance alone tests. */
export const INSTANCE_TESTED_KINDS: ReadonlySet<unknown> = new Set([TEST_CASE_KIND.waypoint, TEST_CASE_KIND.watchedStatement, TEST_CASE_KIND.feature]);
/** The assertors this instance names as itself: actuality, its reasoner, its staleness engine, and what proves the requirements of its deployment. */
export const INSTANCE_ASSERTORS: ReadonlySet<string> = new Set([HAIBUN_URN.actuality, HAIBUN_URN.reasoner, HAIBUN_URN.stalenessEngine, HAIBUN_URN.deployment]);

/** What the test cases of each kind are, in EARL's terms, as a view's section of them states it in one line. */
export const TEST_CASE_KIND_HOLDS: Record<TTestCaseKind, string> = {
	[TEST_CASE_KIND.waypoint]: "Named results that steps can bring about. Each is judged by the last time its steps ran.",
	[TEST_CASE_KIND.watchedStatement]: "Statements that someone is watching. Each is checked again when a record it depends on changes.",
	[TEST_CASE_KIND.feature]: "Automated tests, written as features. Each is judged by its last run.",
	[TEST_CASE_KIND.claim]: "Statements made by records. Each is judged from the facts this instance has.",
	[TEST_CASE_KIND.quorum]: "Decisions that need several approvals. Each is met once enough of them have been given.",
	[TEST_CASE_KIND.check]: "Checks reported by a tool or a person, such as an accessibility rule.",
};

/** What a requirement is, in EARL's terms, as a view's section of requirements states it in one line. */
export const TEST_REQUIREMENT_HOLDS = "What must be true. A requirement is proved once all of its tests and all of its parts are proved.";

/** Whether `address` is an EARL TestCase's, whose assertions state its own verdict. */
export const isTestCase = ({ persistedAs }: Pick<TIndividualAddress, "persistedAs">): boolean => persistedAs === EARL_LABEL.testCase;

/** The EARL TestCase of the waypoint `outcome`: the record a record's dcterms:conformsTo names, and whose assertions state the waypoint's verdict. */
export const waypointTestCase = (outcome: string) => ({ persistedAs: EARL_LABEL.testCase, id: `${WAYPOINT_NAMESPACE}${encodeURIComponent(outcome)}` });

/** Returns the outcome of the waypoint whose test case is `id`, which reverses `waypointTestCase`. Throws for the id of another test. */
export function waypointOutcomeOf(id: string): string {
	if (!id.startsWith(WAYPOINT_NAMESPACE)) throw new Error(notWaypointTestRefusal(id));
	return decodeURIComponent(id.slice(WAYPOINT_NAMESPACE.length));
}

/** The refusal of a test's id that isn't a waypoint's. */
export const notWaypointTestRefusal = (id: string): string => `${id} isn't the id of a waypoint's test case, which starts with ${WAYPOINT_NAMESPACE}`;

/** The EARL TestCase of the statement a subscriber watches as the standing query `query`, by the query's id: a subscriber's own, since
 *  another subscriber, or one at another level, watches another statement under the same name. */
export const watchedTestCase = (query: string) => ({ persistedAs: EARL_LABEL.testCase, id: `${WATCHED_NAMESPACE}${query}` });

/** The EARL TestCase of the claim a `label` record states through the values `key` of its claim key, in the key's order: every record
 *  that states the same values names it, whichever source, turn or extraction wrote the record. */
export const claimTestCase = (label: string, key: readonly unknown[]): TRecordName => ({
	label: EARL_LABEL.testCase,
	id: `${CLAIM_NAMESPACE}${label}:${contentHash(canonicalJson(key))}`,
});

/** The EARL TestCase of the quorum of `record`, such as a change request: each principal that requests or grants the record attests
 *  against it, and the record's quorum counts the distinct principals whose attestation passed. */
export const quorumTestCase = (record: TRecordName): TRecordName => ({ label: EARL_LABEL.testCase, id: `${QUORUM_NAMESPACE}${encodeURIComponent(curieOf(record))}` });

/** Whether `test` names a quorum test case (`quorumTestCase`), whose assertions are attestations. */
export const isQuorumTest = (test: string): boolean => test.startsWith(QUORUM_NAMESPACE);

/** The id of the attestation `assertor` states of `subject` against the quorum test case `test` in `mode`: its subject, its test, its
 *  assertor and its mode, so one assertor attests one subject once in each mode, and a person's manual attestation stands beside the
 *  automatic one of the model that acted for them. */
export const attestationId = (subject: string, test: string, assertor: string, mode: string): string => `${subject} ${test} ${assertor} ${mode}`;

/** The outcomes EARL defines (earl:OutcomeValue). */
export const EARL_OUTCOME = { passed: "passed", failed: "failed", cantTell: "cantTell", inapplicable: "inapplicable", untested: "untested" } as const;
export const EarlOutcomeSchema = z.enum(EARL_OUTCOME);
export type TEarlOutcome = z.infer<typeof EarlOutcomeSchema>;
/** The domain of an EARL outcome a step's line states. */
export const DOMAIN_EARL_OUTCOME = "earl-outcome";

/** The EARL outcome of each verdict, and the verdict each outcome states. U-DECISION: a contradiction's outcome is cantTell, since its proof
 *  holds and is refuted at once. */
export const OUTCOME_OF_VERDICT = {
	[VERDICT.proved]: EARL_OUTCOME.passed,
	[VERDICT.refuted]: EARL_OUTCOME.failed,
	[VERDICT.unknown]: EARL_OUTCOME.cantTell,
	[VERDICT.contradiction]: EARL_OUTCOME.cantTell,
} as const satisfies Record<TVerdict, string>;
export const VERDICT_OF_OUTCOME = { [EARL_OUTCOME.passed]: VERDICT.proved, [EARL_OUTCOME.failed]: VERDICT.refuted, [EARL_OUTCOME.cantTell]: VERDICT.unknown } as const;
/** The verdict a test case's EARL assertion states, a waypoint's or a feature's: `cantTell` is the unknown a proof left open or a person
 *  asserted, and an outcome that states no verdict, `inapplicable` or `untested`, keeps the test case unknown. U-DECISION: a contradiction
 *  reads as unknown, since its outcome is cantTell. */
export const TEST_VERDICT_OF_OUTCOME: Record<TEarlOutcome, TVerdict> = {
	[EARL_OUTCOME.passed]: VERDICT.proved,
	[EARL_OUTCOME.failed]: VERDICT.refuted,
	[EARL_OUTCOME.cantTell]: VERDICT.unknown,
	[EARL_OUTCOME.inapplicable]: VERDICT.unknown,
	[EARL_OUTCOME.untested]: VERDICT.unknown,
};

/** How a test was carried out (earl:TestMode). */
export const EARL_MODE = { automatic: "automatic", manual: "manual", semiAuto: "semiAuto", undisclosed: "undisclosed", unknownMode: "unknownMode" } as const;

/** An assertion's edges, each EARL's property of the same name, the step whose verdict it states, and each record the test read (`prov:used`),
 *  through which an edit of such a record flags the assertion stale. The test case is shared by every level and states no record read.
 *  `assertedBy` names whoever made the assertion: the instance's declared assertor where the instance acts as itself, and else the
 *  principal of the call, which alone removes it. `assumedIn` names the assertion set whose member an assertion read under `assuming`
 *  is; the store refuses a write that states it, since a member is never an Assertion record. */
export const EARL_ASSERTION_EDGE = {
	assertedBy: "assertedBy",
	subject: "subject",
	test: "test",
	result: "result",
	wasStatedBy: LinkRelations.WAS_STATED_BY.rel,
	used: LinkRelations.USED.rel,
	assumedIn: "assumedIn",
} as const;

const AssertorSchema = PersistedVertexSchema.extend({ id: z.string(), name: z.string(), generatedAtTime: z.string() });
/** The kinds of test subject that are files of a run: a config, whose features and waypoints its run's assertions are of, and the suite that
 *  runs configs. A subject of another assertion, such as a web page, states no kind. */
export const TEST_SUBJECT_KIND = { config: "config", suite: "suite" } as const;
export type TTestSubjectKind = (typeof TEST_SUBJECT_KIND)[keyof typeof TEST_SUBJECT_KIND];
const TestSubjectSchema = PersistedVertexSchema.extend({
	/** What names the subject: a config or a suite by its source path, and another subject by its address. */
	id: z.string(),
	kind: z.enum(TEST_SUBJECT_KIND).optional(),
	/** The address of a subject that isn't a file of a repository, such as a web page. */
	url: z.string().optional(),
	/** The source of the file the subject is, where a package that states its repository holds it: a config's file or a suite's. A record conforms to each
	 *  test asserted of the subject by conforming to that file. */
	sourcePath: z.string().min(1).optional(),
	generatedAtTime: z.string(),
});
/** A test subject's edge: the subject it is part of, as a config is part of the suite that runs it. */
export const TEST_SUBJECT_EDGE = { isPartOf: "isPartOf" } as const;
export const TestCaseSchema = PersistedVertexSchema.extend({
	// C-DECISION: an update rewrites a record under the id it had and then names it anew, so the schema of the type takes an id of the earlier form. `featureTestId` alone makes the id of a feature's test case.
	id: z.string().min(1),
	name: z.string(),
	/** What kind of test the test case is, which a reader groups test cases by. */
	kind: z.enum(TEST_CASE_KIND),
	description: z.string().optional(),
	/** Where the test case's guidance is read. */
	url: z.string().optional(),
	/** The source of the file that declares the test, where a package that states its repository holds it: a feature's file, or the file of the line that
	 *  declares a waypoint or watches a statement. A record conforms to the test by conforming to that file. */
	sourcePath: z.string().min(1).optional(),
	/** The criteria the test case checks, as its assertor names them. */
	tags: z.array(z.string()).optional(),
	generatedAtTime: z.string(),
});
/** The edges a TestResult carries: where in the subject the result applies. */
export const EARL_RESULT_EDGE = { pointer: "pointers" } as const;

export const PointerSchema = PersistedVertexSchema.extend({ id: z.string(), expression: z.string(), generatedAtTime: z.string() });

export const TestResultSchema = PersistedVertexSchema.extend({
	id: z.string(),
	outcome: EarlOutcomeSchema,
	/** What the assertor states about the result. */
	info: z.string().optional(),
	/** How severe the assertor rates the result, in its own terms. */
	impact: z.string().optional(),
	generatedAtTime: z.string(),
});
const AssertionSchema = PersistedVertexSchema.extend({
	id: z.string(),
	mode: z.enum(EARL_MODE),
	generatedAtTime: z.string(),
	/** The signed request that made an attestation, as JSON text, which a quorum's count verifies again. Only an attestation states it. */
	signedRequest: z.string().optional(),
});

/** How an assertion set composes with the stored assertions a proof under `assuming` reads: in addition to them, or in place of each
 *  stored assertion of a subject and a test case one of its members names. */
export const ASSUMING_MODE = { inPlaceOf: "inPlaceOf", inAdditionTo: "inAdditionTo" } as const;
/** One assertion an assertion set states: the ids of the test subject and the test case it names, its outcome and what it states. */
export const AssumedAssertionSchema = z.object({ subject: z.string().min(1), test: z.string().min(1), outcome: EarlOutcomeSchema, info: z.string().min(1) }).strict();
export type TAssumedAssertion = z.infer<typeof AssumedAssertionSchema>;
/** The fields of an assertion set: how it composes, the EARL mode of its members, which the store states from the call that writes it as
 *  it states an assertion's, and its members. */
export const ASSERTION_SET_FIELD = { mode: "mode", testMode: "testMode", members: "members" } as const;
/** The edge of an assertion set that names its maker, the assertor of each of its members. */
export const ASSERTION_SET_EDGE = { attributedTo: LinkRelations.ATTRIBUTED_TO.rel } as const;
// X-DECISION: a set states its members' EARL mode as `testMode`, which the store states from the call that writes the set, since `mode`
// is the set's composition and a member reads with its maker's mode.
/** A set of EARL assertions a hypothesis states, whose members are a bounded list field of the set. */
// X-DECISION: a set holds its members as a bounded list field rather than as records of their own.
export const AssertionSetSchema = PersistedVertexSchema.extend({
	id: z.string(),
	name: z.string().min(1),
	[ASSERTION_SET_FIELD.mode]: z.enum(ASSUMING_MODE),
	[ASSERTION_SET_FIELD.testMode]: z.enum(EARL_MODE),
	[ASSERTION_SET_FIELD.members]: z.array(AssumedAssertionSchema).min(1).max(MAX_PAGE_ROWS),
	generatedAtTime: z.string(),
});
export type TAssertionSet = z.infer<typeof AssertionSetSchema>;
/** An assertion set as a call under `assuming` holds it, read once where the combinator opens: its address, how it composes, its members'
 *  mode, its members, its maker, its level and its time. */
export const AssumedSetSchema = z
	.object({
		set: z.object({ label: z.literal(EARL_LABEL.assertionSet), id: z.string().min(1) }).strict(),
		mode: z.enum(ASSUMING_MODE),
		testMode: z.enum(EARL_MODE),
		members: AssertionSetSchema.shape.members,
		maker: z.object({ label: z.string().min(1), id: z.string().min(1) }).strict(),
		accessLevel: AccessLevelSchema,
		generatedAtTime: z.string(),
	})
	.strict();
export type TAssumedSet = z.infer<typeof AssumedSetSchema>;

type TAssertor = z.infer<typeof AssertorSchema>;
type TTestSubject = z.infer<typeof TestSubjectSchema>;
/** What a writer states of a test subject: what names it, and its kind, its address or its source where it has one. */
export type TStatedSubject = Pick<TTestSubject, "id" | "kind" | "url" | "sourcePath">;
export type TTestCase = z.infer<typeof TestCaseSchema>;
/** The field of a test case that states the source of the file that declares it. */
export const TEST_CASE_SOURCE = TestCaseSchema.keyof().enum.sourcePath;
/** The field of a test subject that states the source of the file it is. */
export const TEST_SUBJECT_SOURCE = TestSubjectSchema.keyof().enum.sourcePath;
type TTestResult = z.infer<typeof TestResultSchema>;

/** The levels an EARL assertion is written at: the level its writer states, which can be any level. */
export const EARL_ASSERTION_LEVELS: TTypeLevels = { type: EARL_LABEL.assertion, levels: ACCESS_BROADEST_FIRST };

export const earlDomainDefinitions: TDomainDefinition[] = [
	declareDomain({
		noun: { singular: "assertor", plural: "assertors" },
		selectors: ["earl-assertor"],
		schema: AssertorSchema,
		description: "A tool or person that tests something and reports the results, such as an accessibility checker at a version.",
		topology: {
			persistedAs: EARL_LABEL.assertor,
			identity: namedByItself("id"),
			observesActuality: true,
			type: EARL_ASSERTOR,
			subClassOf: PROV_AGENT,
			id: "id",
			// An assertor and a test case are held at any level, as a subject is, so a step that reads and writes privately states its
			// assertions privately, and one that writes publicly states an unrestricted tool's.
			accessLevel: ACCESS_BROADEST_FIRST,
			properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel },
			displayLabel: "name",
		},
	}),
	declareDomain({
		noun: { singular: "test subject", plural: "test subjects" },
		selectors: ["earl-test-subject"],
		schema: TestSubjectSchema,
		description: "What was tested, such as a web page by its address.",
		topology: {
			persistedAs: EARL_LABEL.testSubject,
			identity: namedByItself("id"),
			observesActuality: true,
			accessLevel: ACCESS_BROADEST_FIRST,
			type: EARL_TEST_SUBJECT,
			id: "id",
			properties: {
				id: LinkRelations.IDENTIFIER.rel,
				kind: { rel: LinkRelations.TAG.rel, iri: hbnTerm("testKind") },
				url: LinkRelations.URL.rel,
				sourcePath: LinkRelations.SOURCE_PATH.rel,
			},
			edges: { [TEST_SUBJECT_EDGE.isPartOf]: { rel: LinkRelations.PART_OF.rel, iri: SCHEMA_IS_PART_OF, range: EARL_LABEL.testSubject, reference: true } },
			displayLabel: "id",
			// A read of the tests asserted of a file's subject compares the path each subject states.
			sortColumns: { [TEST_SUBJECT_SOURCE]: TEXT_COLUMN },
		},
	}),
	declareDomain({
		noun: { singular: "test case", plural: "test cases" },
		selectors: [TEST_CASE_DOMAIN],
		schema: TestCaseSchema,
		description: "A test a subject is checked against, such as an accessibility rule, with the criteria it checks and where its guidance can be found.",
		topology: {
			persistedAs: EARL_LABEL.testCase,
			identity: namedByItself("id"),
			observesActuality: true,
			type: EARL_TEST_CASE,
			subClassOf: EARL_TEST_CRITERION,
			id: "id",
			accessLevel: ACCESS_BROADEST_FIRST,
			properties: {
				id: LinkRelations.IDENTIFIER.rel,
				name: LinkRelations.NAME.rel,
				kind: { rel: LinkRelations.TAG.rel, iri: hbnTerm("testKind") },
				description: { rel: LinkRelations.CONTENT.rel, iri: DCTERMS_DESCRIPTION },
				url: LinkRelations.URL.rel,
				sourcePath: LinkRelations.SOURCE_PATH.rel,
				tags: LinkRelations.TAG.rel,
			},
			displayLabel: "name",
			// A read of the tests a document declares compares the path each states.
			sortColumns: { [TEST_CASE_SOURCE]: TEXT_COLUMN },
		},
	}),
	declareDomain({
		noun: { singular: "pointer", plural: "pointers" },
		selectors: ["earl-pointer"],
		schema: PointerSchema,
		description: "Where in a subject a test result applies, as a W3C Pointer.",
		topology: {
			persistedAs: EARL_LABEL.pointer,
			identity: MADE_HERE,
			plumbing: true,
			observesActuality: true,
			accessLevel: ACCESS_BROADEST_FIRST,
			type: PTR_POINTER,
			id: "id",
			properties: { id: LinkRelations.IDENTIFIER.rel, expression: { rel: LinkRelations.CONTENT.rel, iri: PTR_EXPRESSION } },
			displayLabel: "expression",
		},
	}),
	declareDomain({
		noun: { singular: "test result", plural: "test results" },
		selectors: ["earl-test-result"],
		schema: TestResultSchema,
		description: "The result of a test: its outcome, where in the subject it applies, and what the assertor reports about it.",
		topology: {
			persistedAs: EARL_LABEL.testResult,
			identity: MADE_HERE,
			plumbing: true,
			observesActuality: true,
			accessLevel: ACCESS_BROADEST_FIRST,
			type: EARL_TEST_RESULT,
			id: "id",
			properties: {
				id: LinkRelations.IDENTIFIER.rel,
				// Grouped-as, so "the failed results" and "the serious results" are filters the type offers.
				outcome: { rel: LinkRelations.CONTEXT.rel, iri: EARL_OUTCOME_PROPERTY, vocab: NAMESPACE.earl },
				info: { rel: LinkRelations.CONTENT.rel, iri: EARL_INFO },
				impact: LinkRelations.CONTEXT.rel,
			},
			edges: { [EARL_RESULT_EDGE.pointer]: { rel: LinkRelations.CONTEXT.rel, iri: EARL_POINTER, range: EARL_LABEL.pointer, owns: true } },
			displayLabel: "outcome",
			sortColumns: { outcome: TEXT_COLUMN, impact: TEXT_COLUMN },
		},
	}),
	declareDomain({
		noun: { singular: "assertion", plural: "assertions" },
		selectors: ["earl-assertion"],
		schema: AssertionSchema,
		description: "A statement that an assertor tested a subject against a test case, with the result, made by a step.",
		topology: {
			persistedAs: EARL_LABEL.assertion,
			identity: MADE_HERE,
			observesActuality: true,
			accessLevel: EARL_ASSERTION_LEVELS.levels,
			type: EARL_ASSERTION,
			id: "id",
			properties: {
				id: LinkRelations.IDENTIFIER.rel,
				mode: { rel: LinkRelations.CONTEXT.rel, iri: EARL_MODE_PROPERTY, vocab: NAMESPACE.earl },
				signedRequest: { rel: LinkRelations.TAG.rel, iri: SEC_PROOF },
			},
			edges: {
				[EARL_ASSERTION_EDGE.assertedBy]: {
					rel: LinkRelations.ATTRIBUTED_TO.rel,
					iri: EARL_ASSERTED_BY,
					range: [EARL_LABEL.assertor, PRINCIPAL_LABEL],
					roleNoun: "Assertor",
					reference: true,
					maker: MAKER.writer,
					removedByMaker: true,
				},
				[EARL_ASSERTION_EDGE.subject]: { rel: LinkRelations.TARGET.rel, iri: EARL_SUBJECT, range: EARL_LABEL.testSubject },
				[EARL_ASSERTION_EDGE.test]: { rel: LinkRelations.CONTEXT.rel, iri: EARL_TEST, range: EARL_LABEL.testCase },
				[EARL_ASSERTION_EDGE.result]: { rel: LinkRelations.CONTEXT.rel, iri: EARL_RESULT, range: EARL_LABEL.testResult, owns: true },
				[EARL_ASSERTION_EDGE.wasStatedBy]: { rel: LinkRelations.WAS_STATED_BY.rel, range: SEQ_PATH_LABEL, reference: true },
				[EARL_ASSERTION_EDGE.used]: { rel: LinkRelations.USED.rel, range: RESOURCE_LABEL, reference: true },
				[EARL_ASSERTION_EDGE.assumedIn]: { rel: LinkRelations.PART_OF.rel, iri: SCHEMA_IS_PART_OF, range: EARL_LABEL.assertionSet, reference: true, composed: true },
			},
			// Titled by the test case whose result it states.
			displayLabel: EARL_ASSERTION_EDGE.test,
		},
	}),
	declareDomain({
		noun: { singular: "assertion set", plural: "assertion sets" },
		selectors: ["earl-assertion-set"],
		schema: AssertionSetSchema,
		descriptionMedia: MEDIA_TYPE.markdown,
		description:
			"A hypothesis: a named set of EARL assertions that a proof under `assuming` reads in addition to the stored assertions, or in place of those of the same subject and test case. Its members aren't Assertion records, so a read outside the set doesn't return them.",
		topology: {
			persistedAs: EARL_LABEL.assertionSet,
			type: PROV_BUNDLE,
			id: "id",
			// X-DECISION: a set is keyed by its maker and its name, so its id is derived and a create needn't state one.
			// One maker's set of one name is one record, so a person who states the set again revises it.
			identity: [{ key: [ASSERTION_SET_EDGE.attributedTo, "name"] }],
			accessLevel: ACCESS_BROADEST_FIRST,
			properties: {
				id: LinkRelations.IDENTIFIER.rel,
				name: LinkRelations.NAME.rel,
				[ASSERTION_SET_FIELD.mode]: LinkRelations.CONTEXT.rel,
				[ASSERTION_SET_FIELD.testMode]: { rel: LinkRelations.CONTEXT.rel, iri: EARL_MODE_PROPERTY, vocab: NAMESPACE.earl },
				[ASSERTION_SET_FIELD.members]: LinkRelations.CONTENT.rel,
			},
			edges: {
				[ASSERTION_SET_EDGE.attributedTo]: {
					rel: LinkRelations.ATTRIBUTED_TO.rel,
					range: [EARL_LABEL.assertor, PRINCIPAL_LABEL],
					roleNoun: "Assertor",
					reference: true,
					functional: true,
					maker: MAKER.writer,
					removedByMaker: true,
				},
			},
			displayLabel: "name",
		},
	}),
];

/** The results one assertor states of one subject, each against a test case. `assertor` is the instance's declared assertor, which
 *  the assertions name where the instance acts as itself; a delegated call's assertions name its principal, and the call states
 *  their mode (`assertionAttribution`). `accessLevel` is the level of the assertions and the results and pointers they own. */
export type TEarlAssertions = {
	accessLevel: AccessLevel;
	assertor: TUnleveledRecord<Omit<TAssertor, "generatedAtTime">>;
	subject: TUnleveledRecord<Omit<TTestSubject, "generatedAtTime">>;
	/** The record of the step that made the assertions, which names each of them. */
	step: string;
	results: { test: TAssertedTest; result: Omit<TTestResult, "id" | "generatedAtTime" | "accessLevel"> & { pointers?: string[] }; used?: readonly TReference[] }[];
};

/** A test case an assertion names. */
type TAssertedTest = TUnleveledRecord<Omit<TTestCase, "generatedAtTime">>;

/** What an assertion of a proof's verdict states: the step that proved it, its verdict, what its result states, the references of the
 *  records its proof read, which the assertion holds at its own level (an empty list where its assertor holds no reads), the assertion's
 *  level, and the level of its test case, which states its name alone and which every assertion of the test shares, as
 *  `sharedTestCaseLevel` states it. */
export type TVerdictAsserted = { step: string; verdict: TVerdict; info: string; used: readonly TReference[]; accessLevel: AccessLevel; testCaseLevel: AccessLevel };

/** A test case as the writer of its assertion names it: its id, its name, its kind, and the path of the file that declares it where the
 *  writer holds it. */
export type TNamedTest = Pick<TTestCase, "id" | "name" | "kind" | "sourcePath">;

/** Returns the assertion `assertor` states of `subject`: the verdict of a proof against the test case `test`, with what the
 *  result states and the records the proof read. A standing query's evaluation states its verdict through it, a waypoint's or a watched
 *  statement's. */
export const verdictAssertions = (
	assertor: TEarlAssertions["assertor"],
	subject: TEarlAssertions["subject"],
	test: TNamedTest,
	{ step, verdict, info, used, accessLevel, testCaseLevel }: TVerdictAsserted,
): TEarlAssertions => ({
	accessLevel,
	assertor,
	subject,
	step,
	results: [{ test: { ...test, accessLevel: testCaseLevel }, result: { outcome: OUTCOME_OF_VERDICT[verdict], info }, used }],
});

/** What the test case of the waypoint `outcome` states of itself. */
export const waypointTest = (outcome: string): TNamedTest => ({ id: waypointTestCase(outcome).id, name: outcome, kind: TEST_CASE_KIND.waypoint });

/** Returns the assertion `assertor` states of `subject`: the verdict of a waypoint's proof, against the waypoint's test case. A
 *  supervisor's assertion of a run states a waypoint's verdict through it. */
export const waypointAssertions = (
	assertor: TEarlAssertions["assertor"],
	subject: TEarlAssertions["subject"],
	{ outcome, ...asserted }: TVerdictAsserted & { outcome: string },
): TEarlAssertions => verdictAssertions(assertor, subject, waypointTest(outcome), asserted);

/** Whether a principal attested a record: a principal that attested it doesn't attest it again. */
export const ATTESTATION_STATE = { attested: "attested", unattested: "unattested" } as const;

/** The outcomes of an attestation: `passed` for a request or a grant, and `failed` for a denial or the requester's withdrawal. */
export const ATTESTED_OUTCOME = { passed: EARL_OUTCOME.passed, failed: EARL_OUTCOME.failed } as const;

/** What an attestation of a record states: the step that made it, its outcome, what its result states, the records its assertor approved
 *  (`prov:used`), the record's level, at which the attestation is held, and the level of the record's quorum test case, which every
 *  attestation of the record shares, as `sharedTestCaseLevel` states it. */
export type TAttested = {
	step: string;
	outcome: (typeof ATTESTED_OUTCOME)[keyof typeof ATTESTED_OUTCOME];
	info: string;
	used: readonly TReference[];
	accessLevel: AccessLevel;
	testCaseLevel: AccessLevel;
};

/** Returns the attestation `assertor` states of `record` against the record's quorum test case (`quorumTestCase`), with its subject, its
 *  result and the attestation itself held at the record's level. `writeAttestation` writes it with the id `attestationId` states. */
export const attestationAssertions = (
	assertor: TEarlAssertions["assertor"],
	record: TRecordName,
	{ step, outcome, info, used, accessLevel, testCaseLevel }: TAttested,
): TEarlAssertions => {
	const subject = curieOf(record);
	const test = { id: quorumTestCase(record).id, name: `the quorum of ${subject}`, kind: TEST_CASE_KIND.quorum, accessLevel: testCaseLevel };
	return { accessLevel, assertor, subject: { id: subject, accessLevel }, step, results: [{ test, result: { outcome, info }, used }] };
};
