/**
 * The read of the states of the records a view shows (`records/domains/task-state.ts`), and of the records that conform to tests. It
 * reads, at the caller's level, the records and their declared edges, the prerequisites outside the set, the records that replace them,
 * the open activities that name them as their plan, the latest EARL assertion of each test they conform to, and the invalidation of each. Each is one bounded read over the whole set,
 * so a view's read takes the same count of store reads for one record and for many. The types, the relations and the fields are read
 * from the declarations through `isSubPropertyOf`, so the read doesn't name one.
 */
import * as z from "zod";
import { MAX_PAGE_ROWS } from "../../domains/hypermedia.js";
import { AccessQuery } from "../../domains/access-levels.js";
import { LinkRelations, declaredEdgeRel, isSubPropertyOf } from "../../domains/link-relations.js";
import { getPersistedDomains } from "../../domains/domains.js";
import { edgeRanges, relOfProperty, topologyEdges } from "../../domains/domain-topology.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, TEST_CASE_SOURCE, TestResultSchema, VERDICT_OF_OUTCOME } from "../../domains/earl.js";
import { EXCEEDED_BOUND, REFUSAL_CAUSE } from "../../domains/refusal.js";
import { typeCollectionRemedy, type TIndividualAddress } from "../../domains/references.js";
import { holdsOneOf, type TGraphQueryFields } from "../../steps/domains/quad-types.js";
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
} from "../domains/task-state.js";
import { readOneOver } from "./record-reads.js";
import { taskStates } from "../derivations/task-state.js";
import { readIdOf } from "../derivations/record-iri.js";
import { declaresType, staleOfRecords, type TStaleRecordsPorts } from "./stale-reads.js";
import { ACTION_STATUS } from "../../domains/action-status.js";

/** What the read runs with: the store's read function, a read as the instance, and the domains whose declarations it reads. */
export type TTaskStatesPorts = TStaleRecordsPorts & {
	/** The ports over the suite's store, where the instance holds one beside its own: the read of a test's verdict reads both. */
	readonly suite?: TStaleRecordsPorts;
	/** The files a record names by path, where the instance holds its declared sources: a record that isn't a test case names a file by
	 *  its path from the working directory, and a test states the path of its file from the top of its repository. */
	readonly files?: TDeclaredFiles;
};

/** The two paths of a file: `repositoryPath` states its path from the top of its repository, given its path from the working directory,
 *  or undefined where no package holds it, and `workingPath` states the inverse for a file of the working directory's repository. */
export type TDeclaredFiles = { repositoryPath(workingPath: string): string | undefined; workingPath(repositoryPath: string): string };

/** The most records one read of task states, and each of its reads, returns. */
export const TASK_READ_BOUND = MAX_PAGE_ROWS;

/** An edge a type declares: the type, the field that holds it, its rel and the types it reaches. */
type TDeclaredEdge = { readonly label: string; readonly key: string; readonly rel: string; readonly ranges: readonly string[] };

/** A record a read returned, by its type and id, with its fields. */
export type TRead = { readonly address: TIndividualAddress; readonly vertex: Readonly<Record<string, unknown>> };

const keyOf = ({ persistedAs, id }: TIndividualAddress): string => curieOf({ label: persistedAs, id });
const addressOf = ({ label, id }: TRecordName): TIndividualAddress => ({ persistedAs: label, id });

/** The edges each persisted type of `domains` declares. */
const declaredEdges = (domains: TTaskStatesPorts["domains"]): TDeclaredEdge[] =>
	getPersistedDomains(domains).flatMap(({ topology }) =>
		Object.entries(topologyEdges(topology)).map(([key, edge]) => ({
			label: topology.persistedAs,
			key,
			rel: declaredEdgeRel(topology.persistedAs, key, edge),
			ranges: edgeRanges(edge),
		})),
	);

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

/** Whether the domains declare the type `label`, so the store holds its records. */
/** The refusal of a read of `label` that holds `stated` records, past `TASK_READ_BOUND`, whose remedy opens the type's collection. */
const exceeded = (label: string, stated: number): TTaskReadRefusal => ({
	refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.records, stated: String(stated), held: String(TASK_READ_BOUND) },
	remedy: typeCollectionRemedy(label),
});

/** Reads the records of `query`, of the type `label`, in one read of up to `TASK_READ_BOUND` records, or the refusal of a read that holds
 *  more. */
