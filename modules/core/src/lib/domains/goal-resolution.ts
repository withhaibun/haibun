/**
 * The declarations of goals that the logic engine proves over producer rules and that views read: a goal's resolution and
 * its plans, a plan's progress toward a goal, the unification, the step graph's lint findings, and the waypoint entries a
 * stepper contributes to the unification.
 */
import { WholeFeatureSchema } from "./whole-feature.js";
import * as z from "zod";
import type { TFeatureStep, TWaypointRule } from "../steps/domains/stepper.js";
import type { TDomainDefinition } from "./resources.js";
import { VERDICT, shownIn } from "./protocol.js";
import { DomainKeySchema, NameSchema, type TDomainKey } from "./domains.js";
import { ActionSchema, RequirementFields } from "./actions.js";
import { LackSchema } from "./lacks.js";
import { StepMethodSchema } from "../steps/domains/step-method.js";
import { ACTUALITY_FIELD } from "../actuality/domains/seq-path.js";
import { declareDomain } from "./declared-at.js";
import { SourceLinkSchema } from "./source-link.js";
import { InvalidationSchema } from "../records/domains/invalidation.js";
import { LEVEL_STATUS } from "../actuality/domains/level-status.js";
import { CauseSchema } from "../actuality/domains/feature-trace.js";
import { SuiteRunsSchema } from "../records/domains/suite.js";
import { OpenDeclarationSchema } from "../transport/domains/rpc-wire.js";
import { TEST_CASE_KIND, TEST_CASE_KIND_HOLDS, TEST_REQUIREMENT_HOLDS } from "./earl.js";
import { IndividualAddressSchema, type TIndividualAddress } from "./references.js";
import { curieOf } from "../records/domains/unit.js";
import { IN_READ_FIELD, InReadSchema, TaskStateSchema, UnjudgedSchema } from "../records/domains/task-state.js";
import { ACTION_STATUS } from "./action-status.js";
import { TimeWindowSchema } from "../records/domains/time-window.js";
import { RefusalCauseSchema } from "./refusal.js";

export const DOMAIN_GOAL_RESOLUTION = "goal-resolution";
export const DOMAIN_UNIFICATION = "unification";
export const DOMAIN_PLAN_PROGRESS = "plan-progress";
export const DOMAIN_PLAN_ID = "plan-id";
declare module "./domains.js" {
	interface DomainTypes {
		[DOMAIN_PLAN_ID]: z.output<typeof NameSchema>;
	}
}

/** A composite field's domain, or empty for a primitive field that doesn't state one. */
export const FieldDomainSchema = DomainKeySchema.or(z.literal(""));
const fieldBase = { fieldName: z.string(), fieldDomain: FieldDomainSchema, fieldType: z.string(), optional: z.boolean() };
type TFieldBase = { fieldName: string; fieldDomain: TDomainKey | ""; fieldType: string; optional: boolean };
/** What supplies a domain a step takes: the fact a step's product asserted, or a record the reader holds. */
const suppliedBy = { fact: { kind: z.literal("fact"), factId: z.string() }, record: { kind: z.literal("record"), record: IndividualAddressSchema } };
export type TSupply = { kind: "fact"; factId: string } | { kind: "record"; record: TIndividualAddress };
/** A composite field's binding: what supplies it, a value its caller supplies, or the bindings of a composite's own fields. */
export type TFieldBinding = TFieldBase & (TSupply | { kind: "argument" } | { kind: "composite"; fields: TFieldBinding[] });
const FieldBindingSchema: z.ZodType<TFieldBinding> = z.discriminatedUnion("kind", [
	z.object({ ...suppliedBy.fact, ...fieldBase }).strict(),
	z.object({ ...suppliedBy.record, ...fieldBase }).strict(),
	z.object({ kind: z.literal("argument"), ...fieldBase }).strict(),
	z.object({ kind: z.literal("composite"), ...fieldBase, fields: z.array(z.lazy(() => FieldBindingSchema)) }).strict(),
]);

