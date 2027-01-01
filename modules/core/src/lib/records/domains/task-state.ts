/**
 * The states of a task (a schema.org Action), which `task-state.ts` derives from the predicates a bounded read of records states: the
 * task's `actionStatus`, its prerequisites through `time:intervalAfter` and its subproperties (`dcterms:requires`, `dependsOn`), the records
 * that replace it (`dcterms:replaces`), its latest `prov:Invalidation`, and the latest verdict of each test it conforms to, an EARL TestCase such as a waypoint's, a feature's or a watched statement's
 * (`dcterms:conformsTo`), read from its latest EARL assertion, with whether an invalidation flags that assertion. The caller reads the
 * records, the edges, the invalidations, the assertions and the verdicts at the reader's level.
 */
import * as z from "zod";
import { IndividualAddressSchema, type TIndividualAddress } from "../../domains/references.js";
import { VERDICT, type TVerdict } from "../../domains/protocol.js";
import type { TEarlOutcome, TTestCase } from "../../domains/earl.js";
import { REFUSAL_CAUSE, RefusalCauseSchema, UnheldCauseSchema, type TRefusalCause } from "../../domains/refusal.js";
import { RemedySchema, type TRemedy } from "../../transport/domains/rpc-wire.js";
import { InvalidationSchema, type TInvalidation } from "./invalidation.js";
import { curieOf } from "./unit.js";
import { ACTION_STATUS } from "../../domains/action-status.js";

/** The states a task holds. A task's prerequisites are its own and those of each task it is part of (`schema:isPartOf`), and a task is
 *  completed where its actionStatus is completed and each of its parts is completed. `open`: its actionStatus isn't completed or failed.
 *  `blocked`: an open task with a prerequisite that isn't completed, or one the store doesn't hold as a record, a reference or an absent
 *  one. `unblocked`: an open task whose every prerequisite is completed. `ready`: an unblocked task whose work hasn't started (potential),
 *  whose every part is completed, that no record replaces, and that no open activity claims through `prov:hadPlan`. `superseded`: another record replaces it. `stale`: an invalidation states it stale, or the latest
 *  assertion of a test it conforms to, since a record that assertion used was written. `verified`: each test it conforms to holds a
 *  proved verdict. `refuted`: a test it conforms to is told false. A test case, whose actionStatus nothing states, holds the last three by
 *  its own latest verdict. */
export const TASK_STATE = {
	open: "open",
	blocked: "blocked",
	unblocked: "unblocked",
	ready: "ready",
	superseded: "superseded",
	stale: "stale",
	verified: "verified",
	refuted: "refuted",
} as const;
export const TaskStateSchema = z.enum(TASK_STATE);
export type TTaskState = z.infer<typeof TaskStateSchema>;

/** The states that a record its reader doesn't read could refute, since each holds only where no prerequisite is left to complete, or every test is proved. */
export const REFUTABLE_STATES = [TASK_STATE.unblocked, TASK_STATE.ready, TASK_STATE.verified] as const;
/** What the records a caller reads state beside a verdict or states that it isn't told, since it doesn't read every record (`callReadsEveryRecord`): the refutable states that they would give.
 *  It is the same whether or not an unread record would refute them, so it tells nothing of one. It is neither a verdict nor a state, so where one is read its schema refuses it. */
export const InReadSchema = z.object({ holds: z.array(z.enum(REFUTABLE_STATES)).min(1) }).strict();
export type TInRead = z.infer<typeof InReadSchema>;
/** The key under which a record, a requirement or a test case that a reader is shown carries it. */
export const IN_READ_FIELD = "inRead";
/** Why a caller isn't told a verdict that the records it reads prove. */
export const PARTIAL_READ_SAID = "the caller doesn't read every record, so a record that it doesn't read could refute it";

/** Whether `invalidation` names `task`, and a write of a record the task depends on started it (depth above 0). */
const flagsTask = ({ invalidatedType, invalidatedId, depth }: TInvalidation, { persistedAs, id }: TIndividualAddress): boolean =>
	invalidatedType === persistedAs && invalidatedId === id && depth > 0;

/** A task the read returned: its address, its schema.org ActionStatusType, and the invalidation that states it stale to the reader, as
 *  `staleInvalidation` returns it. A current task doesn't state an invalidation. The schema refuses an invalidation that names another
 *  record, or that the task's own write started (depth 0). */
export const TaskRecordSchema = IndividualAddressSchema.extend({ actionStatus: z.enum(ACTION_STATUS), invalidation: InvalidationSchema.optional() }).refine(
	({ persistedAs, id, invalidation }) => invalidation === undefined || flagsTask(invalidation, { persistedAs, id }),
	{ message: "a task's invalidation must name the task itself and have a depth above 0, as one caused by a write of a record the task depends on has" },
);
export type TTaskRecord = z.infer<typeof TaskRecordSchema>;

