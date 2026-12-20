/**
 * The read of the states of the records a view shows (`records/domains/task-state.ts`), and of the records that conform to tests. It
 * reads, at the caller's level, the records and their declared edges, the prerequisites outside the set, the records that replace them,
 * the open activities that name them as their plan, the latest EARL assertion of each test they conform to, and the invalidation of each. Each is one bounded read over the whole set,
 * so a view's read takes the same count of store reads for one record and for many. The types, the relations and the fields are read
 * from the declarations through `isSubPropertyOf`, so the read doesn't name one.
 */
import * as z from "zod";
import { LinkRelations, isSubPropertyOf } from "../../domains/link-relations.js";
import { getPersistedDomains } from "../../domains/domains.js";
import { relOfProperty } from "../../domains/domain-topology.js";
import { fileURLToPath } from "node:url";
import { EARL_ASSERTION_EDGE, EARL_LABEL, TEST_CASE_SOURCE, TEST_SUBJECT_SOURCE, TestCaseSchema, TestResultSchema, VERDICT_OF_OUTCOME } from "../../domains/earl.js";
import { EARL_TEST_REQUIREMENT } from "../../domains/vocabularies.js";
import type { TRepositoryLocation } from "../../domains/source-link.js";
import { CONFIG_URL_SCHEME } from "../derivations/suite-runs.js";
import type { TIndividualAddress } from "../../domains/references.js";
import { holdsOneOf } from "../../steps/domains/quad-types.js";
import { itemAt, valueAt } from "../../domains/item-at.js";
import { VERDICT, type TVerdict } from "../../domains/protocol.js";
import { curieOf, referencedNames, type TRecordName } from "../domains/unit.js";
import {
	TaskReadSchema,
	type TIncompleteTask,
	type TTaskEdge,
	type TTaskReadRefusal,
	type TTaskRecord,
	type TTaskStates,
	type TTaskStatesRead,
	type TTestVerdict,
	type TCriteriaRead,
	type TRequirement,
	type TTestPart,
} from "../domains/task-state.js";
import {
	DECLARED_READ_BOUND,
	addressKey,
	addressOf,
	declaredEdges,
	edgesThrough,
	edgesUnder,
	exceeded,
	reaching,
	readBounded,
	readNamed,
	type TRead,
} from "./declared-edge-reads.js";
import { readReferenceNamings } from "./reference-naming.js";
import type { TUnheldCause } from "../../domains/refusal.js";
import { taskStates, verdictOfEach } from "../derivations/task-state.js";
import { declaresType, staleOfRecords, type TStaleRecordsPorts } from "./stale-reads.js";
import { ACTION_STATUS } from "../../domains/action-status.js";

/** What the read runs with: the store's read function, a read as the instance, and the domains whose declarations it reads. */
export type TTaskStatesPorts = TStaleRecordsPorts & {
	/** The files a record names by path, where the instance holds its declared sources: a record that isn't a test case names a file by
	 *  its path from the working directory, and a test states the path of its file from the top of its repository. */
	readonly files?: TDeclaredFiles;
};

/** Where a file is held: `location` states the top of the repository that holds the file at a path from the working directory, with its
 *  path from that top, or undefined outside a checkout. */
export type TDeclaredFiles = { location(file: string): TRepositoryLocation | undefined };

/** The field of each type of `domains` whose rel is `ancestor` or below it, by type. */
const fieldsUnder = (domains: TTaskStatesPorts["domains"], ancestor: string): Map<string, string> =>
	new Map(
		getPersistedDomains(domains).flatMap(({ topology }) => {
			const field = Object.entries(topology.properties).find(([, def]) => isSubPropertyOf(relOfProperty(def), ancestor));
			return field === undefined ? [] : [[topology.persistedAs, field[0]] as const];
		}),
	);

/** The field of each type of `domains` that states a record's schema.org actionStatus, by type. A record of a type without one has no
 *  task states. */
const statusFields = (domains: TTaskStatesPorts["domains"]): Map<string, string> => fieldsUnder(domains, LinkRelations.ACTION_STATUS.rel);

/** The types of `domains` whose records state a schema.org actionStatus, so a record of one holds task states. */
export const taskTypes = (domains: TTaskStatesPorts["domains"]): ReadonlySet<string> => new Set(statusFields(domains).keys());

/** The verdict each EARL outcome states, by the outcome; an outcome such as `untested` states none. */
const VERDICT_OF_EACH_OUTCOME: ReadonlyMap<string, TTestVerdict["verdict"]> = new Map(Object.entries(VERDICT_OF_OUTCOME));

