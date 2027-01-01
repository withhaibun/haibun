/**
 * A call's dispatch: authorization, the beforeStep and afterStep cycles, the call's lifecycle events as moves of the
 * actuality machine, its record, its facts and its result. Every surface proves a step through `proveStep`, and the logic
 * engine's prover dispatches each call and each node of the proof here.
 */
import { declaredPathOf } from "./waypoint-cycles.js";
import { claimAssertions, writeEachEarlAssertions } from "../../records/pipelines/earl-assertions.js";
import type { AStepper, TStepperStep, TFeatureStep, TBeforeStep, TAfterStep, TAfterStepResult } from "../../steps/domains/stepper.js";
import { proverOf, type TWorld } from "../domains/world.js";
import { recordTime } from "../domains/record-time.js";
import { HEADINGS, type TActionResult, type TStepResult, type TSeqPath } from "../../domains/protocol.js";
import { performingPrincipal } from "../../pipelines/principal.js";
import { TRACE_SEQ_PATH, Timer, FEATURE_START, SCENARIO_START, SUBSTEP_LEVEL, STATUS, RECORDED_STATUS, verdictOf, VERDICT, type TStepEnd } from "../../domains/protocol.js";
import { streamContext } from "../../transport/domains/step-stream-context.js";
import { actionNotOK, operatorHosts } from "../../domains/util.js";
import { isRead, leavesRecord, namesRecord, outlivesFeature } from "../../domains/actions.js";
import { leavesNamedFiles } from "../../steps/domains/host-files.js";
import type { TNamedRecord } from "../../domains/readable.js";
import { normalizeDomainKey } from "../../domains/domains.js";
import { assertFacts, type TProduct } from "../../records/pipelines/facts.js";
import { runEngineWrite } from "../../records/domains/engine-writes.js";
import { entailmentRecorded } from "../../records/derivations/claim.js";
import { refuseUnstated } from "../../steps/derivations/qualifier-refusal.js";
import { doStepperCycle } from "../../steps/pipelines/stepper-cycles.js";
import { runAsWork } from "../../domains/event-loop.js";
import {
	attributedAgentOf,
	callConfinement,
	callLevelOf,
	callStates,
	inCall,
	nestedOf,
	readingAsStated,
	readingAt,
	recordingTheCall,
	returnedLevel,
	runAsInstance,
	runAsTaken,
	runInCall,
	runWritingAt,
	type TCallContext,
} from "../../domains/capability-context.js";
import { EARL_ASSERTION_LEVELS } from "../../domains/earl.js";
import { lapseOf } from "../../domains/session-authority.js";
import { authorityRefusal, CausedRefusal, PROVE_KEY, RefusedCall, REMEDY } from "../../transport/domains/rpc-wire.js";
import { REFUSAL_CAUSE } from "../../domains/refusal-terms.js";
import { recordOf } from "../../records/pipelines/record-reads.js";
import { Access, AccessQuery, LinkRelations, moreRestricted, NOTE_LABEL, readMoreWidely, SEQ_PATH_LABEL, type AccessLevel } from "../../domains/resources.js";
import { SEQ_PATH_EDGE, actualityFeatureOf, formatRecordName, type TRecordName } from "../domains/seq-path.js";
import { listedStatement, runRegistry, type StepRegistry } from "../../steps/pipelines/step-registry.js";
import type { TList } from "../../domains/lists.js";
import type { TStepLevel } from "../machines/step-levels.js";
import { stepMethodName, hostScopedMethodName } from "../../steps/domains/step-method.js";
import { StepArguments } from "../../steps/pipelines/populate-action-args.js";
import { authorizeToolCapability } from "../../steps/pipelines/gate.js";
import { grantedCall } from "../../steps/pipelines/granted-call.js";
import { augmentViewHypermedia, isViewOnlyDomain, productsRetained } from "../../steps/derivations/step-hypermedia.js";
import { RESULTS_READ_IN_FULL, afterStepOutcome, endedProducts, foldStep, retainedProducts, stepResultOf } from "../derivations/step-results.js";
import {
	asRecorded,
	authorizationOf,
	endRecord,
	heldUntil,
	recordedResult,
	resultText,
	returnedValues,
	startRecord,
	viewShown,
	type TStepAuthorization,
	type TStepCall,
	type TStepEnded,
	type TStepRan,
	type TStepRecord,
} from "../derivations/step-records.js";
import { stepEndEvent, stepStartEvent } from "../derivations/lifecycle-events.js";
import { statedSecrets } from "../../steps/derivations/stated-secrets.js";
import { obscuredText } from "../../steps/derivations/obscured.js";
import { moveActuality, recordedAs, recordLevel, valueLevels } from "./move-actuality.js";
import { contractProducts, stepWrites } from "../../steps/domains/contract.js";