const BindingSchema = z.discriminatedUnion("kind", [
	z.object({ ...suppliedBy.fact, domain: DomainKeySchema }).strict(),
	z.object({ ...suppliedBy.record, domain: DomainKeySchema }).strict(),
	z.object({ kind: z.literal("argument"), domain: DomainKeySchema }).strict(),
	z.object({ kind: z.literal("composite"), domain: DomainKeySchema, fields: z.array(FieldBindingSchema) }).strict(),
]);
export type TBinding = z.infer<typeof BindingSchema>;

/** A plan: the steps a proof of a goal leaves to call, in the order their products are taken, and how each input holds. */
const PlanSchema = z
	.object({
		steps: z.array(z.object({ stepperName: z.string(), stepName: z.string(), gwta: z.string().optional(), produces: z.string() }).strict()),
		bindings: z.array(BindingSchema),
	})
	.strict();
export type TPlan = z.infer<typeof PlanSchema>;

/** A goal's resolution: proved where a fact of its domain holds or the reader holds a record of it, and else unknown, since a fact the records don't hold may hold
 *  elsewhere. A goal without a plan states the sub-goals from it down to the first it couldn't prove, and why that one isn't
 *  proved and what proves it. */
export const GoalResolutionSchema = z
	.object({
		goal: z.string(),
		verdict: z.enum([VERDICT.proved, VERDICT.unknown]),
		factIds: z.array(z.string()),
		/** The latest record of the goal's domain the reader holds, where it holds one and no fact of this actuality states the goal. */
		record: IndividualAddressSchema.optional(),
		plans: z.array(PlanSchema),
		unmet: z.string().optional(),
		unmetChain: z.array(DomainKeySchema).optional(),
		/** The steps that return the sub-goal it couldn't prove and that the caller may not call, each with what its access lacks. */
		lacking: z.array(z.strictObject({ method: StepMethodSchema, stepName: z.string(), lacks: z.array(LackSchema).nonempty() })).optional(),
		/** A proved goal's proof as statements in proof order: the line that asserted its fact, then the goal's statement. */
		statements: z.array(z.string()).optional(),
	})
	.strict();
export type TGoalResolution = z.infer<typeof GoalResolutionSchema>;

/** A plan's statuses: its goal isn't proved yet, or a fact of its goal holds. */
export const PLAN_STATUS = { running: "running", ended: "ended" } as const;

/** A plan toward a goal, which calls one of its steps per advance: the step it calls next, the parameters that step
 *  takes from the caller, and the facts its calls asserted. */
export const PlanProgressSchema = z
	.object({ plan: z.string(), goal: z.string(), status: z.enum(PLAN_STATUS), next: z.string().optional(), needs: z.array(z.string()), factIds: z.array(z.string()) })
	.strict();

/** A step the caller may call that takes or returns a domain, with whether each domain it takes holds. */
const ForwardSchema = z
	.object({
		method: StepMethodSchema,
		stepperName: z.string(),
		stepName: z.string(),
		gwta: z.string().optional(),
		inputDomains: z.array(DomainKeySchema),
		outputDomains: z.array(DomainKeySchema),
		readyToRun: z.boolean(),
		...RequirementFields,
	})
	.strict();
export type TForwardAffordance = z.infer<typeof ForwardSchema>;

/** Each composite domain's fields, by the domain each ranges over, as `topology.ranges` declares them. */
const CompositeRangesSchema = z.record(z.string(), z.record(z.string(), z.string()));
export type TCompositeRanges = z.infer<typeof CompositeRangesSchema>;

/** A waypoint a stepper offers: its outcome, its description, the step that ensures it and the arguments it takes, the lines of its
 *  proof and of its wayfare, where it is stated, the features of this actuality that use it and that establish it, the standing query it
 *  is registered as, null where a line hasn't applied it as one, the step record of that query's last evaluation, which its derivation
 *  is recorded under, null before its first, the typed cause the read rule states of a proof that isn't a read, null where it reads, and
 *  the verdict its proof gives now, with its cause where it isn't proved. */