/** Whether the store of `ports` holds tests' assertions: whether its domains declare EARL assertions. */
const holdsAssertions = (ports: TTaskStatesPorts): boolean => declaresType(ports.domains, EARL_LABEL.assertion);

/** A test's latest verdict as one store states it: when its assertion was made, the verdict, whether an invalidation flags the assertion,
 *  and the id of the subject it was asserted of. */
type TLatestVerdict = { readonly at: string; readonly verdict: TVerdict; readonly stale: boolean; readonly subject: string };

/** Reads from `source` the latest verdict of each test of `ids`, by the test's id, from the latest EARL assertion whose test names it and
 *  its result, with whether an invalidation flags that assertion at the reader's level: one read of the assertions, one of their results
 *  and one of their invalidations. An outcome EARL states without a verdict, such as `untested`, doesn't state one. */
async function latestVerdictsIn(source: TStaleRecordsPorts, ids: readonly string[]): Promise<Map<string, TLatestVerdict> | TTaskReadRefusal> {
	const assertions = await readBounded(source, { label: EARL_LABEL.assertion, filters: [holdsOneOf(EARL_ASSERTION_EDGE.test, ids)] });
	if ("refused" in assertions) return assertions;
	const latest = new Map<string, { at: string; assertion: string; result: TRecordName; subject: string }>();
	for (const { address, vertex } of assertions) {
		const [test] = referencedNames(vertex[EARL_ASSERTION_EDGE.test]);
		const [result] = referencedNames(vertex[EARL_ASSERTION_EDGE.result]);
		const [subject] = referencedNames(vertex[EARL_ASSERTION_EDGE.subject]);
		const at = String(vertex.generatedAtTime);
		const held = test === undefined ? undefined : latest.get(test.id);
		if (test !== undefined && result !== undefined && subject !== undefined && (held === undefined || held.at < at))
			latest.set(test.id, { at, assertion: address.id, result, subject: subject.id });
	}
	if (latest.size === 0) return new Map();
	const results = await readNamed(
		source,
		[...latest.values()].map(({ result }) => addressOf(result)),
	);
	if ("refused" in results) return results;
	const flagged = await staleOfRecords(
		source,
		[...latest.values()].map(({ assertion }) => ({ label: EARL_LABEL.assertion, id: assertion })),
	);
	const outcomes = new Map(results.map(({ address, vertex }) => [address.id, TestResultSchema.pick({ outcome: true }).parse(vertex).outcome]));
	return new Map(
		[...latest].flatMap(([id, { at, assertion, result, subject }]) => {
			const outcome = outcomes.get(result.id);
			const verdict = outcome === undefined ? undefined : VERDICT_OF_EACH_OUTCOME.get(outcome);
			return verdict === undefined ? [] : [[id, { at, verdict, stale: flagged.has(curieOf({ label: EARL_LABEL.assertion, id: assertion })), subject }] as const];
		}),
	);
}

/** Reads the ids of the tests each path of `paths` declares, a file's path from the top of its repository, by the path: the test cases
 *  whose `sourcePath` is the path, and each test asserted of a subject whose `sourcePath` is the path or of a subject that is part of one,
 *  as a config's features are asserted of the config and a suite's configs are part of the suite. */
async function testsDeclaredAt(ports: TTaskStatesPorts, paths: readonly string[]): Promise<Map<string, string[]> | TTaskReadRefusal> {
	const declared = new Map<string, string[]>();
	if (paths.length === 0) return declared;
	const add = (path: string, test: string): void => {
		const held = declared.get(path) ?? [];
		if (!held.includes(test)) declared.set(path, [...held, test]);
	};
	const tests = await readBounded(ports, { label: EARL_LABEL.testCase, filters: [holdsOneOf(TEST_CASE_SOURCE, paths)] });
	if ("refused" in tests) return tests;
	for (const { address, vertex } of tests) add(String(vertex[TEST_CASE_SOURCE]), address.id);
	const subjects = await readBounded(ports, { label: EARL_LABEL.testSubject, filters: [holdsOneOf(TEST_SUBJECT_SOURCE, paths)] });
	if ("refused" in subjects) return subjects;
	if (subjects.length === 0) return declared;
	// A subject is read for its own path and for the path of each subject it is part of.
	const pathsOf = new Map(subjects.map(({ address, vertex }) => [address.id, [String(vertex[TEST_SUBJECT_SOURCE])]]));
	const parts = await reaching(
		ports,
		edgesUnder(declaredEdges(ports.domains), LinkRelations.PART_OF.rel).filter(({ label }) => label === EARL_LABEL.testSubject),
		subjects.map(({ address }) => address),
	);
	if ("refused" in parts) return parts;
	for (const { subject, object } of parts) pathsOf.set(subject.id, [...new Set([...(pathsOf.get(subject.id) ?? []), ...(pathsOf.get(object.id) ?? [])])]);
	const asserted = await readBounded(ports, { label: EARL_LABEL.assertion, filters: [holdsOneOf(EARL_ASSERTION_EDGE.subject, [...pathsOf.keys()])] });
	if ("refused" in asserted) return asserted;
	for (const { vertex } of asserted) {
		const [test] = referencedNames(vertex[EARL_ASSERTION_EDGE.test]);
		const [subject] = referencedNames(vertex[EARL_ASSERTION_EDGE.subject]);
		if (test !== undefined && subject !== undefined) for (const path of pathsOf.get(subject.id) ?? []) add(path, test.id);
	}
	return declared;
}