/** An edge the read returned: the record that states it, the link relation it states as `LinkRelations` declares it, and the record it
 *  names. */
export const TaskEdgeSchema = z.object({ subject: IndividualAddressSchema, rel: z.string().min(1), object: IndividualAddressSchema });
export type TTaskEdge = z.infer<typeof TaskEdgeSchema>;

/** A prerequisite the read didn't return as a task: a record the store holds only as a reference, or doesn't hold. A prerequisite of a type that states no actionStatus
 *  isn't one. */
export const UnresolvedPrerequisiteSchema = z.object({ task: IndividualAddressSchema, prerequisite: IndividualAddressSchema });

/** The latest verdict of a test, an EARL TestCase, that the read returned, from its latest assertion at the reader's level, and
 *  whether an invalidation flags that assertion. */
export const TestVerdictSchema = IndividualAddressSchema.extend({ verdict: z.enum(VERDICT), stale: z.boolean() });
export type TTestVerdict = z.infer<typeof TestVerdictSchema>;

/** Whether each address of `addresses` is stated once. */
const statedOnce = (addresses: readonly TIndividualAddress[]): boolean =>
	new Set(addresses.map(({ persistedAs, id }) => curieOf({ label: persistedAs, id }))).size === addresses.length;

/** The bounded read a task's states are derived from. The schema refuses a read that states a task twice, or a test's verdict twice,
 *  since a test's latest verdict is one verdict. */
export const TaskReadSchema = z
	.object({ tasks: z.array(TaskRecordSchema), edges: z.array(TaskEdgeSchema), verdicts: z.array(TestVerdictSchema), unresolved: z.array(UnresolvedPrerequisiteSchema) })
	.refine(({ tasks, verdicts }) => statedOnce(tasks) && statedOnce(verdicts), { message: "a task read must list each task only once, and each test's latest verdict only once" });
export type TTaskRead = z.infer<typeof TaskReadSchema>;

/** A task, the states it holds in the order `TASK_STATE` states them, and each prerequisite it states that the store doesn't hold as a
 *  record, which a view shows with the remedy that creates or opens it. */
/** A prerequisite that isn't a completed task: the record, with its actionStatus where the store holds it as a task. */
export type TIncompleteTask = { readonly prerequisite: TIndividualAddress; readonly actionStatus?: TTaskRecord["actionStatus"] };

/** A task's states, each prerequisite the read holds, its own and those of each task it is part of, which a schedule places it after,
 *  each of those it waits for, which isn't completed, each prerequisite the store doesn't hold as a record, as the cause that states it, and
 *  each test it conforms to: a test it names, and each test the document it names declares, which its own edges don't state. */
export const TaskStatesSchema = IndividualAddressSchema.extend({
	states: z.array(TaskStateSchema),
	[IN_READ_FIELD]: InReadSchema.optional(),
	prerequisites: z.array(IndividualAddressSchema),
	waitsFor: z.array(IndividualAddressSchema),
	unresolved: z.array(UnheldCauseSchema),
	tests: z.array(IndividualAddressSchema),
});
export type TTaskStates = z.infer<typeof TaskStatesSchema>;

/** The refusal of a read whose prerequisites form a cycle: the cycle's records, and the remedy that opens the first of them. */
export type TTaskCycleRefusal = { readonly refused: Extract<TRefusalCause, { cause: typeof REFUSAL_CAUSE.cycle }>; readonly remedy: TRemedy };

/** A task's states as they are derived from a bounded read's edges, which name a document and not the tests it declares. */
export type TDerivedTaskStates = Omit<TTaskStates, "tests" | typeof IN_READ_FIELD>;

/** The states of each task of a read, or the refusal of a read whose prerequisites form a cycle. */
export type TTaskStatesResult = { readonly tasks: readonly TDerivedTaskStates[] } | TTaskCycleRefusal;

/** The key under which each record of a page whose read states `taskStates` carries its states, which a view shows as a column. */
export const TASK_STATES_FIELD = "taskStates";

/** The key under which each record of such a page carries the prerequisites it states that the store doesn't hold as records. */
export const TASK_UNRESOLVED_FIELD = "taskUnresolved";

/** The key under which each record of such a page carries a reference to each prerequisite it waits for, so a view links it. */
export const TASK_WAITS_FOR_FIELD = "taskWaitsFor";

/** The refusal of a read of task states: a cycle among the tasks' prerequisites, or more records than the read's bound, each with the
 *  remedy that opens what the reader narrows. */