const waypointEntry = {
	outcome: z.string(),
	description: z.string(),
	method: z.string(),
	args: z.record(z.string(), z.string()),
	paramSlots: z.array(z.string()),
	proofStatements: z.array(z.string()),
	wayfareStatements: z.array(z.string()),
	source: z.object({ path: z.string(), lineNumber: z.number().optional() }).strict(),
	isBackground: z.boolean(),
	usedBy: z.array(z.string()),
	establishedBy: z.array(z.string()),
	standingQuery: IndividualAddressSchema.nullable(),
	evaluatedBy: z.string().min(1).nullable(),
	readRefusal: RefusalCauseSchema.nullable(),
};
/** A waypoint entry of `fields`, with the verdict its proof gives now and the cause where it isn't proved. */
const withVerdict = <T extends z.ZodRawShape>(fields: T) =>
	z.discriminatedUnion("verdict", [
		z.object({ ...fields, verdict: z.literal(VERDICT.proved) }).strict(),
		z.object({ ...fields, verdict: z.enum([VERDICT.refuted, VERDICT.unknown, VERDICT.contradiction]), cause: z.string() }).strict(),
	]);
const WaypointEntrySchema = withVerdict(waypointEntry);
export type TWaypointEntry = z.infer<typeof WaypointEntrySchema>;
/** A statement a subscriber watches, as the unification states it: its standing query, the name it is watched as, its line, the step
 *  record of its last evaluation, and that evaluation's verdict with its cause where it isn't proved, each null before its first. */
const WatchedStatementSchema = z
	.object({
		standingQuery: IndividualAddressSchema,
		name: z.string(),
		statement: z.string(),
		evaluatedBy: z.string().min(1).nullable(),
		verdict: z.enum(VERDICT).nullable(),
		cause: z.string().nullable(),
	})
	.strict();
export type TWatchedStatement = z.infer<typeof WatchedStatementSchema>;

/** What a goal is, as a view's section of goals states it in one line: a goal of the logic program, which the reasoner proves backward over
 *  the steps' producer rules (`goals.n3`), and isn't asserted, so it isn't a criterion. */
export const GOAL_HOLDS = "Kinds of record that steps can produce. A goal is proved once there is such a record. Open one to see the steps that would produce it.";

/** The classes of a criterion: a requirement, whose verdict its parts state, and a test case, judged by its own latest verdict. */
export const CRITERION_CLASS = { requirement: "TestRequirement", testCase: "TestCase" } as const;

/** A target a requirement conforms to: its record, and the link of the file it names where the instance holds that file. */
export const CriterionTargetSchema = z.object({ record: IndividualAddressSchema, source: SourceLinkSchema.optional() }).strict();

/** The call that stated a test case's latest verdict: the method of its step and its line, as the step's record states them. */
export const StatingCallSchema = z.object({ method: StepMethodSchema, line: z.string().min(1) }).strict();
export type TStatingCall = z.infer<typeof StatingCallSchema>;

/** A criterion of the unification: its address, a stored record's typed CURIE; the stored record where it is one; its class;
 *  its kind, where it is a test case; its name; its verdict; and whether an invalidation flags its assertion or one of its tests'. A
 *  requirement states the addresses of the test cases its targets name, the targets it conforms to, the criteria that are part of it and
 *  the criteria it is part of, and its actionStatus and task states where it is a task; a test case states the link of the file that declares it and of
 *  the file of the subject it is asserted of, where the instance holds them, and, where an assertion states its verdict, the id of the
 *  step's record its latest assertion was generated by, that step's call where the caller reads the record, and the invalidation that flags that assertion. */