/** The latest verdicts of what records conform to: of each target, its verdict, and the tests that are its parts with each one's verdict. */
type TTargetVerdicts = {
	readonly verdicts: readonly TTestVerdict[];
	readonly testsOf: ReadonlyMap<string, readonly string[]>;
	readonly latest: ReadonlyMap<string, TLatestVerdict>;
};

// X-DECISION: a record conforms to a test either by naming its EARL TestCase or by naming the document that declares it, since a
// document's link names a path and no test case's id. A target that isn't a test case is read as a file named by its path from the working
// directory, whatever the target's type, so core names no type of file, and as each test whose `sourcePath` is that file's path from the
// top of its repository, since a test's path is the same from every working directory and a file's name isn't. Two repositories can hold
// a file at one path, so a file's test is one whose subject's file is held in the file's own repository, where the subject is a file.
/** Reads the latest verdict of each of `targets`, what records conform to: of an EARL TestCase, its own, and of any other record, that of
 *  the tests whose `sourcePath` is the path of the file it names taken together, or none where no test states it or the ports hold no files;
 *  with the tests each target names, by the target's key. */
async function targetVerdicts(ports: TTaskStatesPorts, targets: readonly TIndividualAddress[]): Promise<TTargetVerdicts | TTaskReadRefusal> {
	const none: TTargetVerdicts = { verdicts: [], testsOf: new Map(), latest: new Map() };
	if (targets.length === 0 || !holdsAssertions(ports)) return none;
	const isTest = ({ persistedAs }: TIndividualAddress): boolean => persistedAs === EARL_LABEL.testCase;
	const locationOf = new Map(
		targets.filter((target) => !isTest(target)).flatMap(({ id }) => [ports.files?.location(id)].flatMap((location) => (location === undefined ? [] : [[id, location] as const]))),
	);
	const declared = await testsDeclaredAt(ports, [...new Set([...locationOf.values()].map(({ path }) => path))]);
	if ("refused" in declared) return declared;
	const ids = [...new Set([...targets.filter(isTest).map(({ id }) => id), ...[...declared.values()].flat()])];
	if (ids.length === 0) return none;
	const latest = await latestVerdictsIn(ports, ids);
	if ("refused" in latest) return latest;
	/** Whether the test `test` is of the repository at `top`: its latest assertion's subject is a file that repository holds, or isn't a file. */
	const ofRepository = (test: string, top: string): boolean => {
		const subject = latest.get(test)?.subject;
		const held = subject?.startsWith(CONFIG_URL_SCHEME) ? ports.files?.location(fileURLToPath(subject))?.top : undefined;
		return held === undefined || held === top;
	};
	const testsOf = new Map(
		[...new Map(targets.map((target) => [addressKey(target), target])).values()].map((target): [string, string[]] => {
			if (isTest(target)) return [addressKey(target), [target.id]];
			const location = locationOf.get(target.id);
			return [addressKey(target), location === undefined ? [] : (declared.get(location.path) ?? []).filter((test) => ofRepository(test, location.top))];
		}),
	);
	const verdicts = [...new Map(targets.map((target) => [addressKey(target), target])).values()].flatMap((target): TTestVerdict[] => {
		const tests = testsOf.get(addressKey(target)) ?? [];
		if (tests.length === 0) return [];
		const stated = verdictOfEach(tests.map((id) => latest.get(id)));
		return [{ persistedAs: target.persistedAs, id: target.id, verdict: stated.verdict, stale: stated.stale }];
	});
	return { verdicts, testsOf, latest };
}