export const TaskReadRefusalSchema = z.object({ refused: RefusalCauseSchema, remedy: RemedySchema }).strict();
export type TTaskReadRefusal = z.infer<typeof TaskReadRefusalSchema>;

/** The states of the records a view shows, each record with its states, or the refusal of the read. */
export const TaskStatesReadSchema = z.union([z.object({ tasks: z.array(TaskStatesSchema) }).strict(), TaskReadRefusalSchema]);
export type TTaskStatesRead = z.infer<typeof TaskStatesReadSchema>;

/** Returns why a feature whose prose requires `incomplete` is untested: each prerequisite, with its actionStatus where the store holds it
 *  as a task. */
export const incompleteSaid = (incomplete: readonly TIncompleteTask[]): string =>
	`it requires ${incomplete.map(({ prerequisite, actionStatus }) => `${curieOf({ label: prerequisite.persistedAs, id: prerequisite.id })}, ${actionStatus === undefined ? "which the store doesn't hold as a task" : `whose actionStatus is ${actionStatus}`}`).join(", and ")}`;

/** A requirement as the criteria read states it: its address and its name. */
export type TRequirementRecord = TIndividualAddress & {
	readonly name: string;
	/** When its evidence stopped being valid (`schema:validFor`), where it has: the requirement is stale from then until its test is asserted again. */
	readonly outdated?: string;
	/** Its schema.org ActionStatusType, where its type states one. */
	readonly actionStatus?: TTaskRecord["actionStatus"];
};

/** An edge between two records the criteria read states: its subject and its object. */
export type TCriteriaEdge = { readonly subject: TIndividualAddress; readonly object: TIndividualAddress };

/** The latest EARL assertion of a test case: the assertion's id, its result's id, the result's outcome, the id of the step's record it
 *  was generated by where the reader reads that step, whose derivation states how the outcome was reached, and the invalidation that flags it, null where none does. */
export type TLatestAssertion = {
	readonly assertion: string;
	readonly result: string;
	readonly outcome: TEarlOutcome;
	readonly generatedBy?: string;
	readonly invalidation: TInvalidation | null;
};

/** A test case a requirement's target names, as its record states it: its address, its name and kind, and its latest assertion, where an
 *  assertion names it. */
export type TTestRecord = TIndividualAddress & Pick<TTestCase, "name" | "kind" | "sourcePath"> & { readonly latest?: TLatestAssertion };

/** What the criteria read returns, each a bounded read of the store: each record of a requirement type, each `conformsTo` edge from one of
 *  them to its target, each `isPartOf` edge between two of them, each edge from a test case to the file that defines it where a requirement
 *  conforms to that file, and each test case they name that the store holds, with its latest assertion. It is `partial` where the caller doesn't read every record. */
export type TCriteriaRead = {
	readonly requirements: readonly TRequirementRecord[];
	readonly conformsTo: readonly TCriteriaEdge[];
	readonly partOf: readonly TCriteriaEdge[];
	readonly definedBy: readonly TCriteriaEdge[];
	readonly tests: readonly TTestRecord[];
	readonly partial: boolean;
};

/** A requirement with its verdict: its address and name; the tests its targets name, the targets it conforms to, the criteria that are
 *  part of it and the criteria it is part of; its verdict, with whether an invalidation flags an assertion of a test beneath it; and its
 *  task states, where it is a task. */
export type TRequirement = TRequirementRecord & {
	readonly tests: readonly TIndividualAddress[];
	readonly targets: readonly TIndividualAddress[];
	readonly parts: readonly TIndividualAddress[];
	readonly wholes: readonly TIndividualAddress[];
	readonly verdict: TVerdict;
	readonly stale: boolean;
	readonly inRead?: TInRead;
	readonly taskStates?: readonly TTaskState[];
};

/** A test case that is a part of a requirement, with its verdict: its address, its name and kind, its verdict, unknown where no
 *  assertion states one, and the step its latest assertion was generated by and the invalidation that flags it, where an assertion names it. */
export type TTestPart = TTestVerdict & { readonly inRead?: TInRead } & Pick<TTestCase, "name" | "kind" | "sourcePath"> & {
		readonly latest?: Pick<TLatestAssertion, "generatedBy" | "invalidation">;
	};

/** How many requirements of one type and one actionStatus conform to no test, so nothing judges them. */
export const UnjudgedSchema = z.object({ persistedAs: z.string().min(1), actionStatus: z.enum(ACTION_STATUS).optional(), count: z.number().int().positive() }).strict();
export type TUnjudged = z.infer<typeof UnjudgedSchema>;

/** The criteria a unification lists of the requirements: each requirement and each test case that is a part of one, with its verdict. */
export type TCriteriaVerdicts = { readonly requirements: readonly TRequirement[]; readonly tests: readonly TTestPart[] };
