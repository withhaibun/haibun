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
import { EARL_ASSERTION_EDGE, EARL_LABEL, isTestCase, TEST_CASE_SOURCE, TEST_SUBJECT_SOURCE, TestCaseSchema, TestResultSchema, VERDICT_OF_OUTCOME } from "../../domains/earl.js";
import type { TIndividualAddress } from "../../domains/references.js";
import { holdsOneOf } from "../../steps/domains/quad-types.js";
import { plainText } from "../../domains/markdown-parser.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { titledByOf } from "../../domains/title-sources.js";
import { itemAt, valueAt } from "../../domains/item-at.js";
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
	type TLatestAssertion,
	type TRequirementRecord,
	type TTestRecord,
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
import { latestAssertionRecords } from "./latest-assertions.js";
import { readIdOf } from "../derivations/record-iri.js";
import { readReferenceNamings } from "./reference-naming.js";
import type { TUnheldCause } from "../../domains/refusal.js";
import { callReadsEveryRecord } from "../../domains/capability-context.js";
import { holdsTaskStates, taskStates, testStates, toldStates, verdictOfEach } from "../derivations/task-state.js";
import { declaresType, staleOfRecords, type TStaleRecordsPorts } from "./stale-reads.js";
import { ACTION_STATUS } from "../../domains/action-status.js";
import { SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { recordTimeMs, timeAfter } from "../../actuality/domains/record-time.js";
import { calledMethod, SEQ_PATH_FIELD, SeqPathSchema } from "../../actuality/domains/seq-path.js";
import type { TStatingCall } from "../../domains/goal-resolution.js";

/** What the read runs with: the store's read function, a read as the instance, and the domains whose declarations it reads. */
export type TTaskStatesPorts = TStaleRecordsPorts & {
	/** The files a record names by path, where the instance holds its declared sources: a record that isn't a test case names a file by
	 *  its path from the working directory, and a test states the source of its file. */
	readonly files: TDeclaredFiles | undefined;
	/** The time on actuality's clock, in ms since the epoch, which the age of an assertion is read against. */
	readonly now: () => number;
};

/** The source of a file, as a test states it: `path` returns the source path of the file at a path from the working directory, or undefined
 *  where no package that states its repository holds the file. */
export type TDeclaredFiles = { path(file: string): string | undefined };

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

/** The types of `domains` whose records hold task states (`holdsTaskStates`). */
export const taskTypes = (domains: TTaskStatesPorts["domains"]): ReadonlySet<string> =>
	new Set(
		getPersistedDomains(domains)
			.filter(({ topology }) => holdsTaskStates(topology.persistedAs, topology.properties))
			.map(({ topology }) => topology.persistedAs),
	);

/** The verdict each EARL outcome states, by the outcome; an outcome such as `untested` states none. */
const VERDICT_OF_EACH_OUTCOME: ReadonlyMap<string, TTestVerdict["verdict"]> = new Map(Object.entries(VERDICT_OF_OUTCOME));

/** Whether the store of `ports` holds tests' assertions: whether its domains declare EARL assertions. */
const holdsAssertions = (ports: TTaskStatesPorts): boolean => declaresType(ports.domains, EARL_LABEL.assertion);

/** A test's latest assertion as one store states it: when it was made, and its outcome. */
type TLatest = TLatestAssertion & { readonly at: string };

/** Reads from `source` the latest assertion of each test of `ids`, by the test's id: the latest EARL assertion whose test names it and its
 *  result, with the result's outcome, the step it was generated by where the reader reads that step, and whether an invalidation flags the
 *  assertion at the reader's level. One read of the results and one of the invalidations follow the read of the assertions. */
async function latestAssertionsIn(source: TStaleRecordsPorts, ids: readonly string[]): Promise<Map<string, TLatest> | TTaskReadRefusal> {
	const latest = new Map<string, { at: string; assertion: string; result: TRecordName; generatedBy?: string }>();
	for (const [test, vertex] of await latestAssertionRecords(source.store, ids)) {
		const result = itemAt(referencedNames(vertex[EARL_ASSERTION_EDGE.result]), 0);
		// The read leaves out an edge to a step the caller doesn't read, so an assertion may state no step here.
		const [generatedBy] = referencedNames(vertex[EARL_ASSERTION_EDGE.wasStatedBy]);
		latest.set(test, { at: String(vertex.generatedAtTime), assertion: readIdOf(vertex), result, ...(generatedBy === undefined ? {} : { generatedBy: generatedBy.id }) });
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
		[...latest].flatMap(([id, { assertion, result, ...stated }]) => {
			const outcome = outcomes.get(result.id);
			const invalidation = flagged.get(curieOf({ label: EARL_LABEL.assertion, id: assertion })) ?? null;
			return outcome === undefined ? [] : [[id, { ...stated, assertion, result: result.id, outcome, invalidation }] as const];
		}),
	);
}

/** Reads the call each record of `ids`, the records of the steps that stated verdicts, holds, by the record's id. A record that states no step, such as a feature's, and one
 *  the caller doesn't read hold none. */
export async function readStatingCalls(ports: TTaskStatesPorts, ids: readonly string[]): Promise<ReadonlyMap<string, TStatingCall> | TTaskReadRefusal> {
	if (ids.length === 0 || !declaresType(ports.domains, SEQ_PATH_LABEL)) return new Map();
	const activities = await readNamed(
		ports,
		ids.map((id) => ({ persistedAs: SEQ_PATH_LABEL, id })),
	);
	if ("refused" in activities) return activities;
	return new Map(
		activities.flatMap(({ address, vertex }) => {
			const { [SEQ_PATH_FIELD.called]: called, [SEQ_PATH_FIELD.stepText]: line } = SeqPathSchema.pick({ [SEQ_PATH_FIELD.called]: true, [SEQ_PATH_FIELD.stepText]: true }).parse(
				vertex,
			);
			if (called === undefined) return [];
			return [[address.id, { method: calledMethod(called), line }] as const];
		}),
	);
}

/** Reads the ids of the tests each path of `paths` declares, a file's source path, by the path: the test cases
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

/** The tests each target names, by the target's key, and the latest assertion of each, by the test's id. */
type TTargetTests = { readonly testsOf: ReadonlyMap<string, readonly string[]>; readonly latest: ReadonlyMap<string, TLatest> };

// X-DECISION: a record conforms to a test either by naming its EARL TestCase or by naming the document that declares it, since a
// document's link names a path and no test case's id. A target that isn't a test case is read as a file named by its path from the working
// directory, whatever the target's type, so core names no type of file, and as each test whose `sourcePath` is that file's source path, since
// a source path is the same from every working directory and a file's name isn't, and it states the package that holds the file.
/** Reads the tests each of `targets` names, what records conform to: an EARL TestCase names itself, and any other record the tests whose
 *  `sourcePath` is the source path of the file it names, or none where no test states it or the ports hold no files; with the latest assertion of
 *  each test. */
async function targetTests(ports: TTaskStatesPorts, targets: readonly TIndividualAddress[]): Promise<TTargetTests | TTaskReadRefusal> {
	const none: TTargetTests = { testsOf: new Map(), latest: new Map() };
	if (targets.length === 0 || !holdsAssertions(ports)) return none;
	const sourcePathOf = new Map(
		targets.filter((target) => !isTestCase(target)).flatMap(({ id }) => [ports.files?.path(id)].flatMap((path) => (path === undefined ? [] : [[id, path] as const]))),
	);
	const declared = await testsDeclaredAt(ports, [...new Set(sourcePathOf.values())]);
	if ("refused" in declared) return declared;
	const ids = [...new Set([...targets.filter(isTestCase).map(({ id }) => id), ...[...declared.values()].flat()])];
	if (ids.length === 0) return none;
	const latest = await latestAssertionsIn(ports, ids);
	if ("refused" in latest) return latest;
	const testsOf = new Map(
		[...new Map(targets.map((target) => [addressKey(target), target])).values()].map((target): [string, string[]] => {
			if (isTestCase(target)) return [addressKey(target), [target.id]];
			const path = sourcePathOf.get(target.id);
			return [addressKey(target), (path === undefined ? undefined : declared.get(path)) ?? []];
		}),
	);
	return { testsOf, latest };
}

/** The verdict a test's latest assertion states, or undefined where its outcome, such as `untested`, states none. */
const verdictOfLatest = (latest: TLatest | undefined): Pick<TTestVerdict, "verdict" | "stale"> | undefined => {
	const verdict = latest === undefined ? undefined : VERDICT_OF_EACH_OUTCOME.get(latest.outcome);
	return verdict === undefined || latest === undefined ? undefined : { verdict, stale: latest.invalidation !== null };
};

/** Reads each record of `types`, the requirement types, with the edges and tests its verdict is derived from (TCriteriaRead), or the
 *  refusal of the read. One bounded read of each type, then the reads of the tests its targets name and of their latest assertions. */
export async function readCriteria(ports: TTaskStatesPorts, types: readonly string[]): Promise<TCriteriaRead | TTaskReadRefusal> {
	const reads: TRead[] = [];
	for (const label of types) {
		const read = await readBounded(ports, { label });
		if ("refused" in read) return read;
		reads.push(...read);
	}
	const edges = declaredEdges(ports.domains);
	const conformsTo = edgesThrough(reads, edgesUnder(edges, LinkRelations.CONFORMS_TO.rel)).map(({ subject, object }) => ({ subject, object }));
	const held = new Set(reads.map(({ address }) => addressKey(address)));
	const partOf = edgesThrough(reads, edgesUnder(edges, LinkRelations.PART_OF.rel))
		.filter(({ object }) => held.has(addressKey(object)))
		.map(({ subject, object }) => ({ subject, object }));
	const targets = [...new Map(conformsTo.map(({ object }) => [addressKey(object), object])).values()];
	const tested = await targetTests(ports, targets);
	if ("refused" in tested) return tested;
	const definedBy = targets
		.filter((target) => !isTestCase(target))
		.flatMap((target) => (tested.testsOf.get(addressKey(target)) ?? []).map((id) => ({ subject: { persistedAs: EARL_LABEL.testCase, id }, object: target })));
	const testIds = [...new Set([...tested.testsOf.values()].flat())];
	const cases = await readNamed(
		ports,
		testIds.map((id) => ({ persistedAs: EARL_LABEL.testCase, id })),
	);
	if ("refused" in cases) return cases;
	const tests = cases.map(({ address, vertex }): TTestRecord => {
		const { name, kind, sourcePath } = TestCaseSchema.pick({ name: true, kind: true, sourcePath: true }).parse(vertex);
		const latest = tested.latest.get(address.id);
		return {
			...address,
			name,
			kind,
			...(sourcePath === undefined ? {} : { sourcePath }),
			...(latest === undefined
				? {}
				: { latest: { assertion: latest.assertion, result: latest.result, outcome: latest.outcome, generatedBy: latest.generatedBy, invalidation: latest.invalidation } }),
		};
	});
	const titledBy = new Map(getPersistedDomains(ports.domains).map(({ topology }) => [topology.persistedAs, titledByOf(topology)]));
	const validForOf = fieldsUnder(ports.domains, LinkRelations.VALID_FOR.rel);
	const targetsOf = Map.groupBy(conformsTo, ({ subject }) => addressKey(subject));
	/** When the evidence of the requirement `read` stopped being valid, where it has: the earliest end of the validity of its tests' latest assertions. */
	const outdatedOf = ({ address, vertex }: TRead): string | undefined => {
		const field = validForOf.get(address.persistedAs);
		const validFor = field === undefined ? undefined : vertex[field];
		if (typeof validFor !== "string") return undefined;
		const asserted = (targetsOf.get(addressKey(address)) ?? []).flatMap(({ object }) => tested.testsOf.get(addressKey(object)) ?? []).flatMap((id) => tested.latest.get(id) ?? []);
		const ends = asserted.flatMap(({ at }) => timeAfter(recordTimeMs(at), validFor) ?? []);
		const earliest = Math.min(...ends);
		return earliest < ports.now() ? new Date(earliest).toISOString() : undefined;
	};
	const requirements = reads.map((read): TRequirementRecord => {
		const { address, vertex } = read;
		const title = titledBy.get(address.persistedAs);
		const stated = title === undefined ? undefined : vertex[title.key];
		const named = typeof stated !== "string" ? "" : title?.mediaType === MEDIA_TYPE.markdown ? plainText(stated) : stated;
		const outdated = outdatedOf(read);
		return { ...address, name: named || address.id, ...(outdated === undefined ? {} : { outdated }) };
	});
	return { requirements, conformsTo, partOf, definedBy, tests, partial: !callReadsEveryRecord() };
}

/** Returns the latest verdict of each of `targets`, what records conform to, from the tests `read` states of each taken together. */
function latestVerdicts(read: TTargetTests, targets: readonly TIndividualAddress[]): TTestVerdict[] {
	return [...new Map(targets.map((target) => [addressKey(target), target])).values()].flatMap((target): TTestVerdict[] => {
		const tests = read.testsOf.get(addressKey(target)) ?? [];
		if (tests.length === 0) return [];
		const stated = verdictOfEach(tests.map((id) => verdictOfLatest(read.latest.get(id))));
		return [{ persistedAs: target.persistedAs, id: target.id, verdict: stated.verdict, stale: stated.stale }];
	});
}

const QueuedStatusSchema = z.enum(ACTION_STATUS);

/** The task record of `read`, a record of a type whose field `field` states its actionStatus, or undefined where the value isn't a
 *  schema.org ActionStatusType: actuality's step records state their recorded status under the same relation, and aren't tasks. */
function taskOf({ address, vertex }: TRead, field: string): Omit<TTaskRecord, "invalidation"> | undefined {
	const status = QueuedStatusSchema.safeParse(vertex[field]);
	return status.success ? { ...address, actionStatus: status.data } : undefined;
}

/**
 * Returns the states of each record of `records`, in their order, or the refusal of the read. A test case holds the states of its own latest
 * verdict. Another record without `actionStatus`, or one the caller doesn't read, has no task states. The read refuses more than `DECLARED_READ_BOUND` records, any one of its reads past that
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
	const conformsTo = outgoing.filter(({ rel }) => isSubPropertyOf(rel, LinkRelations.CONFORMS_TO.rel));
	const targets = [...conformsTo.map(({ object }) => object), ...records.filter(isTestCase)];
	const tested = await targetTests(ports, targets);
	if ("refused" in tested) return tested;
	const verdicts = latestVerdicts(tested, targets);
	const targetsOf = Map.groupBy(conformsTo, ({ subject }) => addressKey(subject));
	/** The tests `record` conforms to, each once: those of each target it names. */
	const testsOf = (record: TIndividualAddress): TIndividualAddress[] => {
		const named = (targetsOf.get(addressKey(record)) ?? []).flatMap(({ object }) => tested.testsOf.get(addressKey(object)) ?? []);
		return [...new Set(named)].map((id) => ({ persistedAs: EARL_LABEL.testCase, id }));
	};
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
	const testStatesOf = new Map(verdicts.map((verdict) => [addressKey(verdict), testStates(verdict)]));
	const partial = !callReadsEveryRecord();
	// A record that is neither a task nor a test case, or one the caller doesn't read, has no task states, no unresolved prerequisite and no test.
	return {
		tasks: records.map(
			(record): TTaskStates => ({
				persistedAs: record.persistedAs,
				id: record.id,
				...toldStates(derivedOf.get(addressKey(record))?.states ?? testStatesOf.get(addressKey(record)) ?? [], partial),
				prerequisites: [...(derivedOf.get(addressKey(record))?.prerequisites ?? [])],
				waitsFor: [...(derivedOf.get(addressKey(record))?.waitsFor ?? [])],
				unresolved: (derivedOf.get(addressKey(record))?.unresolved ?? []).map(namedOf),
				tests: testsOf(record),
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