/** The types of `domains` that are requirements: each whose topology states `subClassOf` EARL's TestRequirement. */
export const requirementTypes = (domains: TTaskStatesPorts["domains"]): string[] =>
	getPersistedDomains(domains)
		.filter(({ topology }) => [topology.subClassOf].flat().includes(EARL_TEST_REQUIREMENT))
		.map(({ topology }) => topology.persistedAs);

/** Reads each record of a requirement type (requirementTypes) with its parts and its verdict, or the refusal of the read. A requirement's
 *  parts are the tests it conforms to, a test case directly or those a file it conforms to declares, and each requirement that is part of
 *  it. One bounded read of each requirement type, then one read of the verdicts of every part. */
export async function readCriteria(ports: TTaskStatesPorts): Promise<TCriteriaRead | TTaskReadRefusal> {
	const types = requirementTypes(ports.domains);
	const reads: TRead[] = [];
	for (const label of types) {
		const read = await readBounded(ports, { label });
		if ("refused" in read) return read;
		reads.push(...read);
	}
	const edges = declaredEdges(ports.domains);
	const conforming = edgesThrough(reads, edgesUnder(edges, LinkRelations.CONFORMS_TO.rel));
	const held = new Set(reads.map(({ address }) => addressKey(address)));
	const partOf = edgesThrough(reads, edgesUnder(edges, LinkRelations.PART_OF.rel)).filter(
		({ subject, object }) => held.has(addressKey(object)) && addressKey(subject) !== addressKey(object),
	);
	const read = await targetVerdicts(
		ports,
		conforming.map(({ object }) => object),
	);
	if ("refused" in read) return read;
	const testParts = Map.groupBy(
		conforming.flatMap(({ subject, object }) => (read.testsOf.get(addressKey(object)) ?? []).map((id) => ({ subject, test: { persistedAs: EARL_LABEL.testCase, id } }))),
		({ subject }) => addressKey(subject),
	);
	const requirementParts = Map.groupBy(partOf, ({ object }) => addressKey(object));
	const partsOf = (key: string): TIndividualAddress[] => [
		...new Map(
			[...(testParts.get(key) ?? []).map(({ test }) => test), ...(requirementParts.get(key) ?? []).map(({ subject }) => subject)].map((part) => [addressKey(part), part]),
		).values(),
	];
	const derived = new Map<string, Pick<TLatestVerdict, "verdict" | "stale">>();
	/** The verdict of the requirement `key`, from its parts; a part that is part of itself, through other requirements, holds none. */
	const verdictOf = (key: string, within: ReadonlySet<string>): Pick<TLatestVerdict, "verdict" | "stale"> | undefined => {
		const known = derived.get(key);
		if (known !== undefined) return known;
		if (within.has(key)) return undefined;
		const stated = verdictOfEach(
			partsOf(key).map((part) => (part.persistedAs === EARL_LABEL.testCase ? read.latest.get(part.id) : verdictOf(addressKey(part), new Set([...within, key])))),
		);
		derived.set(key, stated);
		return stated;
	};
	const nameOf = new Map(getPersistedDomains(ports.domains).map(({ topology }) => [topology.persistedAs, topology.displayLabel]));
	const requirements = reads.map(({ address, vertex }): TRequirement => {
		const key = addressKey(address);
		const field = nameOf.get(address.persistedAs);
		const named = field === undefined ? undefined : vertex[field];
		const { verdict, stale } = verdictOf(key, new Set()) ?? { verdict: VERDICT.unknown, stale: false };
		return { ...address, name: typeof named === "string" ? named : address.id, parts: partsOf(key), verdict, stale };
	});
	const partTests = [
		...new Map(requirements.flatMap(({ parts }) => parts.filter(({ persistedAs }) => persistedAs === EARL_LABEL.testCase)).map((part) => [part.id, part])).values(),
	];
	const cases = await readNamed(ports, partTests);
	if ("refused" in cases) return cases;
	const tests = cases.map(({ address, vertex }): TTestPart => {
		const { name, kind } = TestCaseSchema.pick({ name: true, kind: true }).parse(vertex);
		const latest = read.latest.get(address.id);
		return { ...address, name, kind, verdict: latest?.verdict ?? VERDICT.unknown, stale: latest?.stale ?? false };
	});
	return { requirements, tests };
}