/** Where a step is proved and its calls dispatched: actuality's registry, its world and its steppers. The record of the call
 *  in progress (`inCall`) holds the call's authority, so a dispatch context doesn't hold it. */
export type DispatchContext = { registry: StepRegistry; world: TWorld; steppers: AStepper[] };

/** The view a step's end states it showed, where it showed one. */
const shown = (showed: string | undefined): { showed?: string } => (showed === undefined ? {} : { showed });

/**
 * Returns the next path under a parent step.
 *
 * nextSeqPath allocates the path from a count held per parent. A search of a feature's results would read every result on
 * every step. Actuality can service requests for weeks, so the number of results grows for weeks. nextSeqPath returns in
 * constant time. world.runtime.seqPaths holds one entry for each parent, and a call's entries go once it ends
 * (`releaseSeqPaths`).
 *
 * The count only advances, so a path is never allocated twice. An allocation that a step doesn't use leaves a gap in the
 * numbering. Readers read the numbering only for order and identity. A gap preserves both.
 */
export function nextSeqPath(world: TWorld, parent: TSeqPath): TSeqPath {
	const held = world.runtime.seqPaths;
	const key = parent.join(".");
	const taken = held.get(key);
	const index = taken === undefined ? 1 : taken + 1;
	held.set(key, index);
	return [...parent, index];
}

/**
 * Releases the counts of the paths under `root`, the seqPath of a call that ended. A call doesn't allocate a path under
 * its seqPath after it ends, and the counts otherwise hold one entry for each parent of every call for as long as
 * actuality runs, so the counts hold the parents of the calls in progress and of the features' own steps.
 */
export function releaseSeqPaths(world: TWorld, root: TSeqPath): void {
	const key = root.join(".");
	for (const held of world.runtime.seqPaths.keys()) if (held === key || held.startsWith(`${key}.`)) world.runtime.seqPaths.delete(held);
}

/**
 * Proves a call's step at the path this host allocated for it. The count under the path starts when the call starts, and
 * the counts under the path are released once the call ends.
 */
export async function proveClaimed(ctx: DispatchContext, featureStep: TFeatureStep): Promise<TStepResult> {
	ctx.world.runtime.seqPaths.set(featureStep.seqPath.join("."), 0);
	try {
		return await proveStep(ctx, featureStep);
	} finally {
		releaseSeqPaths(ctx.world, featureStep.seqPath);
	}
}

/** The dispatch context of a stepper's own call: actuality's registry, its world and its steppers, under the caller's capability. */
export const stepperContext = (world: TWorld, steppers: AStepper[]): DispatchContext => ({ registry: runRegistry(world), world, steppers });

/** Proves the statements a step states, in order, as one proof of the logic engine under the step's record. */
export const proveStatements = (ctx: DispatchContext, parent: TFeatureStep, statements: TFeatureStep[], targetHostId?: number): Promise<TActionResult> =>
	proverOf(ctx.world).proveStatements(ctx, parent, statements, targetHostId);

/** Proves a statement that ends with a read of a list, and returns the list as its combinators make it, or the statement's
 *  failure, which is a refusal where the statement doesn't end with a read of a list. */