export const CriterionSchema = z
	.object({
		address: z.string().min(1),
		record: IndividualAddressSchema.optional(),
		class: z.enum(CRITERION_CLASS),
		kind: z.enum(TEST_CASE_KIND).optional(),
		name: z.string(),
		verdict: z.enum(VERDICT),
		stale: z.boolean(),
		tests: z.array(z.string().min(1)),
		targets: z.array(CriterionTargetSchema),
		parts: z.array(z.string().min(1)),
		wholes: z.array(z.string().min(1)),
		taskStates: z.array(TaskStateSchema).optional(),
		actionStatus: z.enum(ACTION_STATUS).optional(),
		[IN_READ_FIELD]: InReadSchema.optional(),
		source: SourceLinkSchema.optional(),
		subject: SourceLinkSchema.optional(),
		generatedBy: z.string().min(1).optional(),
		statedBy: StatingCallSchema.optional(),
		invalidation: InvalidationSchema.optional(),
		/** When the evidence of a requirement that states how long it is valid stopped being valid, where it has. */
		outdated: z.iso.datetime().optional(),
	})
	.strict();
export type TCriterion = z.infer<typeof CriterionSchema>;

/** The address of the criterion that is the stored record `record`: its typed CURIE. */
export const recordCriterionAddress = ({ persistedAs, id }: TIndividualAddress): string => curieOf({ label: persistedAs, id });

/** The facets of the unification's criteria, in the order a view states them: the requirements, then each kind of test case in the
 *  order of `TEST_CASE_KIND` (C9). */
export const CRITERION_FACETS = [CRITERION_CLASS.requirement, ...Object.values(TEST_CASE_KIND)] as const;
export type TCriterionFacet = (typeof CRITERION_FACETS)[number];
/** The facet a criterion is listed under: its class where it is a requirement, else its kind. */
export const facetOf = ({ class: stated, kind }: Pick<TCriterion, "class" | "kind">): TCriterionFacet => {
	if (stated === CRITERION_CLASS.requirement) return CRITERION_CLASS.requirement;
	if (kind === undefined) throw new Error("a criterion that is a test case states its kind, and this one states none");
	return kind;
};
/** What the criteria of each facet are, in one line, declared once beside each class and kind. */
export const FACET_HOLDS: Record<TCriterionFacet, string> = { [CRITERION_CLASS.requirement]: TEST_REQUIREMENT_HOLDS, ...TEST_CASE_KIND_HOLDS };

/** Where a feature's status is read: its level in this actuality, once the level ends; the trace the last recorded actuality states of
 *  it, which the repository's store of records holds; or neither, where the feature has no recorded verdict. */
export const FEATURE_EVIDENCE = { actuality: "actuality", trace: "trace", none: "none" } as const;
/** Where a feature's status was read, as a view states it after the status. */
export const FEATURE_EVIDENCE_SAID: Record<keyof typeof FEATURE_EVIDENCE, string> = {
	actuality: "as this actuality ran it",
	trace: "as the last recorded actuality left it",
	none: "no actuality recorded its verdict",
};

/** A feature of this actuality: its path and its name, its status and where the status is read, why it ran or didn't (null where the process
 *  that states its features didn't plan them, as for a feature a caller sends as text), the outcome of each waypoint it uses (`prov:used`)
 *  and of each it establishes (`hbn:establishes`), and the source link of its file, null where a package doesn't hold the file, as for a
 *  feature a caller sends as text. */
const FeatureEntrySchema = z
	.object({
		path: z.string(),
		name: z.string(),
		status: z.enum(LEVEL_STATUS),
		evidence: z.enum(FEATURE_EVIDENCE),
		cause: CauseSchema.nullable(),
		uses: z.array(z.string()),
		establishes: z.array(z.string()),
		declaration: SourceLinkSchema.nullable(),
	})
	.strict();
export type TFeatureEntry = z.infer<typeof FeatureEntrySchema>;