/** Reads the latest verdict of each of `targets`, what records conform to (targetVerdicts). */
async function latestVerdicts(ports: TTaskStatesPorts, targets: readonly TIndividualAddress[]): Promise<TTestVerdict[] | TTaskReadRefusal> {
	const read = await targetVerdicts(ports, targets);
	return "refused" in read ? read : [...read.verdicts];
}

const QueuedStatusSchema = z.enum(ACTION_STATUS);

/** The task record of `read`, a record of a type whose field `field` states its actionStatus, or undefined where the value isn't a
 *  schema.org ActionStatusType: actuality's step records state their recorded status under the same relation, and aren't tasks. */
function taskOf({ address, vertex }: TRead, field: string): Omit<TTaskRecord, "invalidation"> | undefined {
	const status = QueuedStatusSchema.safeParse(vertex[field]);
	return status.success ? { ...address, actionStatus: status.data } : undefined;
}

/**
 * Returns the states of each record of `records`, in their order, or the refusal of the read. A record without `actionStatus`, or one
 * the caller doesn't read, has no task states. The read refuses more than `DECLARED_READ_BOUND` records, any one of its reads past that
 * bound, and prerequisites that form a cycle.
 */
export async function readTaskStates(ports: TTaskStatesPorts, records: readonly TIndividualAddress[]): Promise<TTaskStatesRead> {
	if (records.length > DECLARED_READ_BOUND) return exceeded(itemAt(records, 0).persistedAs, records.length);
	const fields = statusFields(ports.domains);
	const edges = declaredEdges(ports.domains);
	const fieldOf = (read: TRead): string => {
		const field = fields.get(read.address.persistedAs);
		if (field === undefined) throw new Error(`a task read returned a ${read.address.persistedAs} record, and that type has no actionStatus field`);
		return field;
	};
	/** The reads of `reads` that are tasks, each with its task record. */
	const tasksOf = (reads: readonly TRead[]) => reads.flatMap((read) => [taskOf(read, fieldOf(read))].flatMap((task) => (task === undefined ? [] : [{ read, task }])));
	const namedReads = await readNamed(
		ports,
		records.filter(({ persistedAs }) => fields.has(persistedAs)),
	);
	if ("refused" in namedReads) return namedReads;
	const namedTasks = tasksOf(namedReads);
	const named = namedTasks.map(({ read }) => read);
	const held = new Set(named.map(({ address }) => addressKey(address)));
	const outgoing = [LinkRelations.INTERVAL_AFTER.rel, LinkRelations.CONFORMS_TO.rel, LinkRelations.PART_OF.rel].flatMap((rel) => edgesThrough(named, edgesUnder(edges, rel)));
	/** The records `stated` reaches through `rel` or below it that hold an actionStatus and aren't of `named`. */
	const beyond = (stated: readonly TTaskEdge[], rel: string, end: "subject" | "object") =>
		stated.filter((edge) => isSubPropertyOf(edge.rel, rel) && fields.has(edge[end].persistedAs) && !held.has(addressKey(edge[end]))).map((edge) => edge[end]);
	// X-DECISION: the read follows a task's parts and the task it is part of one step, as it follows its prerequisites, so a task waits for
	// its parent's prerequisites and a parent for its parts; a grandparent's prerequisites aren't read.
	const parentReads = await readNamed(ports, beyond(outgoing, LinkRelations.PART_OF.rel, "object"));
	if ("refused" in parentReads) return parentReads;
	const partEdges = await reaching(
		ports,
		edgesUnder(edges, LinkRelations.PART_OF.rel),
		named.map(({ address }) => address),
	);
	if ("refused" in partEdges) return partEdges;
	const partReads = await readNamed(ports, beyond(partEdges, LinkRelations.PART_OF.rel, "subject"));
	if ("refused" in partReads) return partReads;
	const stated = [...outgoing, ...edgesThrough(parentReads, edgesUnder(edges, LinkRelations.INTERVAL_AFTER.rel))];
	const prerequisites = stated.filter(
		({ rel, object }) => isSubPropertyOf(rel, LinkRelations.INTERVAL_AFTER.rel) && fields.has(object.persistedAs) && !held.has(addressKey(object)),
	);
	const beyondReads = await readNamed(
		ports,
		prerequisites.map(({ object }) => object),
	);
	if ("refused" in beyondReads) return beyondReads;
	const replacing = await reaching(
		ports,
		edgesUnder(edges, LinkRelations.REPLACES.rel),
		named.map(({ address }) => address),
	);
	if ("refused" in replacing) return replacing;
	// An activity that names a task as its plan claims it until it states when it ended.
	const ended = fieldsUnder(ports.domains, LinkRelations.ENDED_AT_TIME.rel);
	const isOpenActivity = ({ address, vertex }: TRead): boolean => {
		const field = ended.get(address.persistedAs);
		return field === undefined || vertex[field] === undefined || vertex[field] === null;
	};
	const claims = await reaching(
		ports,
		edgesUnder(edges, LinkRelations.HAD_PLAN.rel),
		named.map(({ address }) => address),
		isOpenActivity,
	);
	if ("refused" in claims) return claims;
	const verdicts = await latestVerdicts(
		ports,
		outgoing.filter(({ rel }) => isSubPropertyOf(rel, LinkRelations.CONFORMS_TO.rel)).map(({ object }) => object),
	);
	if ("refused" in verdicts) return verdicts;
	const stale = await staleOfRecords(
		ports,
		named.map(({ address }) => ({ label: address.persistedAs, id: address.id })),
	);
	const beyondTasks = tasksOf([...beyondReads, ...parentReads, ...partReads])
		.map(({ task }) => task)
		.filter((task, at, all) => all.findIndex((other) => addressKey(other) === addressKey(task)) === at);
	// A prerequisite a read returns as a record that states an actionStatus is held, whether or not it is a task. One it doesn't return,
	// or returns without one, as a store returns a reference, is a reference or absent.
	const returned = new Set([...namedReads, ...beyondReads].filter((read) => read.vertex[fieldOf(read)] !== undefined).map(({ address }) => addressKey(address)));
	const unresolved = prerequisites.filter(({ object }) => !returned.has(addressKey(object))).map(({ subject, object }) => ({ task: subject, prerequisite: object }));
	const tasks = [
		...namedTasks.map(({ read, task }) => {
			const invalidation = stale.get(addressKey(read.address));
			return { ...task, ...(invalidation === undefined ? {} : { invalidation }) };
		}),
		...beyondTasks,
	];
	const derived = taskStates(TaskReadSchema.parse({ tasks, edges: [...stated, ...partEdges, ...replacing, ...claims], verdicts, unresolved }));
	if ("refused" in derived) return derived;
	// Each prerequisite the store doesn't hold as a record states what names it and the document that declares it, in one read of them all.
	const namings = await readReferenceNamings(
		ports,
		derived.tasks.flatMap((task) => task.unresolved.map(({ ref }) => ref)),
	);
	if ("refused" in namings) return namings;
	const namedOf = (cause: TUnheldCause): TUnheldCause => namings.get(addressKey(cause.ref)) ?? cause;
	const derivedOf = new Map(derived.tasks.map((task) => [addressKey(task), task]));
	// A record without a schema.org actionStatus, or one the caller doesn't read, has no task states and no unresolved prerequisite.
	return {
		tasks: records.map(
			(record): TTaskStates => ({
				persistedAs: record.persistedAs,
				id: record.id,
				states: [...(derivedOf.get(addressKey(record))?.states ?? [])],
				prerequisites: [...(derivedOf.get(addressKey(record))?.prerequisites ?? [])],
				waitsFor: [...(derivedOf.get(addressKey(record))?.waitsFor ?? [])],
				unresolved: (derivedOf.get(addressKey(record))?.unresolved ?? []).map(namedOf),
			}),
		),
	};
}

/** Returns each record of `required`, in its order, that isn't a completed task: one the store doesn't hold as a task, a reference or an
 *  absent record, and one whose actionStatus isn't completed, with that status. One read of each type, or the refusal of a read past the
 *  bound. */
export async function incompleteTasks(ports: TTaskStatesPorts, required: readonly TIndividualAddress[]): Promise<TIncompleteTask[] | TTaskReadRefusal> {
	const fields = statusFields(ports.domains);
	const reads = await readNamed(
		ports,
		required.filter(({ persistedAs }) => fields.has(persistedAs)),
	);
	if ("refused" in reads) return reads;
	const tasks = reads.flatMap((read) =>
		[taskOf(read, valueAt(fields, read.address.persistedAs, "a type that states actionStatus"))].flatMap((task) => (task === undefined ? [] : [task])),
	);
	const statusOf = new Map(tasks.map((task) => [addressKey(task), task.actionStatus]));
	return required.flatMap((prerequisite) => {
		const actionStatus = statusOf.get(addressKey(prerequisite));
		return actionStatus === ACTION_STATUS.completed ? [] : [{ prerequisite, ...(actionStatus === undefined ? {} : { actionStatus }) }];
	});
}