export async function provedList(ctx: DispatchContext, parent: TFeatureStep, statement: readonly TFeatureStep[]): Promise<{ list: TList } | { failure: TActionResult }> {
	let read: TList | undefined;
	const listed = listedStatement(ctx.world, statement, [{ listing: (list) => ((read = list), list) }]);
	if ("refused" in listed) return { failure: actionNotOK(listed.refused) };
	const proved = await proveStatements(ctx, parent, listed);
	if (!proved.ok) return { failure: proved };
	if (read === undefined) return { failure: actionNotOK("the statement didn't return a list. Use a step that returns a list here, such as show steps.") };
	return { list: read };
}

/** What a node of a proof performs in place of a step's action: the proof of its statements, which its caller resolves. */
type TPerform = () => Promise<TActionResult>;

/** Proves a step: a feature's line, a statement a step states, or a call a transport carries. Every surface calls it. */
export const proveStep = (ctx: DispatchContext, featureStep: TFeatureStep): Promise<TStepResult> => proverOf(ctx.world).prove(ctx, featureStep);

/** Returns the method of the step that `featureStep` calls, on the host it names. */
function calledMethod({ action, targetHostId }: TFeatureStep): string {
	const method = stepMethodName(action.stepperName, action.actionName);
	return targetHostId === undefined ? method : hostScopedMethodName(targetHostId, method);
}

/**
 * Dispatches one call of a proof. It applies capability authorization, the beforeStep and afterStep cycles, event logging
 * and result tracking. A built-in's call performs the step's action. A node of a proof, such as a negation or a waypoint,
 * performs `perform`, whose result is the node's verdict.
 */
export async function dispatchStep(ctx: DispatchContext, featureStep: TFeatureStep, perform?: TPerform): Promise<TStepResult> {
	const granted = ctx.registry.get(calledMethod(featureStep));
	try {
		const call = granted === undefined ? inCall() : await grantedCall(ctx.world, featureStep, granted.descriptor);
		const run = () => dispatched(ctx, featureStep, perform);
		return await (call === undefined ? run() : runInCall(call, run));
	} finally {
		ctx.world.runtime.stepLevels.end(featureStep.seqPath);
	}
}

/** Returns the levels of the values `featureStep` reads. `level` is the one its record and its events state: the level its call reads at, or, where that is more confidential, the level of the values the statement
 *  above it binds, of those its terms name, which it reads as its author does, and of those another instance sent with its call. `readAt` is that level where it reads any of the last two, and what it writes
 *  and states no level for is read by no more readers. `quotedAt` is the level of those of the values that its result may quote. `node` states whether the step proves its statements as steps of their own. */
// C-DECISION: a step that names such a value is recorded at the value's level whether or not its result quotes the value, since its start is written before it reads one and a result can quote any argument.
async function levelOfValues(world: TWorld, featureStep: TFeatureStep, node: boolean): Promise<{ level: AccessLevel; readAt: AccessLevel | undefined; quotedAt: AccessLevel }> {
	const call = inCall();
	const sent = call?.argumentsAt;
	const { bound } = featureStep;
	const readsNames = new StepArguments(world, featureStep).readsNames(node);
	const read = [
		valueLevels(),
		...(bound === undefined ? [] : [bound]),
		...(sent === undefined ? [] : [{ readAt: sent, quotedAt: sent }]),
		...(readsNames ? [await runInCall(nestedOf(call), () => readingAsStated(async () => valueLevels()))] : []),
	];
	const level = read.map(({ readAt }) => readAt).reduce(moreRestricted);
	return { level, readAt: readsNames || sent !== undefined ? level : undefined, quotedAt: read.map(({ quotedAt }) => quotedAt).reduce(moreRestricted) };
}

/** Writes what the step in progress states of the values it read at `narrowed`, where they are more confidential than its call's level: at that level, and reading as the step's author does, since the call doesn't read
 *  the records it links. */
const atLevel = <T>(narrowed: AccessLevel | undefined, write: () => Promise<T>): Promise<T> =>
	narrowed === undefined ? write() : readingAsStated(() => runWritingAt(narrowed, write));