/** A stepper that contributes waypoint entries, feature entries and the chain lint's findings to the unification. */
export interface ProvidesWaypoints {
	waypointEntries(featureStep: TFeatureStep): Promise<TWaypointEntry[]>;
	/** The proof of each waypoint whose rule applies, by its outcome and its lines as stated, which a check reads without proving. */
	waypointRules(): readonly TWaypointRule[];
	/** The rule of each waypoint of `outcome` that any scope declares: a feature's, a library background's or a saved declaration's,
	 *  whichever feature is in scope. */
	declaredWaypointRules(outcome: string): readonly TWaypointRule[];
	/** Each feature of this actuality, with its status and the waypoints it uses and establishes, as the store holds them. */
	featureEntries(): Promise<TFeatureEntry[]>;
	/** The chain lint's findings over `features` and the rules of every scope. */
	chainFindings(features: readonly TFeatureEntry[]): TLintFinding[];
}
export const providesWaypoints = <T>(s: T): s is T & ProvidesWaypoints => typeof (s as { waypointEntries?: unknown }).waypointEntries === "function";

/** The steps on offer, the resolution of each goal a step returns, the facts of each domain, the composites' fields, the
 *  waypoints, and the actuality whose facts they read. A fact's id is the path of the step that asserted it. */
const snapshot = {
	forward: z.array(ForwardSchema),
	goals: z.array(z.object({ domain: DomainKeySchema, description: z.string(), resolution: GoalResolutionSchema }).strict()),
	/** The domains the reader holds something of: a fact of this actuality or a record, which a reference to it names. */
	satisfiedDomains: z.array(DomainKeySchema),
	satisfiedFacts: z.record(z.string(), z.array(z.string())),
	composites: CompositeRangesSchema,
	[ACTUALITY_FIELD]: z.string(),
};
/** The kinds of the step graph's lint findings, each a way the graph is incomplete. */
export const LINT_FINDING = {
	UNSUPPLIED_STEP: "unsupplied-step",
	UNREACHABLE_DOMAIN: "unreachable-domain",
	UNPRODUCED_DOMAIN: "unproduced-domain",
	/** A waypoint's proof runs a line that isn't a read, so evaluating the proof would change what it reads. */
	IMPURE_PROOF: "impure-proof",
	/** A waypoint takes parameters and its proof reads none of them, so the proof holds for every argument once it holds for one. */
	UNREAD_PARAMETERS: "unread-parameters",
	/** A waypoint's proof reads only variables that its own wayfare binds, so the proof doesn't hold before the wayfare has run in this actuality. */
	OWN_WAYFARE_PROOF: "own-wayfare-proof",
	/** A feature ensures a statement that isn't a waypoint's outcome, which fails where it runs. */
	UNREACHED_WAYPOINT: "unreached-waypoint",
	/** A feature uses a waypoint that doesn't state a wayfare, and no feature of this actuality establishes it. */
	UNESTABLISHED_WAYPOINT: "unestablished-waypoint",
	/** A feature states a waypoint, and no feature of this actuality uses it. */
	UNUSED_WAYPOINT: "unused-waypoint",
	/** No line of a feature of this actuality, or of a waypoint, states some steps of a stepper, so no feature tests them. */
	UNUSED_STEP: "unused-step",
	/** A feature of this actuality has no recorded verdict: its level hasn't ended, and the last recorded actuality doesn't trace it. */
	FEATURE_WITHOUT_EVIDENCE: "feature-without-evidence",
	/** A concern, a type that a stepper declares, of which no feature whose trace the reader reads wrote a record, so none tests it. */
	UNTESTED_CONCERN: "untested-concern",
} as const;
/** A step no line states, and the actions a caller holds to call it. */
const UnusedStepSchema = z.object({ stepName: z.string(), actions: z.array(ActionSchema).min(1) }).strict();
/** A finding of the step graph's lint, of the chain's, or of the whole feature's, whose remedy opens the declaration it names, or is null where a package doesn't
 *  hold the declaration's file, as for a feature or a waypoint a caller sends as text. */
