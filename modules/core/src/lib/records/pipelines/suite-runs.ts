/**
 * * The read of the runs a suite's store holds: the assertions the actuality made, their subjects, results and test cases, in four bounded
 * reads of the store `ports` name. The store is the actuality's own or a suite's, since a supervisor's actuality writes the same records
 * that a suite's file holds.
 */
import { EARL_ASSERTION_EDGE, EARL_LABEL, TEST_SUBJECT_KIND, TestCaseSchema } from "../../domains/earl.js";
import { holdsOneOf } from "../../steps/domains/quad-types.js";
import { readIdOf } from "../derivations/record-iri.js";
import { ACTUALITY_PRINCIPAL } from "../../steps/domains/contract.js";
import type { TIndividualAddress } from "../../domains/references.js";
import { suiteRunsOf } from "../derivations/suite-runs.js";
import type { TSuiteRuns } from "../domains/suite.js";
import type { TTaskReadRefusal } from "../domains/task-state.js";
import { referencedIds } from "../domains/unit.js";
import { readBounded, readNamed, type TRead } from "./declared-edge-reads.js";
import type { TTaskStatesPorts } from "./task-states.js";

/** What a run states of a test case beside its id. */
const StatedTestSchema = TestCaseSchema.pick({ name: true, sourcePath: true });

/** Reads the runs of the configs `ports`' store holds as test subjects of that kind, from the assertions the actuality made of
 *  them, with the assertions' subjects and test cases, or the refusal of a read that holds more records than the bound of a read. A
 *  caller reads the records its level allows. */
export async function readSuiteRuns(ports: TTaskStatesPorts): Promise<TSuiteRuns | TTaskReadRefusal> {
	const assertions = await readBounded(ports, { label: EARL_LABEL.assertion, filters: [holdsOneOf(EARL_ASSERTION_EDGE.assertedBy, [ACTUALITY_PRINCIPAL])] });
	if ("refused" in assertions) return assertions;
	const vertices = assertions.map(({ vertex }) => vertex);
	const subjects = await readNamed(ports, namedOf(vertices, EARL_ASSERTION_EDGE.subject, EARL_LABEL.testSubject));
	if ("refused" in subjects) return subjects;
	const tests = await readNamed(ports, namedOf(vertices, EARL_ASSERTION_EDGE.test, EARL_LABEL.testCase));
	if ("refused" in tests) return tests;
	const results = await readNamed(
		ports,
		vertices.flatMap((vertex) => referencedIds(vertex[EARL_ASSERTION_EDGE.result]).map((id) => ({ persistedAs: EARL_LABEL.testResult, id }))),
	);
	if ("refused" in results) return results;
	const configs = subjects.filter(({ vertex }) => vertex.kind === TEST_SUBJECT_KIND.config).map(({ vertex }) => readIdOf(vertex));
	return suiteRunsOf(configs, vertices, named(results), new Map(tests.map(({ vertex }) => [readIdOf(vertex), StatedTestSchema.parse(vertex)])));
}

/** The vertex of each of `read` by its id. */
const named = (read: readonly TRead[]): Map<string, Record<string, unknown>> => new Map(read.map(({ vertex }) => [readIdOf(vertex), vertex]));

/** The records of type `label` that the `edge` of each of `vertices` names. */
const namedOf = (vertices: readonly Record<string, unknown>[], edge: string, label: string): TIndividualAddress[] =>
	[...new Set(vertices.flatMap((vertex) => referencedIds(vertex[edge])))].map((id) => ({ persistedAs: label, id }));