/** Dispatches `dispatchStep`'s call while its level is held. */
async function dispatched(ctx: DispatchContext, featureStep: TFeatureStep, perform: TPerform | undefined): Promise<TStepResult> {
	const { registry, world, steppers } = ctx;
	const call = inCall();
	const { action } = featureStep;
	const start = Timer.since();

	// A read made into a running instance returns its result without a record. Reading actuality isn't an act of
	// actuality. A page that follows actuality sends a read on every announcement. Each such read recorded as a step would
	// write a record, announce it to every page and keep a result in this process for as long as the process runs.
	//
	// Every transport marks the steps it carries programmatic. A read that a feature states in its own body is a step of
	// actuality, whether the line reads directly or a combinator runs the read beneath it. In `given x as <a read>` the
	// feature reads, and the read's result is the step's result. The rule tests `programmatic` and not `isSubStep`, because
	// a read beneath a combinator is also a substep, and actuality records it. A read a transport carries within a step, such
	// as a model's tool call during a turn, is that step's act, so actuality records it too.
	// A step beneath such a read, such as a waypoint's proof the read evaluates, is part of the read, so it isn't recorded either.
	const recorded = call?.unrecorded !== true && !(!leavesRecord(action.step) && featureStep.programmatic === true && call?.step === undefined);
	// Actuality holds two records of the steps a feature has finished. `world.runtime.steps` holds how many ran, when they
	// began and ended, and which one failed. foldStep updates it as each step settles. `world.runtime.stepResults` holds
	// the most recent RESULTS_READ_IN_FULL results in full, since a reader of the result reads what those steps produced.
	// An older step doesn't have a reader. The limit prevents actuality from holding every graph slice, response body and
	// rendered document it has produced. The limit also bounds the steps held for a feature that services requests for weeks.
	// `place` adds a step's result when the handler returns, so the step precedes the steps its cycles run. `settle` counts
	// the outcome the cycles determine and writes it in the same position.
	// Each step but a prose line records its stepper in the feature's trace, whose sources the feature then read, a read a page makes for the
	// feature among them. A step that acts also states whether its effects outlive the feature outside the store, as its contract does; a
	// read and a heading, which names the feature or scenario that follows, don't act, and a step whose effects are the files it names states those files.
	const acts = recorded && !isRead(action.step) && !HEADINGS.includes(action.actionName);
	if (action.step.prose !== true) world.runtime.featureEffects?.ran(action.stepperName, acts && outlivesFeature(action.step) && !leavesNamedFiles(action.step));
	const place = (result: TStepResult): void => {
		if (!recorded) return;
		const held = world.runtime.stepResults;
		held.push(result);
		if (held.length > RESULTS_READ_IN_FULL) held.shift();
	};
	const settle = (placed: TStepResult, result: TStepResult): void => {
		if (!recorded) return;
		foldStep(world.runtime.steps, result);
		const held = world.runtime.stepResults;
		const at = held.indexOf(placed);
		if (at >= 0) held[at] = result;
	};
	const keep = (result: TStepResult): void => {
		place(result);
		settle(result, result);
	};
	const pushAndReturn = (result: TStepResult): TStepResult => {
		keep(result);
		return result;
	};

	const method = calledMethod(featureStep);
	const tool = registry.get(method);
	if (!tool) {
		// The refusal for a step the registry doesn't hold includes the step's description, as the refusal for an unresolved
		// line states its reason.
		const described = action.step.description ? `: ${action.step.description}` : "";
		return pushAndReturn(
			stepResultOf(actionNotOK(`No step named ${method} is registered${described}. Load the stepper that declares it.`), action, start, Timer.since(), featureStep),
		);
	}

	// The read scope in force where the statement was stated. Its arguments are read in this scope, and
	// authorizeToolCapability refuses a step that reads above its ceiling. A nested step is refused first where the chain its
	// call rests on lapsed since the call began.
	const lapse = await lapseOf(world.runtime, call);
	const refusal =
		lapse === undefined
			? await refusalOf(async () => {
					authorizeToolCapability(tool.descriptor, call, world.runtime.quorum);
					refuseUnstated(featureStep, (name) => callStates(call, name));
					await refuseAnothersQuestion(world, call);
				})
			: new RefusedCall(authorityRefusal(`${method}: ${lapse}`));
	// A feature's or a scenario's start is recorded without the step's cycles, after its caller's capability is checked.
	if (action.actionName === FEATURE_START || action.actionName === SCENARIO_START) {
		if (refusal !== undefined) throw refusal;
		const started = await writeStepStart(world, featureStep, {}, { ranVia: "local" }, callOf(world, true));
		await writeStepEnd(world, started, { status: RECORDED_STATUS.completed });
		return stepResultOf({ ok: true }, action, start, Timer.since(), featureStep);
	}
	const authorization = authorizationOf(call, tool.descriptor.capability);
	// The step as its records state it. A domain's `recordedAs` replaces a value too large to repeat in the records, and a secret is obscured.
	const secretsStated = statedSecrets(featureStep);
	const secrets = () => [...world.shared.secretTexts(), ...secretsStated];
	const stated = asRecorded(featureStep, world.domains, secrets());
	const values = recorded ? await levelOfValues(world, featureStep, perform !== undefined) : undefined;
	const accessLevel = values?.level;
	/** The level the step's call reads at. */
	const reads = recordLevel();
	const returnedAt = returnedLevel(reads);
	/** Whether the call reads the confidential record `record` by its name. */
	const named = (record: TNamedRecord) => namesRecord(callConfinement().records ?? [], record) && readingAt() === Access.confidential;
	const narrowed = accessLevel === undefined || accessLevel === reads ? undefined : accessLevel;
	const called = { stepperName: action.stepperName, actionName: action.actionName, stepValuesMap: stated.action.stepValuesMap, accessLevel };
	const quotes = () => world.runtime.stepLevels.quotes(featureStep.seqPath);
	/** The step's result as its record, its events and its facts state it. */
	const recordable = (result: TActionResult): TActionResult => recordedResult(result, quotes());
	let started: TStepRecord | undefined;
	let begun: Readonly<TStepLevel> | undefined;
	if (values !== undefined && accessLevel !== undefined) {
		begun = world.runtime.stepLevels.begin(featureStep.seqPath, { ...values, returnedAt, held: call?.held, narrowed: narrowed !== undefined });
		await moveActuality(world, stepStartEvent(stated, called, tool.isAsync, world.clock.now()));
		started = await writeStepStart(
			world,
			stated,
			authorization,
			{ ranVia: tool.transport, ranOn: tool.descriptor.remoteOrigin },
			{ ...callOf(world, refusal === undefined), accessLevel },
		);
	}
	// A refused call ends as failed with the refusal, so its record states why it didn't run, and the refusal reaches the caller. It isn't judged, so its verdict is unknown.
	if (refusal !== undefined) {
		if (started) {
			await moveActuality(world, stepEndEvent(stated, called, { status: STATUS.failed, verdict: VERDICT.unknown, error: refusal.message, products: undefined }, world.clock.now()));
			await writeStepEnd(world, started, { status: RECORDED_STATUS.failed, verdict: VERDICT.unknown, error: refusal.message });
		}
		throw refusal;
	}
	// A log written while a substep runs doesn't report above the substep's level, except a warning or an error. The web
	// server marks an RPC call into a running instance as a substep, so the caller's narration doesn't appear among
	// actuality's steps.
	const persistedAsOf = (domain: string) => world.domains[normalizeDomainKey(domain)]?.topology?.persistedAs;
	// The step acts for the agent its call is attributed to. A step dispatched beneath an attributed step, as a combinator's statement
	// is, acts for that step's agent too, since the call beneath keeps it.
	const agent = attributedAgentOf(call);
	const attributed = agent === undefined ? {} : { attributedTo: agent };
	// A step that leaves no record is part of the recorded step its call belongs to, so a record it writes names that step as what wrote it.
	const step = {
		seqPath: recorded || call?.step === undefined ? featureStep.seqPath.join(".") : call.step.seqPath,
		action: tool.descriptor.capability,
		reportsAt: featureStep.isSubStep ? SUBSTEP_LEVEL : undefined,
		writes: stepWrites(action.step, method, persistedAsOf),
		outlived: () => world.runtime.featureEffects?.outlived(),
		servedAt: world.runtime.servedAt,
		operatorRuns: operatorHosts(steppers, world),
		argumentsAt: () => begun?.readAt,
		withholds: () => begun !== undefined && [...begun.quoted.values()].some((level) => readMoreWidely(returnedAt, level)),
		...attributed,
	};
	let actionResult: TActionResult | undefined;
	let lastStepResult: TStepResult | undefined;
	const beneath = nestedOf(call, step);
	await runInCall(recorded ? beneath : { ...beneath, unrecorded: true }, () =>
		runAsWork(`the step ${step.seqPath}, ${stated.in}`, async () => {
			let doAction = true;
			while (doAction) {
				await doStepperCycle(steppers, "beforeStep", <TBeforeStep>{ featureStep });
				// The handler validates the step's products against the step's domain. A tool of another host or process
				// validates them where it runs.
				actionResult = lackingAt(method, await (perform === undefined ? tool.handler(featureStep, world) : perform()));
				// A failure can quote its line or what a service states, which its record, its log, its caller and the failure of the step that holds it read.
				if (!actionResult.ok) actionResult = { ...actionResult, errorMessage: obscuredText(actionResult.errorMessage, secrets()) };
				if (actionResult.ok) {
					if (actionResult.products && recorded) actionResult = { ...actionResult, products: { ...actionResult.products, [TRACE_SEQ_PATH]: featureStep.seqPath } };
					actionResult = augmentViewHypermedia(world, action.step, actionResult, steppers);
					const { products } = actionResult;
					for (const returned of products === undefined ? [] : returnedValues({ ...action.step, capability: tool.descriptor.capability }, products, world.domains, named))
						world.runtime.stepLevels.returned(featureStep.seqPath, returned);
					// A fact is a record of actuality, as confidential as the values it states. Actuality doesn't record a read over a transport as a step or assert its products.
					if (recorded)
						await atLevel(quotes() ?? narrowed, () => autoAssertProducts(world, { actuality: actualityFeatureOf(world.tag), path: featureStep.seqPath }, action.step, products));
				}
				// A nested call's failure is part of its line's proof, so only a line's failure is logged as an error.
				if (!actionResult.ok && featureStep.isSubStep !== true) {
					world.eventLogger.log(featureStep, "error", actionResult.errorMessage);
				}
				const placed = stepResultOf(actionResult, action, start, Timer.since(), featureStep, stated.in);
				place(placed);
				const instructions: Array<TAfterStepResult | undefined> = await doStepperCycle(steppers, "afterStep", <TAfterStep>{ featureStep, actionResult });
				doAction = instructions.some((i) => i?.rerunStep);
				// An afterStep cycle can fail a step that passed, so actuality counts the outcome afterStepOutcome computes.
				actionResult = afterStepOutcome(actionResult, instructions);
				// The result states the level of the values it may quote that the step's call doesn't read, by which a caller outside the proof is returned it.
				const unread = world.runtime.stepLevels.unread(featureStep.seqPath);
				lastStepResult = { ...stepResultOf(actionResult, action, start, placed.end ?? Timer.since(), featureStep, stated.in), ...(unread === undefined ? {} : { unread }) };
				settle(placed, lastStepResult);
			}
		}),
	);
	// The verdict of the step that dispatched this one rests on this one's, so it holds until the same time at most.
	const validity = heldUntil(beneath.step?.ends);
	if (validity.validUntil !== undefined) call?.step?.ends.push(validity.validUntil);
	if (!actionResult || !lastStepResult) {
		throw new Error(`${action.stepperName}.${action.actionName} finished without producing an action result`);
	}
	const ok = actionResult.ok;
	if (!recorded) return lastStepResult;
	// A step that doesn't pass while its caller's stream is aborted ends as stopped. The caller stopped it, so the step didn't fail.
	const ended: TStepEnd = ok ? STATUS.completed : streamContext.getStore()?.signal.aborted ? STATUS.stopped : STATUS.failed;
	if (!started) throw new Error(`${action.stepperName}.${action.actionName} ended, but there is no record of its start`);
	const result = recordable(actionResult);
	const error = result.ok ? undefined : result.errorMessage;
	const verdict = verdictOf(result);
	await moveActuality(
		world,
		stepEndEvent(stated, called, { status: ended, verdict, error, products: endedProducts(result.products, productsRetained(world, action.step)) }, world.clock.now()),
	);
	// A call a transport carries states what it read back, since its caller reads the result and not a line.
	const readBack = featureStep.programmatic === true && result.products !== undefined ? { result: resultText(result.products) } : {};
	const stepEnded: TStepEnded = {
		status: RECORDED_STATUS[ended],
		verdict,
		...(error === undefined ? {} : { error }),
		...entailmentRecorded(result.products),
		...(step.writes === undefined ? {} : { refusedWrites: step.writes.refused }),
		...(result.contract === undefined ? {} : { contract: result.contract.checks }),
		...(result.premises === undefined ? {} : { premises: result.premises }),
		...shown(viewShown(result.products)),
		...readBack,
		// The end of a period is a time the step read and the period after it, so the record states it as it states the result.
		...(quotes() === undefined ? validity : {}),
	};
	await runAsTaken(beneath, () => writeStepEnd(world, started, stepEnded));
	// The claims about the records an assumed step wrote are the instance's own EARL assertions, which its reasoner makes at the level of the call, written beside the step's record, as the step
	// that made them. What the caller may write doesn't bound them, since they state what the reasoner proved of the records and not what the caller does.
	const claims = actionResult.ok ? actionResult.contract?.assumed : undefined;
	if (claims !== undefined) {
		const level = await runInCall(beneath, () => atLevel(narrowed, async () => callLevelOf(EARL_ASSERTION_LEVELS)));
		const stated = claimAssertions(formatRecordName({ actuality: actualityFeatureOf(world.tag), path: featureStep.seqPath }), claims, level);
		const assert = () => writeEachEarlAssertions(world.shared.defaultStore(), stated, recordTime(world));
		await runAsInstance(() => runAsTaken(beneath, () => runInCall(nestedOf(inCall(), { seqPath: step.seqPath, reportsAt: step.reportsAt }), assert)));
	}
	return lastStepResult;
}