export const LintFindingSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal(LINT_FINDING.UNSUPPLIED_STEP), stepperName: z.string(), stepName: z.string(), inputDomain: DomainKeySchema }).strict(),
	z.object({ kind: z.literal(LINT_FINDING.UNREACHABLE_DOMAIN), domain: DomainKeySchema }).strict(),
	z.object({ kind: z.literal(LINT_FINDING.UNPRODUCED_DOMAIN), domain: DomainKeySchema }).strict(),
	z.object({ kind: z.literal(LINT_FINDING.IMPURE_PROOF), waypoint: z.string(), line: z.string(), remedy: OpenDeclarationSchema.nullable() }).strict(),
	z.object({ kind: z.literal(LINT_FINDING.UNREAD_PARAMETERS), waypoint: z.string(), parameters: z.array(z.string()).min(1), remedy: OpenDeclarationSchema.nullable() }).strict(),
	z.object({ kind: z.literal(LINT_FINDING.OWN_WAYFARE_PROOF), waypoint: z.string(), bound: z.array(z.string()).min(1), remedy: OpenDeclarationSchema.nullable() }).strict(),
	z.object({ kind: z.literal(LINT_FINDING.UNREACHED_WAYPOINT), feature: z.string(), line: z.string() }).strict(),
	z.object({ kind: z.literal(LINT_FINDING.UNESTABLISHED_WAYPOINT), waypoint: z.string(), usedBy: z.array(z.string()), remedy: OpenDeclarationSchema.nullable() }).strict(),
	z.object({ kind: z.literal(LINT_FINDING.UNUSED_WAYPOINT), waypoint: z.string(), remedy: OpenDeclarationSchema.nullable() }).strict(),
	z.object({ kind: z.literal(LINT_FINDING.UNUSED_STEP), stepperName: z.string(), steps: z.array(UnusedStepSchema).min(1) }).strict(),
	z.object({ kind: z.literal(LINT_FINDING.FEATURE_WITHOUT_EVIDENCE), feature: z.string(), remedy: OpenDeclarationSchema.nullable() }).strict(),
	z.object({ kind: z.literal(LINT_FINDING.UNTESTED_CONCERN), domain: DomainKeySchema }).strict(),
]);
export type TLintFinding = z.infer<typeof LintFindingSchema>;

/** What fixes each kind of finding. */
export const LINT_FINDING_FIX: Record<TLintFinding["kind"], string> = {
	[LINT_FINDING.UNSUPPLIED_STEP]: "declare the step that produces the domain",
	[LINT_FINDING.UNREACHABLE_DOMAIN]: "declare a step that consumes or produces the domain, or remove it",
	[LINT_FINDING.UNPRODUCED_DOMAIN]: "declare the step that produces the domain",
	[LINT_FINDING.IMPURE_PROOF]: "rewrite the proof to read, and move what the line changes into the waypoint's wayfare",
	[LINT_FINDING.UNREAD_PARAMETERS]: "read a parameter in the proof, so the proof holds for the arguments of its own call alone",
	[LINT_FINDING.OWN_WAYFARE_PROOF]: "prove the waypoint by what the instance holds, such as a record or a file, which a proof reads before the wayfare has run",
	[LINT_FINDING.UNREACHED_WAYPOINT]: "state the waypoint's outcome in the line, with its arguments as variables where they vary",
	[LINT_FINDING.UNESTABLISHED_WAYPOINT]: "state a wayfare that makes the waypoint hold, or a feature that establishes it",
	[LINT_FINDING.UNUSED_WAYPOINT]: "use the waypoint in a feature, or remove it",
	[LINT_FINDING.UNUSED_STEP]: "state the step in a feature or a waypoint, or remove it",
	[LINT_FINDING.FEATURE_WITHOUT_EVIDENCE]: "run the feature, so its verdict is recorded",
	[LINT_FINDING.UNTESTED_CONCERN]: "state a feature that writes a record of the type",
};

/** An `impure-proof` finding as one line: the waypoint and the line of its proof that isn't a read. */
export const impureProofSaid = (waypoint: string, line: string): string => `${LINT_FINDING.IMPURE_PROOF} ${waypoint} runs ${line}`;