export async function readBounded(ports: TTaskStatesPorts, query: Omit<TGraphQueryFields, "accessLevel"> & { label: string }): Promise<TRead[] | TTaskReadRefusal> {
	const vertices = await readOneOver(ports.store, { ...query, accessLevel: AccessQuery.all }, TASK_READ_BOUND);
	if (vertices.length > TASK_READ_BOUND) return exceeded(query.label, vertices.length);
	return vertices.map((vertex) => ({ address: { persistedAs: query.label, id: readIdOf(vertex) }, vertex }));
}

/** Reads the records `addresses` name, one read of each type, or the refusal of a type past the bound. */
export async function readNamed(ports: TTaskStatesPorts, addresses: readonly TIndividualAddress[]): Promise<TRead[] | TTaskReadRefusal> {
	const read: TRead[] = [];
	for (const [label, named] of Map.groupBy(addresses, ({ persistedAs }) => persistedAs)) {
		const held = await readBounded(ports, { label, named: [...new Set(named.map(({ id }) => id))] });
		if ("refused" in held) return held;
		read.push(...held);
	}
	return read;
}

/** The records the field `edge.key` of `vertex` reaches: each reference it holds, and each id it holds of the one type the edge reaches. */
function targetsOf(vertex: TRead["vertex"], edge: TDeclaredEdge): TIndividualAddress[] {
	const values = [vertex[edge.key]].flat().filter((value) => value !== undefined && value !== null);
	const [range] = edge.ranges;
	const ids = edge.ranges.length === 1 && range !== undefined ? values.filter((value): value is string => typeof value === "string").map((id) => ({ persistedAs: range, id })) : [];
	return [...referencedNames(values).map(addressOf), ...ids];
}

/** The edges `records` state through the declared edges whose rel is `ancestor` or below it, each from its record to what it reaches. */
const edgesThrough = (records: readonly TRead[], edges: readonly TDeclaredEdge[], ancestor: string): TTaskEdge[] =>
	records.flatMap(({ address, vertex }) =>
		edges
			.filter(({ label, rel }) => label === address.persistedAs && isSubPropertyOf(rel, ancestor))
			.flatMap((edge) => targetsOf(vertex, edge).map((object) => ({ subject: address, rel: edge.rel, object }))),
	);

/** Reads the records that reach one of `targets` through a declared edge whose rel is `ancestor` or below it, one read of each such edge,
 *  each record `keep` selects with the edges it states to `targets`. */
async function reaching(
	ports: TTaskStatesPorts,
	edges: readonly TDeclaredEdge[],
	ancestor: string,
	targets: readonly TIndividualAddress[],
	keep: (read: TRead) => boolean = () => true,
): Promise<TTaskEdge[] | TTaskReadRefusal> {
	const found: TTaskEdge[] = [];
	const held = new Set(targets.map(keyOf));
	for (const edge of edges.filter(({ rel }) => isSubPropertyOf(rel, ancestor))) {
		const ids = targets.filter(({ persistedAs }) => edge.ranges.includes(persistedAs)).map(({ id }) => id);
		if (ids.length === 0) continue;
		const read = await readBounded(ports, { label: edge.label, filters: [holdsOneOf(edge.key, ids)] });
		if ("refused" in read) return read;
		found.push(...edgesThrough(read.filter(keep), [edge], ancestor).filter(({ object }) => held.has(keyOf(object))));
	}
	return found;
}

/** The verdict each EARL outcome states, by the outcome; an outcome such as `untested` states none. */
const VERDICT_OF_EACH_OUTCOME: ReadonlyMap<string, TTestVerdict["verdict"]> = new Map(Object.entries(VERDICT_OF_OUTCOME));

/** The stores a test's assertions are read from: the instance's own and the suite's where the ports hold one, each where it declares
 *  EARL assertions. */
const assertionSources = (ports: TTaskStatesPorts): TStaleRecordsPorts[] =>
	[ports, ...(ports.suite === undefined ? [] : [ports.suite])].filter(({ domains }) => declaresType(domains, EARL_LABEL.assertion));

/** A test's latest verdict as one store states it: when its assertion was made, the verdict, and whether an invalidation flags the assertion. */
type TLatestVerdict = { readonly at: string; readonly verdict: TVerdict; readonly stale: boolean };

/** Reads from `source` the latest verdict of each test of `ids`, by the test's id, from the latest EARL assertion whose test names it and
 *  its result, with whether an invalidation flags that assertion at the reader's level: one read of the assertions, one of their results
 *  and one of their invalidations. An outcome EARL states without a verdict, such as `untested`, doesn't state one. */