/** Refuses a call that states it replies to a question unless its caller's key wrote that question, so a caller doesn't attach its call to
 *  another's turn. One refusal covers a question another key wrote, one the caller may not read and one no record holds, so it doesn't
 *  state which. The step a call names is checked, and the steps beneath it reply to the same question. */
async function refuseAnothersQuestion(world: TWorld, call: TCallContext | undefined): Promise<void> {
	const { repliesTo, principal } = { ...call };
	if (repliesTo === undefined) return;
	if (principal === undefined) throw new CausedRefusal({ cause: REFUSAL_CAUSE.unproven }, PROVE_KEY);
	const question = await runInCall(nestedOf(call), () => recordOf(world.shared.getStore(), NOTE_LABEL, repliesTo, AccessQuery.all));
	if (question?.[LinkRelations.AUTHOR.rel] === principal) return;
	const ref = { persistedAs: NOTE_LABEL, id: repliesTo };
	throw new CausedRefusal({ cause: REFUSAL_CAUSE.unheld, ref, holder: principal }, { do: REMEDY.edit, field: SEQ_PATH_EDGE.askedIn });
}

/** Returns `result`, with the step `method` named in a refusal for lack of an action that names no step, as the refusal of a record's write does. */
const lackingAt = (method: string, result: TActionResult): TActionResult =>
	!result.ok && result.refused?.cause === REFUSAL_CAUSE.lacksAction && result.refused.step === undefined ? { ...result, refused: { ...result.refused, step: method } } : result;