/** A finding as one line: its kind, then the step, domain, waypoint or feature it names. */
export function lintFindingLine(finding: TLintFinding): string {
	if (finding.kind === LINT_FINDING.UNSUPPLIED_STEP) return `${finding.kind} ${finding.stepperName}.${finding.stepName} consumes ${finding.inputDomain}`;
	if (finding.kind === LINT_FINDING.IMPURE_PROOF) return impureProofSaid(finding.waypoint, finding.line);
	if (finding.kind === LINT_FINDING.UNREAD_PARAMETERS) return `${finding.kind} ${finding.waypoint} doesn't read ${finding.parameters.join(", ")}`;
	if (finding.kind === LINT_FINDING.OWN_WAYFARE_PROOF) return `${finding.kind} ${finding.waypoint} reads ${finding.bound.join(", ")}`;
	if (finding.kind === LINT_FINDING.UNREACHED_WAYPOINT) return `${finding.kind} ${finding.feature} ensures ${finding.line}`;
	if (finding.kind === LINT_FINDING.UNESTABLISHED_WAYPOINT) return `${finding.kind} ${finding.waypoint} used by ${finding.usedBy.join(", ")}`;
	if (finding.kind === LINT_FINDING.UNUSED_WAYPOINT) return `${finding.kind} ${finding.waypoint}`;
	if (finding.kind === LINT_FINDING.UNUSED_STEP) return `${finding.kind} ${finding.stepperName}: ${finding.steps.map(({ stepName }) => stepName).join(", ")}`;
	if (finding.kind === LINT_FINDING.FEATURE_WITHOUT_EVIDENCE) return `${finding.kind} ${finding.feature}`;
	return `${finding.kind} ${finding.domain}`;
}

/** The unification: the snapshot, the waypoints, the watched statements, the features of this actuality, the lint findings of the step
 *  graph and of the chain of features and waypoints, the ways the chain is incomplete, the runs of the suite whose store the actuality
 *  reads, each config's features and waypoints with the cause of each feature's run or skip, and its criteria: each requirement, each test
 *  case it lists and each goal, with its verdict (C7); and the types whose records are test requirements, each a subclass of
 *  earl:TestRequirement. */
export const UnificationSchema = z
	.object({
		...snapshot,
		waypoints: z.array(WaypointEntrySchema),
		watched: z.array(WatchedStatementSchema),
		features: z.array(FeatureEntrySchema),
		findings: z.array(LintFindingSchema),
		suite: SuiteRunsSchema,
		criteria: z.array(CriterionSchema),
		requirementClasses: z.array(z.string().min(1)),
		/** The requirements that conform to no test, which are no criteria, counted by their type and their actionStatus. */
		unjudged: z.array(UnjudgedSchema),
		/** The features of the suite in the order a review follows, with the concerns and records that connect them; none under `as of`. */
		wholeFeature: WholeFeatureSchema,
		/** The window of time whose facts resolve the goals, where the read states one. The waypoints, the watched statements and the criteria are as they are now. */
		window: TimeWindowSchema.optional(),
	})
	.strict();
export type TUnification = z.infer<typeof UnificationSchema>;
/** The unification as a reader reads it from the products of the step that shows them. */
export const ShownUnificationSchema = shownIn(UnificationSchema);

export const goalDomainDefinitions: TDomainDefinition[] = [
	declareDomain({ selectors: [DOMAIN_PLAN_ID], schema: NameSchema, description: "The id of a plan toward a goal. Each advance of the plan refers to the plan by this id." }),
	declareDomain({
		selectors: [DOMAIN_GOAL_RESOLUTION],
		schema: GoalResolutionSchema,
		description: "A goal's verdict over the producer rules, the facts that prove it, the plans that would prove it, and the statements of a failed proof.",
	}),
	declareDomain({
		selectors: [DOMAIN_UNIFICATION],
		schema: UnificationSchema,
		description: "The steps the caller may call next, each with whether its inputs hold, the resolution of each goal, and the step graph's lint findings.",
		ui: { component: "shu-unification", summary: "Unification", inspects: "The steps the caller may call next, the waypoints they reach and the verdict of each goal" },
	}),
	declareDomain({ selectors: [DOMAIN_PLAN_PROGRESS], schema: PlanProgressSchema, description: "A plan toward a goal, which calls one of its steps per advance." }),
];