async function latestVerdictsIn(source: TStaleRecordsPorts, ids: readonly string[]): Promise<Map<string, TLatestVerdict> | TTaskReadRefusal> {
	const assertions = await readBounded(source, { label: EARL_LABEL.assertion, filters: [holdsOneOf(EARL_ASSERTION_EDGE.test, ids)] });
	if ("refused" in assertions) return assertions;
	const latest = new Map<string, { at: string; assertion: string; result: TRecordName }>();
	for (const { address, vertex } of assertions) {
		const [test] = referencedNames(vertex[EARL_ASSERTION_EDGE.test]);
		const [result] = referencedNames(vertex[EARL_ASSERTION_EDGE.result]);
		const at = String(vertex.generatedAtTime);
		const held = test === undefined ? undefined : latest.get(test.id);
		if (test !== undefined && result !== undefined && (held === undefined || held.at < at)) latest.set(test.id, { at, assertion: address.id, result });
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
		[...latest].flatMap(([id, { at, assertion, result }]) => {
			const outcome = outcomes.get(result.id);
			const verdict = outcome === undefined ? undefined : VERDICT_OF_EACH_OUTCOME.get(outcome);
			return verdict === undefined ? [] : [[id, { at, verdict, stale: flagged.has(curieOf({ label: EARL_LABEL.assertion, id: assertion })) }] as const];
		}),
	);
}

/** Reads the test cases whose `sourcePath` is one of `paths`, each a file's path from the top of its repository, from every store a
 *  test's assertions are read from: the ids of the tests each path's file declares, by the path. */
async function testsDeclaredAt(ports: TTaskStatesPorts, paths: readonly string[]): Promise<Map<string, string[]> | TTaskReadRefusal> {
	const declared = new Map<string, string[]>();
	if (paths.length === 0) return declared;
	for (const source of assertionSources(ports)) {
		const tests = await readBounded(source, { label: EARL_LABEL.testCase, filters: [holdsOneOf(TEST_CASE_SOURCE, paths)] });
		if ("refused" in tests) return tests;
		for (const { address, vertex } of tests) {
			const path = String(vertex[TEST_CASE_SOURCE]);
			const held = declared.get(path) ?? [];
			if (!held.includes(address.id)) declared.set(path, [...held, address.id]);
		}
	}
	return declared;
}

/** The verdict of a document's tests taken together: proved where each holds a proved verdict, else the first verdict among them that
 *  isn't proved, or unknown where one holds none, stale where an invalidation flags one of their assertions. */
const verdictOfEach = (verdicts: readonly (TLatestVerdict | undefined)[]): Pick<TLatestVerdict, "verdict" | "stale"> => ({
	verdict: verdicts.every((each) => each?.verdict === VERDICT.proved)
		? VERDICT.proved
		: (verdicts.find((each) => each !== undefined && each.verdict !== VERDICT.proved)?.verdict ?? VERDICT.unknown),
	stale: verdicts.some((each) => each?.stale === true),
});

// X-DECISION: a record conforms to a test either by naming its EARL TestCase or by naming the document that declares it, since a
// document's link names a path and no test case's id. A target that isn't a test case is read as a file named by its path from the working
// directory, whatever the target's type, so core names no type of file, and as each test whose `sourcePath` is that file's path from the
// top of its repository, since a test's path is the same from every working directory and a file's name isn't.
/** Reads the latest verdict of each of `targets`, what records conform to: of an EARL TestCase, its own, and of any other record, that of
 *  the tests whose `sourcePath` is the path of the file it names taken together, or none where no test states it or the ports hold no files. Each store a test's assertions are read from
 *  is read, the instance's own and the suite's, and the later assertion of a test states its verdict. */