/** Returns the error `authorize` throws, or undefined where it doesn't throw. Throws what isn't an Error, since a refusal is one. */
async function refusalOf(authorize: () => Promise<void>): Promise<Error | undefined> {
	try {
		await authorize();
		return undefined;
	} catch (err) {
		if (err instanceof Error) return err;
		throw err;
	}
}

/** Returns the call a step's record states: the level at which the call writes a SeqPath record, which is its read level, the
 *  principal that performs it (`performingPrincipal`), the question the call replies to, as the model's turn that holds the call or the question a reader's call replies to, where the call was
 *  `admitted`, since a refused call's question may be another's, and the agent to
 *  which the call is attributed, where the step that dispatched it doesn't act for that agent too, so the record of the step an agent
 *  called names the agent and the records of the steps beneath it don't. The call beneath keeps the agent. */
function callOf(world: TWorld, admitted: boolean): TStepCall {
	const call = inCall();
	const { ask, askedIn, repliesTo } = { ...call };
	const agent = attributedAgentOf(call);
	const named = agent !== undefined && call?.step?.attributedTo !== agent;
	const question = ask ?? askedIn ?? (admitted ? repliesTo : undefined);
	return { ...recordedAs(performingPrincipal(world)), ...(question === undefined ? {} : { askedIn: question }), ...(named ? { attributedTo: agent } : {}) };
}

