/**
 * Goals as proofs over producer rules. The registry derives the rules from the steps' signatures, the engine proves each goal
 * within its depth limit and ancestor check, and a proof that holds is read back as a plan: the steps it leaves to call. A
 * proof reads the facts through its reader, once for every goal it proves. The unification and the step graph's lint read the
 * same rules. A plan holds between its calls as facts of its own graph: its goal, the principal that began it, and the facts
 * its calls asserted. Its plan is proved again at each call, from the facts that hold then.
 */
import { fieldRefusal, REMEDY } from "@haibun/core/lib/domains/refusal-terms.js";
import { refusedResult } from "@haibun/core/lib/rpc-wire.js";
import type { AStepper, TFeatureStep } from "@haibun/core/lib/steps/domains/stepper.js";
import { impureProofLines, impureProofs } from "./proof-reads.js";
import { declaredLineLink } from "@haibun/core/lib/actuality/pipelines/waypoint-cycles.js";
import type { TRegisteredDomain } from "@haibun/core/lib/domains/resources.js";
import { nextSeqPath, proveStep, type DispatchContext } from "@haibun/core/lib/actuality/pipelines/step-dispatch.js";
import { validatedFeatureStep } from "@haibun/core/lib/steps/pipelines/call-step.js";
import { literalTerm, renderStepLine } from "@haibun/core/lib/steps/derivations/named-vars.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { VERDICT, type TActionResult, type TStepResult } from "@haibun/core/lib/domains/protocol.js";
import { actionNotOK, actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { itemAt, valueAt } from "@haibun/core/lib/domains/item-at.js";
import { AccessQuery, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { watchedQueries } from "@haibun/core/lib/actuality/pipelines/waypoint-queries.js";
import { readSuiteRuns } from "@haibun/core/lib/records/pipelines/suite-runs.js";
import { readStatingCalls, type TTaskStatesPorts } from "@haibun/core/lib/records/pipelines/task-states.js";
import { TestRequirements } from "./requirements.js";
import { criteriaLinks } from "@haibun/core/lib/records/pipelines/criteria-links.js";
import { criteriaOf } from "@haibun/core/lib/records/derivations/criteria.js";
import { inCall, readCeiling } from "@haibun/core/lib/domains/capability-context.js";
import { DOMAIN_DOMAIN_KEY } from "@haibun/core/lib/domains/domains.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { ACTUALITY_FIELD, SEQ_PATH_FIELD, actualityFeatureOf, factIdOf, producingStepRecord, stepRecordOf } from "@haibun/core/lib/actuality/domains/seq-path.js";
import {
	UnificationSchema,
	PlanProgressSchema,
	GoalResolutionSchema,
	PLAN_STATUS,
	providesWaypoints,
	type TGoalResolution,
	type TLintFinding,
} from "@haibun/core/lib/domains/goal-resolution.js";
import {
	compositeRanges,
	forwardOf,
	goalDomains,
	goalFactsOf,
	lackingProducers,
	planOf,
	stepGraph,
	stepSignatures,
	suppliesOf,
	unmetReason,
	type THeld,
	type TVerdictOf,
} from "../derivations/goals.js";
import { goalFacts, goalProofsOf, type TGoalFacts } from "../derivations/goal-rules.js";
import { lintFacts, lintFindingsOf } from "../derivations/lint-rules.js";
import { RULE_SET } from "../domains/reasoning.js";
import { derivedOf, heldDerivations, type THeldDerivations } from "./held-derivations.js";
import type { TGoalProof } from "../domains/logic.js";
import type { TReasoner } from "../ports.js";
import { NO_WHOLE_FEATURE, WholeFeatureReads } from "./whole-feature.js";
import { HeldReads, type TFactsRead } from "./held.js";
import { forwardFrom, reachedFrom } from "./reachable.js";
import { LogicStore } from "./reads.js";
import { PLAN_FIELD, PLAN_LABEL, PlanRecordSchema, type TPlanRecord } from "../domains/plan.js";

/** What a goal's proof reads: the context whose steps and domains state the rules and whose store holds the facts, the reasoner,
 *  what the caller holds, and the name of the logic engine's stepper, whose steps a proof calls. */
export type TGoalScope = { ctx: DispatchContext; reasoner: TReasoner; held: string | string[] | undefined; verdictOf: TVerdictOf; stepper: string };

/** Returns each goal's proof over the producer rules `facts` state: its fact, its plans and its gap. */
export const goalProofs = async (reasoner: TReasoner, facts: TGoalFacts, held?: THeldDerivations): Promise<TGoalProof[]> =>
	goalProofsOf(await derivedOf(reasoner, [RULE_SET.goals], RULE_SET.goalsQuery, goalFacts(facts), "a proof of goals", held), facts.goals);

const storeOf = ({ ctx }: TGoalScope): IQuadStore => ctx.world.shared.getStore();

/** Proves each goal from what the caller holds, `from`, and returns its resolution. */
async function resolutions(scope: TGoalScope, goals: readonly string[], from: THeld): Promise<TGoalResolution[]> {
	const { steppers, world } = scope.ctx;
	const signatures = stepSignatures(steppers);
	const byMethod = new Map(signatures.map((one) => [one.method, one]));
	const byDomain = Map.groupBy(from.facts, (fact) => fact.domain);
	const supplies = suppliesOf(from, world.domains);
	const proofs = await goalProofs(scope.reasoner, goalFactsOf(signatures, world.domains, scope.verdictOf, supplies.keys(), goals), heldDerivations(scope.ctx.registry));
	return proofs.map((proof) => {
		const plans = proof.plans.map((plan) => planOf(plan, byMethod, supplies));
		const verdict = proof.held ? VERDICT.proved : VERDICT.unknown;
		const unplanned = !proof.held && plans.length === 0;
		const unmetChain = unplanned ? proof.unmet.map((node) => ("do" in node ? node.domain : node.unmet)) : [];
		const lacking = lackingProducers(signatures, unmetChain.at(-1), scope.verdictOf);
		const unmet = unplanned ? { unmet: unmetReason(proof, lacking), unmetChain, ...(lacking.length === 0 ? {} : { lacking }) } : {};
		const supply = proof.held ? valueAt(supplies, proof.goal, "what supplies a goal the engine holds") : undefined;
		const factIds = (byDomain.get(proof.goal) ?? []).map((fact) => fact.id);
		return GoalResolutionSchema.parse({ goal: proof.goal, verdict, factIds, ...(supply?.kind === "record" ? { record: supply.record } : {}), plans, ...unmet });
	});
}

/** Why a goal doesn't hold, as its resolution states it: the goal it couldn't prove, or a plan without a step to take. */
const unmetOf = ({ goal, unmet }: TGoalResolution): string => (unmet === undefined ? `its plan for ${goal} has no step to take` : unmet);

/** Proves a goal from what its caller holds now. */
const resolutionOf = async (scope: TGoalScope, goal: string): Promise<TGoalResolution> => itemAt(await resolutions(scope, [goal], await new HeldReads(scope.ctx.world).by({})), 0);

/** Proves a step of a plan under the step that calls it, through the path every surface proves a step by, with the input its
 *  declaration validates. Returns its result and the id of its products' fact. */
async function proveUnder(ctx: DispatchContext, parent: TFeatureStep, method: string, input: Record<string, unknown>): Promise<{ result: TStepResult; fact: string }> {
	const { world } = ctx;
	const tool = ctx.registry.named(method);
	const seqPath = nextSeqPath(world, parent.seqPath);
	const result = await proveStep(ctx, { ...validatedFeatureStep(tool, input, seqPath, world, ctx.steppers), isSubStep: true });
	return { result, fact: factIdOf({ [ACTUALITY_FIELD]: actualityFeatureOf(world.tag), path: seqPath }) };
}

/** Proves a goal under the step `pattern` states. A proved goal returns its proof as statements in proof order: the line that
 *  asserted its fact, then the goal's statement. A goal proved by a record the caller holds states the record. A goal without either or a plan is unknown, and its first unproved sub-goal is
 *  proved under the step, so the sub-goal's record states why. */
export async function resolved(scope: TGoalScope, parent: TFeatureStep, goal: string, pattern: string): Promise<TActionResult> {
	const resolution = await resolutionOf(scope, goal);
	if (resolution.unmet !== undefined) {
		const unmet = resolution.unmetChain?.at(-1);
		if (unmet !== undefined && unmet !== goal) await proveUnder(scope.ctx, parent, stepMethodName(scope.stepper, "resolve"), { goal: unmet });
		return actionNotOK(`\`${parent.in}\` isn't proved: ${unmetOf(resolution)}`);
	}
	const [fact] = resolution.factIds;
	if (fact === undefined) return actionOKWithProducts(resolution);
	const record = producingStepRecord(fact);
	const [stated] = await new LogicStore(storeOf(scope)).reader().facts({ subject: record, predicate: SEQ_PATH_FIELD.stepText, namedGraph: SEQ_PATH_LABEL });
	const line = stated?.object;
	if (typeof line !== "string")
		throw new Error(
			`The fact ${fact} that proves \`${parent.in}\` refers to the record ${record}, which the store doesn't have with its line. Run the line that produced the fact again.`,
		);
	return actionOKWithProducts({ ...resolution, statements: [line, renderStepLine(pattern, { goal: literalTerm(goal, DOMAIN_DOMAIN_KEY) }, [])] });
}

/** The result of a plan whose step `result` states didn't hold: that step's own result, stated of the plan's line, which is unknown, since another plan may reach the goal. */
const stoppedAt = (parent: TFeatureStep, result: TStepResult & { ok: false }): TActionResult => ({
	...result,
	verdict: VERDICT.unknown,
	errorMessage: `\`${parent.in}\` stopped at \`${result.in}\`, which failed: ${result.errorMessage}`,
});

/** The refusal of the line `line`, which ensures `goal`, where the steps of its plan take the values `needs` names. */
export const planTakesRefusal = (line: string, goal: string, needs: readonly string[]): string =>
	`\`${line}\` needs the caller to supply ${needs.join(", ")}, which the steps of its plan take. Supply each through \`plan "${goal}"\`.`;

/** Proves a goal, and where only its plan would prove it, proves each step of its first plan under the step and the goal again. */
export async function ensured(scope: TGoalScope, parent: TFeatureStep, goal: string): Promise<TActionResult> {
	const resolution = await resolutionOf(scope, goal);
	if (resolution.verdict === VERDICT.proved) return actionOKWithProducts(resolution);
	const [plan] = resolution.plans;
	if (plan === undefined) return actionNotOK(`\`${parent.in}\` doesn't hold: ${unmetOf(resolution)}`);
	const needs = plan.steps.flatMap(({ stepperName, stepName }) => scope.ctx.registry.named(stepMethodName(stepperName, stepName)).descriptor.inputSchema.required);
	if (needs.length > 0) return actionNotOK(planTakesRefusal(parent.in, goal, needs), { remedy: { do: REMEDY.call, step: stepMethodName(scope.stepper, "plan") } });
	for (const step of plan.steps) {
		const { result } = await proveUnder(scope.ctx, parent, stepMethodName(step.stepperName, step.stepName), {});
		if (!result.ok) return stoppedAt(parent, result);
	}
	const again = await resolutionOf(scope, goal);
	if (again.verdict === VERDICT.proved) return actionOKWithProducts(again);
	return actionNotOK(`The steps of the plan for \`${parent.in}\` passed, but there is still no fact of ${goal}. Declare ${goal} as the products of the plan's last step.`);
}

/** Writes a plan's record in place of the record it held, at the read level of its caller, so its owner reads it back. The
 *  record states the time of its write. */
async function writePlan(scope: TGoalScope, plan: string, { goal, owner, factIds }: TPlanRecord): Promise<void> {
	const store = storeOf(scope);
	const generatedAtTime = new Date(scope.ctx.world.clock.now()).toISOString();
	await store.remove({ label: PLAN_LABEL, id: plan });
	await new LogicStore(store).writeFacts(
		plan,
		PLAN_LABEL,
		{ [PLAN_FIELD.goal]: goal, [PLAN_FIELD.factIds]: factIds, [PLAN_FIELD.owner]: owner, [PLAN_FIELD.generatedAtTime]: generatedAtTime },
		readCeiling(),
	);
}

/** Reads a plan's record. Refuses a plan the store doesn't hold. */
async function readPlan(store: IQuadStore, plan: string): Promise<TPlanRecord> {
	const held = await store.readRecord({ label: PLAN_LABEL, schema: PlanRecordSchema }, plan, AccessQuery.all);
	if (held === undefined) throw new Error(`The store has no plan ${plan}. Begin a plan with \`plan\` and its goal, and advance the plan it returns.`);
	return held;
}

/** A plan's products: the step its next advance calls and the parameters that step takes, from its goal's plan as it holds now. */
async function planProducts(scope: TGoalScope, line: string, plan: string, goal: string, factIds: string[]): Promise<TActionResult> {
	const resolution = await resolutionOf(scope, goal);
	const next = resolution.verdict === VERDICT.proved ? undefined : resolution.plans[0]?.steps[0];
	if (resolution.verdict === VERDICT.unknown && next === undefined) return actionNotOK(`no plan was found for \`${line}\` that reaches ${goal}: ${unmetOf(resolution)}`);
	if (next === undefined) return actionOKWithProducts(PlanProgressSchema.parse({ plan, goal, status: PLAN_STATUS.ended, needs: [], factIds }));
	const method = stepMethodName(next.stepperName, next.stepName);
	const needs = [...scope.ctx.registry.named(method).paramDomainKeys.keys()];
	return actionOKWithProducts(PlanProgressSchema.parse({ plan, goal, status: PLAN_STATUS.running, next: method, needs, factIds }));
}

/** Begins a plan toward a goal that isn't proved, under the principal that begins it, named by the record of the step. */
export async function planBegun(scope: TGoalScope, parent: TFeatureStep, goal: string): Promise<TActionResult> {
	if ((await resolutionOf(scope, goal)).verdict === VERDICT.proved)
		return actionNotOK(`\`${parent.in}\` doesn't need a plan because ${goal} already holds. Read it with \`resolve "${goal}"\`.`);
	const plan = stepRecordOf(scope.ctx.world.tag, parent.seqPath);
	const owner = inCall()?.principal;
	await writePlan(scope, plan, { goal, factIds: [], ...(owner === undefined ? {} : { owner }) });
	return await planProducts(scope, parent.in, plan, goal, []);
}

/** Proves the next step of a plan, as it holds now, under the step with the values given, and holds the fact it asserted.
 *  Refuses a caller other than the principal that began the plan. */
export async function planAdvanced(scope: TGoalScope, parent: TFeatureStep, plan: string, args: Record<string, unknown>): Promise<TActionResult> {
	const store = storeOf(scope);
	const held = await readPlan(store, plan);
	if (held.owner !== inCall()?.principal) {
		const began = held.owner === undefined ? "a caller without a principal" : held.owner;
		return actionNotOK(
			`\`${parent.in}\` tries to advance a plan that ${began} began, and only the caller that began a plan may advance it. Begin a plan of your own with \`plan "${held.goal}"\`.`,
		);
	}
	const resolution = await resolutionOf(scope, held.goal);
	const next = resolution.plans[0]?.steps[0];
	if (resolution.verdict !== VERDICT.unknown || next === undefined) return await planProducts(scope, parent.in, plan, held.goal, held.factIds);
	const { result, fact } = await proveUnder(scope.ctx, parent, stepMethodName(next.stepperName, next.stepName), args);
	if (!result.ok) return stoppedAt(parent, result);
	const factIds = [...held.factIds, fact];
	await writePlan(scope, plan, { ...held, factIds });
	return await planProducts(scope, parent.in, plan, held.goal, factIds);
}

/** The issue of a read of the unification that states both a step and a window of time. */
export const WINDOW_AS_OF = "as of a step reads the facts that held at that step, and a window reads those written within a time, so state one of the two";

/** The steps on offer and the resolution of each goal a step returns, from what the caller holds, at `asOf` or within `window` where one is stated. A
 *  fact whose id doesn't name a step holds at every step. */
async function snapshotOf(scope: TGoalScope, read: TFactsRead) {
	const { steppers, world } = scope.ctx;
	const { window } = read;
	const held = await new HeldReads(world).by(read);
	const signatures = stepSignatures(steppers);
	const from = forwardFrom(scope, held);
	const { ready } = await reachedFrom(scope.reasoner, from, heldDerivations(scope.ctx.registry));
	const goalsOf = (await resolutions(scope, goalDomains(signatures, world.domains), held)).map((resolution) => {
		const domain = world.domains[resolution.goal];
		const description = domain?.description ?? domain?.schema.description;
		if (description === undefined)
			throw new Error(`The goal ${resolution.goal} has no description. Describe its schema with .describe("…"), or set description on its domain definition.`);
		return { domain: resolution.goal, description, resolution };
	});
	return {
		forward: forwardOf(signatures, ready, scope.verdictOf),
		goals: goalsOf,
		satisfiedDomains: from.held.toSorted(),
		satisfiedFacts: Object.fromEntries([...Map.groupBy(held.facts, (fact) => fact.domain)].map(([domain, facts]) => [domain, facts.map((fact) => fact.id)])),
		composites: compositeRanges(world.domains),
		[ACTUALITY_FIELD]: actualityFeatureOf(world.tag),
		...(window === undefined ? {} : { window }),
	};
}

/** The unification over the facts that held at `asOf`, or in `window`, where one is stated, with each stepper's waypoints, the features of this actuality, the
 *  chain lint's findings and its criteria (C7) where it isn't: each requirement the reasoner derives a verdict for (requirementVerdicts),
 *  each waypoint, watched statement and feature of a suite's config as a test case, each test case a requirement names, and each goal; and the whole feature of the suite. Under
 *  `as of`, the criteria are the goals alone and no whole feature is read. A window narrows the goals' facts alone. A read that states both is refused, and a refused read of the suite's runs or of the
 *  criteria refuses the unification. */
export async function unificationAt(scope: TGoalScope, parent: TFeatureStep, facts: TFactsRead, taskStates: TTaskStatesPorts): Promise<TActionResult> {
	const { asOf, window } = facts;
	if (asOf !== undefined && window !== undefined) return refusedResult(fieldRefusal("window", WINDOW_AS_OF));
	const waypointers = asOf === undefined ? scope.ctx.steppers.filter(providesWaypoints) : [];
	const entries = (await Promise.all(waypointers.map((stepper) => stepper.waypointEntries(parent)))).flat();
	const suite = await readSuiteRuns(taskStates);
	if ("refused" in suite) return refusedResult(suite);
	const watched = asOf === undefined ? await watchedQueries(storeOf(scope)) : [];
	const read =
		asOf === undefined
			? await new TestRequirements(scope.reasoner, heldDerivations(scope.ctx.registry)).requirementVerdicts(taskStates, scope.ctx.world.runtime.records)
			: { types: [], requirements: [], tests: [], unjudged: [] };
	if ("refused" in read) return refusedResult(read);
	const watchedStatements = watched.map(({ address, name, statement, evaluatedBy, verdict }) => ({
		standingQuery: address,
		name,
		statement: statement.line,
		evaluatedBy,
		verdict: verdict === null ? null : verdict.verdict,
		cause: verdict === null || verdict.verdict === VERDICT.proved ? null : verdict.cause,
	}));
	const features = (await Promise.all(waypointers.map((stepper) => stepper.featureEntries()))).flat();
	const linted = await lintFindings(scope.reasoner, scope.ctx.steppers, scope.ctx.world.domains, heldDerivations(scope.ctx.registry));
	const impure = impureProofs(impureProofLines(waypointers), declaredLineLink(scope.ctx.world));
	const reads = new WholeFeatureReads(scope.reasoner, taskStates, scope.ctx.world.domains, heldDerivations(scope.ctx.registry));
	const joined = asOf === undefined ? await reads.of(suite.features) : NO_WHOLE_FEATURE;
	if ("refused" in joined) return refusedResult(joined);
	const findings = [...linted, ...impure, ...waypointers.flatMap((stepper) => stepper.chainFindings(features)), ...joined.findings];
	const snapshot = await snapshotOf(scope, facts);
	const stating = [...read.tests.flatMap(({ latest }) => latest?.generatedBy ?? []), ...watched.flatMap(({ evaluatedBy }) => evaluatedBy ?? [])];
	const calls = await readStatingCalls(taskStates, stating);
	if ("refused" in calls) return refusedResult(calls);
	const sources = { waypoints: entries, watched: watchedStatements, features: suite.features, calls };
	const criteria = criteriaOf(sources, read, criteriaLinks(scope.ctx.world));
	const requirementClasses = [...read.types];
	return actionOKWithProducts(
		UnificationSchema.parse({
			...snapshot,
			waypoints: entries,
			watched: watchedStatements,
			features,
			findings,
			suite,
			criteria,
			requirementClasses,
			unjudged: [...read.unjudged],
			wholeFeature: joined.whole,
		}),
	);
}

/** The step graph's lint findings, as the reasoner derives them from the steps' signatures and the domains. */
export const lintFindings = async (
	reasoner: TReasoner,
	steppers: readonly AStepper[],
	domains: Record<string, TRegisteredDomain>,
	held?: THeldDerivations,
): Promise<TLintFinding[]> =>
	lintFindingsOf(await derivedOf(reasoner, [RULE_SET.lint], RULE_SET.lintQuery, lintFacts(stepGraph(stepSignatures(steppers), domains)), "the step graph's lint", held));