async function latestVerdicts(ports: TTaskStatesPorts, targets: readonly TIndividualAddress[]): Promise<TTestVerdict[] | TTaskReadRefusal> {
	const sources = assertionSources(ports);
	if (targets.length === 0 || sources.length === 0) return [];
	const isTest = ({ persistedAs }: TIndividualAddress): boolean => persistedAs === EARL_LABEL.testCase;
	const pathOf = new Map(
		targets.filter((target) => !isTest(target)).flatMap(({ id }) => [ports.files?.repositoryPath(id)].flatMap((path) => (path === undefined ? [] : [[id, path] as const]))),
	);
	const declared = await testsDeclaredAt(ports, [...new Set(pathOf.values())]);
	if ("refused" in declared) return declared;
	const ids = [...new Set([...targets.filter(isTest).map(({ id }) => id), ...[...declared.values()].flat()])];
	if (ids.length === 0) return [];
	const latest = new Map<string, TLatestVerdict>();
	for (const source of sources) {
		const read = await latestVerdictsIn(source, ids);
		if ("refused" in read) return read;
		for (const [id, verdict] of read) if ((latest.get(id)?.at ?? "") < verdict.at) latest.set(id, verdict);
	}
	return [...new Map(targets.map((target) => [keyOf(target), target])).values()].flatMap((target): TTestVerdict[] => {
		const tests = isTest(target) ? undefined : declared.get(pathOf.get(target.id) ?? "");
		const stated = isTest(target) ? latest.get(target.id) : tests === undefined ? undefined : verdictOfEach(tests.map((id) => latest.get(id)));
		return stated === undefined ? [] : [{ persistedAs: target.persistedAs, id: target.id, verdict: stated.verdict, stale: stated.stale }];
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
 * Returns the states of each record of `records`, in their order, or the refusal of the read. A record without `actionStatus`, or one
 * the caller doesn't read, has no task states. The read refuses more than `TASK_READ_BOUND` records, any one of its reads past that
 * bound, and prerequisites that form a cycle.
 */
export async function readTaskStates(ports: TTaskStatesPorts, records: readonly TIndividualAddress[]): Promise<TTaskStatesRead> {
	if (records.length > TASK_READ_BOUND) return exceeded(itemAt(records, 0).persistedAs, records.length);
	const fields = statusFields(ports.domains);
	const edges = declaredEdges(ports.domains);
	const fieldOf = (read: TRead): string => {
		const field = fields.get(read.address.persistedAs);
		if (field === undefined) throw new Error(`a task read reads ${read.address.persistedAs}, a type that doesn't state actionStatus`);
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
	const held = new Set(named.map(({ address }) => keyOf(address)));
	const outgoing = [LinkRelations.INTERVAL_AFTER.rel, LinkRelations.CONFORMS_TO.rel, LinkRelations.PART_OF.rel].flatMap((rel) => edgesThrough(named, edges, rel));
	/** The records `stated` reaches through `rel` or below it that hold an actionStatus and aren't of `named`. */
	const beyond = (stated: readonly TTaskEdge[], rel: string, end: "subject" | "object") =>
		stated.filter((edge) => isSubPropertyOf(edge.rel, rel) && fields.has(edge[end].persistedAs) && !held.has(keyOf(edge[end]))).map((edge) => edge[end]);
	// X-DECISION: the read follows a task's parts and the task it is part of one step, as it follows its prerequisites, so a task waits for
	// its parent's prerequisites and a parent for its parts; a grandparent's prerequisites aren't read.
	const parentReads = await readNamed(ports, beyond(outgoing, LinkRelations.PART_OF.rel, "object"));
	if ("refused" in parentReads) return parentReads;
	const partEdges = await reaching(
		ports,
		edges,
		LinkRelations.PART_OF.rel,
		named.map(({ address }) => address),
	);
	if ("refused" in partEdges) return partEdges;
	const partReads = await readNamed(ports, beyond(partEdges, LinkRelations.PART_OF.rel, "subject"));
	if ("refused" in partReads) return partReads;
	const stated = [...outgoing, ...edgesThrough(parentReads, edges, LinkRelations.INTERVAL_AFTER.rel)];
	const prerequisites = stated.filter(({ rel, object }) => isSubPropertyOf(rel, LinkRelations.INTERVAL_AFTER.rel) && fields.has(object.persistedAs) && !held.has(keyOf(object)));
	const beyondReads = await readNamed(
		ports,
		prerequisites.map(({ object }) => object),
	);
	if ("refused" in beyondReads) return beyondReads;
	const replacing = await reaching(
		ports,
		edges,
		LinkRelations.REPLACES.rel,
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
		edges,
		LinkRelations.HAD_PLAN.rel,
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
		.filter((task, at, all) => all.findIndex((other) => keyOf(other) === keyOf(task)) === at);
	// A prerequisite a read returns as a record that states an actionStatus is held, whether or not it is a task. One it doesn't return,
	// or returns without one, as a store returns a reference, is a reference or absent.
	const returned = new Set([...namedReads, ...beyondReads].filter((read) => read.vertex[fieldOf(read)] !== undefined).map(({ address }) => keyOf(address)));
	const unresolved = prerequisites.filter(({ object }) => !returned.has(keyOf(object))).map(({ subject, object }) => ({ task: subject, prerequisite: object }));
	const tasks = [
		...namedTasks.map(({ read, task }) => {
			const invalidation = stale.get(keyOf(read.address));
			return { ...task, ...(invalidation === undefined ? {} : { invalidation }) };
		}),
		...beyondTasks,
	];
	const derived = taskStates(TaskReadSchema.parse({ tasks, edges: [...stated, ...partEdges, ...replacing, ...claims], verdicts, unresolved }));
	if ("refused" in derived) return derived;
	const derivedOf = new Map(derived.tasks.map((task) => [keyOf(task), task]));
	// A record without a schema.org actionStatus, or one the caller doesn't read, has no task states and no unresolved prerequisite.
	return {
		tasks: records.map(
			(record): TTaskStates => ({
				persistedAs: record.persistedAs,
				id: record.id,
				states: [...(derivedOf.get(keyOf(record))?.states ?? [])],
				prerequisites: [...(derivedOf.get(keyOf(record))?.prerequisites ?? [])],
				waitsFor: [...(derivedOf.get(keyOf(record))?.waitsFor ?? [])],
				unresolved: [...(derivedOf.get(keyOf(record))?.unresolved ?? [])],
			}),
		),
	};
}

/** The records that conform to the tests a read lists: each record once with its states, and the records of each test that a record
 *  conforms to, by the test's id. */
export type TConformance = { readonly tasks: readonly TTaskStates[]; readonly conformedBy: ReadonlyMap<string, readonly TIndividualAddress[]> };

/** Reads the `sourcePath` each test of `tests` states, by the test's id, from every store a test's assertions are read from: one read
 *  of the test cases in each. */
async function sourcePathsOf(ports: TTaskStatesPorts, tests: readonly TIndividualAddress[]): Promise<Map<string, string> | TTaskReadRefusal> {
	const paths = new Map<string, string>();
	const named = tests.filter(({ persistedAs }) => persistedAs === EARL_LABEL.testCase);
	if (named.length === 0) return paths;
	for (const source of assertionSources(ports)) {
		const read = await readNamed(source, named);
		if ("refused" in read) return read;
		for (const { address, vertex } of read) if (typeof vertex[TEST_CASE_SOURCE] === "string") paths.set(address.id, vertex[TEST_CASE_SOURCE]);
	}
	return paths;
}

/** The records that conform to a test of `tests`, each once with its states, and each test's records by the test's id, or the refusal
 *  of the read. One read of each declared edge whose rel is `conformsTo` or below it, then one read of the states of every record it
 *  returned. */
export async function readConformedBy(ports: TTaskStatesPorts, tests: readonly TIndividualAddress[]): Promise<TConformance | TTaskReadRefusal> {
	const declaredAt = await sourcePathsOf(ports, tests);
	if ("refused" in declaredAt) return declaredAt;
	const declared = declaredEdges(ports.domains);
	const documentTypes = [...new Set(declared.filter(({ rel }) => isSubPropertyOf(rel, LinkRelations.CONFORMS_TO.rel)).flatMap(({ ranges }) => ranges))].filter(
		(type) => type !== EARL_LABEL.testCase,
	);
	const { files } = ports;
	const documentOf = new Map(files === undefined ? [] : [...declaredAt].map(([test, path]) => [test, files.workingPath(path)] as const));
	const documents = [...new Set(documentOf.values())].flatMap((id) => documentTypes.map((persistedAs) => ({ persistedAs, id })));
	const edges = await reaching(ports, declared, LinkRelations.CONFORMS_TO.rel, [...tests, ...documents]);
	if ("refused" in edges) return edges;
	const conforming = [...new Map(edges.map(({ subject }) => [keyOf(subject), subject])).values()];
	const read = await readTaskStates(ports, conforming);
	if ("refused" in read) return read;
	const stated = new Set(read.tasks.map(keyOf));
	const conformsTo = (object: TIndividualAddress, test: TIndividualAddress): boolean =>
		object.persistedAs === test.persistedAs ? object.id === test.id : object.persistedAs !== EARL_LABEL.testCase && object.id === documentOf.get(test.id);
	const recordsOf = (test: TIndividualAddress): TIndividualAddress[] =>
		edges.filter(({ object, subject }) => conformsTo(object, test) && stated.has(keyOf(subject))).map(({ subject }) => ({ persistedAs: subject.persistedAs, id: subject.id }));
	return { tasks: read.tasks, conformedBy: new Map(tests.flatMap((test) => [recordsOf(test)].flatMap((records) => (records.length === 0 ? [] : [[test.id, records] as const])))) };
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
	const statusOf = new Map(tasks.map((task) => [keyOf(task), task.actionStatus]));
	return required.flatMap((prerequisite) => {
		const actionStatus = statusOf.get(keyOf(prerequisite));
		return actionStatus === ACTION_STATUS.completed ? [] : [{ prerequisite, ...(actionStatus === undefined ? {} : { actionStatus }) }];
	});
}