/**
 * Writes a fact of a step's retained products under the step's declared products domain or domains. The fact's id is the
 * step's record name, so a step that runs again replaces its fact rather than adding a second one.
 *
 * The products of a view-only domain aren't asserted. `isViewOnlyDomain` states why.
 */
async function autoAssertProducts(world: TWorld, stepName: TRecordName, step: TStepperStep, stated: TActionResult["products"]): Promise<void> {
	await recordingTheCall(() => assertProducts(world, stepName, step, stated));
}

/** Writes the facts of `autoAssertProducts`, inside actuality's record of the call. */
async function assertProducts(world: TWorld, stepName: TRecordName, step: TStepperStep, stated: TActionResult["products"]): Promise<void> {
	// Actuality holds a fact for as long as it runs, so the fact holds only what the step retains, as the step's end event does.
	const products = retainedProducts(stated, productsRetained(world, step));
	if (!products) return;
	await assertFacts(world.shared.defaultStore(), stepName, productFacts(world, step, products), recordTime(world));
}

/** The products of a step its facts record: its products in the domain it declares, or each field it returns in the domain it
 *  declares for that field. The products of a view-only domain aren't recorded. */
function productFacts(world: TWorld, step: TStepperStep, products: Record<string, unknown>): TProduct[] {
	const { domain, fields } = contractProducts(step);
	if (domain !== undefined) return isViewOnlyDomain(world, domain) ? [] : [{ domain: normalizeDomainKey(domain), value: products }];
	if (fields === undefined) return [];
	return Object.entries(fields).flatMap(([field, domainKey]) =>
		field in products && !isViewOnlyDomain(world, domainKey) ? [{ domain: normalizeDomainKey(domainKey), value: products[field], field }] : [],
	);
}

/**
 * Creates a step's record when the step starts, so an individual created during the step can link to it by a graph edge.
 * One write states every required field, so a concurrent reader, such as getClusteredQuads on a polling tick, doesn't read a
 * step without its generatedAtTime, which fails the SeqPath schema. Dispatch allocates each step's path once, so a store that
 * holds a record at the path refuses the start. Returns the record, which the step's end writes again with how it ended.
 */
async function writeStepStart(world: TWorld, featureStep: TFeatureStep, authorization: TStepAuthorization, ran: TStepRan, call: TStepCall): Promise<TStepRecord> {
	const record = startRecord(actualityFeatureOf(world.tag), featureStep, authorization, ran, call, declaredPathOf(world, featureStep.source), recordTime(world));
	await recordingTheCall(() => runEngineWrite(() => world.shared.defaultStore().create({ "@type": SEQ_PATH_LABEL, ...record })));
	return record;
}

/** Writes a step's record when the step ends: its start with how it ended, in one write. */
async function writeStepEnd(world: TWorld, start: TStepRecord, ended: TStepEnded): Promise<void> {
	await recordingTheCall(() => runEngineWrite(() => world.shared.defaultStore().merge({ "@type": SEQ_PATH_LABEL, ...endRecord(start, ended, recordTime(world)) })));
}
