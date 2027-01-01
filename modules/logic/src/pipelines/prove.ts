/**
 * Proves a step through the logic engine. A line's term is the formula its step reads as: a built-in call, or a reading
 * over the terms of the statements it states. One query starts the line's proof. Where the proof reaches an effect, this
 * pipeline performs the effect and resumes the proof with its outcome: a built-in call through step dispatch, the opening
 * and closing of a node's record, a quantifier's members, a waypoint, and a wait of until. A waypoint is proved
 * on the reasoner, and ensure and a line run alone run its wayfare between its proofs. A built-in runs once for its position
 * in the proof, which fixes its step, its arguments and the capability it runs under. A call runs in the waypoint scope of its
 * position: the keys of the applications above it, across the proofs that nest it, and how many waypoint sessions enclose it.
 */
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal-terms.js";
import { refusalError, refusedResult } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { StatedRecords, unreadRefusal } from "@haibun/core/lib/steps/pipelines/judged-records.js";
import { IndividualAddressSchema } from "@haibun/core/lib/domains/references.js";
import { domainOfTerm, normalizeDomainKey, refTargetOf } from "@haibun/core/lib/domains/domains.js";
import { textOfValue } from "@haibun/core/lib/steps/domains/value-text.js";
import { AsyncLocalStorage } from "node:async_hooks";
import type { DispatchContext } from "@haibun/core/lib/actuality/pipelines/step-dispatch.js";
import { dispatchStep, nextSeqPath, proveStep } from "@haibun/core/lib/actuality/pipelines/step-dispatch.js";
import { enclosedBy, readingAsStated, resumingCall, runBefore, runNested } from "@haibun/core/lib/domains/capability-context.js";
import { isSafe } from "@haibun/core/lib/domains/actions.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { ACTUALITY_PRINCIPAL } from "@haibun/core/lib/steps/domains/contract.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { anchorCurrentCheck } from "../domains/anchor-relations.js";
import { boundValue, type TListItem } from "@haibun/core/lib/domains/lists.js";
import type { TProver } from "@haibun/core/lib/actuality/ports.js";
import { valueLevels, type TValueLevels } from "@haibun/core/lib/actuality/pipelines/move-actuality.js";
import { withRecordedValues } from "@haibun/core/lib/actuality/derivations/step-records.js";
import { heldToDomains } from "@haibun/core/lib/actuality/pipelines/resolver.js";
import { parsedStatement, StepArguments } from "@haibun/core/lib/steps/pipelines/populate-action-args.js";
import { VERDICT, verdictOf, type TActionResult, type TContractRefusal, type TStepArgs, type TStepResult, type TVerdict } from "@haibun/core/lib/domains/protocol.js";
import { actionNotOK, errorDetail, actionRefuted } from "@haibun/core/lib/domains/util.js";
import { carriedRefusal, type TRemedy } from "@haibun/core/lib/rpc-wire.js";
import type { TRefusalCause } from "@haibun/core/lib/domains/refusal.js";
import { checkedRelations } from "../derivations/contract-declarations.js";
import { contractChecks } from "./contract-checks.js";
import { translatedChecks } from "./translated.js";
import { assumedClaims } from "./assumed-claims.js";
import {
	READING,
	UNTIL_DURATION,
	untilWithoutDuration,
	type AStepper,
	type TStepContext,
	type TContextRefusal,
	type TFeatureStep,
	type TWaypointRule,
} from "@haibun/core/lib/steps/domains/stepper.js";
import { formatSeqPath } from "@haibun/core/lib/actuality/domains/seq-path.js";
import {
	APPLY_MODE,
	OPENED,
	type TOpenedOutcome,
	DIFFERENT_BUILDS,
	CALL_TERM,
	EFFECT,
	REFUSAL_MATCH,
	type TProofState,
	contextPaths,
	type TBinding,
	type TCloseRequest,
	type TNodeRequest,
	type TRefusalRequest,
	type TWaypointEffect,
} from "../domains/logic.js";
import { FAILED_CAUSE, joinedParam, quantifierOf, statementParams, UNTIL_RETRY_MS, type TRefusal } from "../domains/readings.js";
import { atom, lineVerdictSaid, list, UNREAD, whyText } from "../derivations/terms.js";
import type { TLogicEngine, TReasoner } from "../ports.js";
import { containment } from "./containment.js";
import { ClassExpressionClaims } from "./members.js";
import {
	MAX_APPLICATIONS,
	SESSION_MODE,
	waypointProof,
	type TApplied,
	type TProofLine,
	type TSessionMode,
	type TWaypointHost,
	type TWaypointScope,
	type TWhy,
} from "./waypoints.js";

/** The refusal of a line whose statements didn't hold within `ms` milliseconds, with its verdict. */
export const heldWithinRefusal = (line: string, verdict: TVerdict, ms: number): string => `${lineVerdictSaid(line, verdict)}: its statements didn't hold within ${ms}ms`;

/** The part of a refusal that names the last failed attempt of a statement and its verdict. */
export const lastTimeSinceSaid = (failedIn: string, verdict: TVerdict): string => `the last time since ${lineVerdictSaid(failedIn, verdict)}`;

/** The waypoint scope of the code that runs now, which a call of a proof sets for the proofs it nests. */
const waypointScope = new AsyncLocalStorage<TWaypointScope>();
/** The scope outside any application. */
const OUTSIDE: TWaypointScope = { ancestors: [], sessions: 0 };

/** A node of a line's proof: the step it states, and the variable a quantifier binds. */
type TNode = { step: TFeatureStep; what?: string };
/** The context a node opens for its statements, and the arguments it read to open it. */
type TOpening = { context: TStepContext; args: TStepArgs };
/** An open node: its step, how its proof closes it, its dispatch, the time its step started, and the level it reads its arguments and its members at. */
type TOpened = { node: string; step: TFeatureStep; close: (result: TActionResult) => void; dispatched: Promise<TStepResult>; at: number; levels: TValueLevels };

/** A failed result that states a refusal, which closes a node in place of its own reason. */
type TJudgedRefusal = Extract<TActionResult, { ok: false }>;
/** The id of the record that a reference names. */
const ReferenceIdSchema = IndividualAddressSchema.pick({ id: true });
/** What a waypoint's proof states of it, which the records it names allow or don't. */
const REFUTED_BY_PROOF = "the proof of the waypoint is refuted";

const keyOf = (path: readonly number[]): string => path.join(".");

/** The error where a proof reaches a request or a result the prover doesn't hold. Its message names the line's proof. */
class DifferentBuilds extends Error {}

/** The phrase of a proof that tries again a step which doesn't read as until, the step a line's wait resumes. */
export const TRIES_AGAIN_UNTIL = "tries again a step that doesn't read as until";

/** The refusal of a proof of `line` that reaches what the prover doesn't hold, as `what` states it. */
export const differentBuildsRefusal = (line: string, what: string): string => `The proof of \`${line}\` ${what}. ${DIFFERENT_BUILDS}`;

/** The steps a line's text resolves to, each stated at the line's source where the text is one step. A text that expands a
 *  background states each background line's source. */
const statedAt = (steps: TFeatureStep[], source: TFeatureStep["source"]): TFeatureStep[] =>
	steps.length === 1 && source !== undefined ? steps.map((step) => ({ ...step, source })) : steps;

/** Where a proof of a step's statements places them: the path segment each statement takes under the step, in order, and the
 *  host whose steps prove them, where another host does. */
type TPlaced = { segments: number[]; targetHostId?: number };

/** One line's proof: its nodes, the results of its calls and nodes by position, the contexts it opened, the members its
 *  quantifiers read, and its reads. */
class Proof {
	private readonly nodes = new Map<string, TNode>();
	private readonly rules = new Map<string, TWaypointRule>();
	private readonly results = new Map<string, TStepResult>();
	/** The products of the last result under each position, where that result holds products. */
	private readonly productsUnder = new Map<string, Record<string, unknown>>();
	private readonly opened = new Map<string, TOpened>();
	private readonly contexts = new Map<string, TStepContext>();
	/** The record of the work of the line's own node once it opens. Each node after it is a step dispatched beneath the line. */
	private lineWork: (<T>(within: () => T) => T) | undefined;
	/** The arguments each open node read when it opened, by position. */
	private readonly argsAt = new Map<string, TStepArgs>();
	/** Each quantifier's domain, and its members by the value its variable binds, by the quantifier's node. */
	private readonly quantified = new Map<string, { domain: string; items: Map<string, TListItem> }>();
	/** The key of each application the proof opened, its outcome with the arguments it read, by its position. */
	private readonly keys = new Map<string, string>();
	/** The lines of each waypoint's proof a session read, by its outcome. */
	private readonly proofLines = new Map<string, readonly TProofLine[]>();
	/** The waypoint scope of the line's proof. */
	private readonly enclosing: TWaypointScope;
	/** The levels of the values that the call which proves the line reads, at which the line read each value it binds for the statements a step places under it, as `for each` reads its items. */
	private readonly levels = valueLevels();
	/** The segments of the parts that each open node's verdict is judged by, by the node's position: its statements' parts, and those of the last of its proofs where it proves them again. */
	private readonly judgedBy = new Map<string, number[]>();
	/** The segment of the line's path each first position of the proof takes, allocated once each position opens. */
	private readonly segments = new Map<number, number>();

	constructor(
		private readonly ctx: DispatchContext,
		private readonly reasoner: TReasoner,
		private readonly line: TFeatureStep,
		private readonly placed?: TPlaced,
	) {
		const scope = waypointScope.getStore();
		this.enclosing = scope === undefined ? OUTSIDE : scope;
	}

	private add(node: TNode): string {
		const id = `n${this.nodes.size + 1}`;
		this.nodes.set(id, node);
		return id;
	}

	private node(id: string): TNode {
		const node = this.nodes.get(id);
		if (node === undefined) throw this.differentBuilds("reaches a part it didn't build");
		return node;
	}

	/** `steps`, each held to its domains where it runs (`heldToDomains`), as parsed lines are before the proof reads them. */
	private heldSteps(steps: readonly TFeatureStep[]): TFeatureStep[] {
		return heldToDomains(this.ctx.steppers, steps);
	}

	// U-DECISION: each statement a call's input states reads the steps its value dispatched to as the input was validated, a line's as a
	// waypoint call's, so a reading proves the steps a call's action would receive.
	/** The steps a statement parameter of a step states, as they parsed where the step arrived: as its feature loaded, or as a call's
	 *  input was validated, such as a waypoint call's, each held to its domains. */
	private statedSteps(step: TFeatureStep, name: string): TFeatureStep[] {
		return statedAt(this.heldSteps(parsedStatement(step, name)), step.source);
	}

	private async listOf(steps: TFeatureStep[]): Promise<string> {
		return list(await Promise.all(steps.map((step) => this.termOf(step))));
	}

	/** The term of a step: a call of a built-in, or its reading over the terms of its statements. A term holds only what the line
	 *  writes, so building it doesn't read a variable or a record. A node reads its arguments when it opens. A step of a statement
	 *  placed at another host is a call of that host's step, which carries its contexts and its combinators with their statements, so
	 *  that host opens each context against its own store under the caller's verified call. */
	async termOf(step: TFeatureStep): Promise<string> {
		const declared = step.action.step;
		const { reading } = declared;
		// X-DECISION: a waypoint's outcome under `on host` stays applied here, since its rule is this host's declaration; each other step
		// is sent to the host whole, and the host resolves the terms of the statements it holds, as it does a list combinator's statement.
		if (reading === undefined || (this.placed?.targetHostId !== undefined && reading !== READING.apply))
			return `${isSafe(declared) ? CALL_TERM.read : CALL_TERM.call}(${this.add({ step })})`;
		if (reading === READING.apply) {
			const { rule } = declared;
			if (rule === undefined) throw new Error(`\`${step.in}\` doesn't match the outcome of any waypoint. Write a line that matches one, or ensure the waypoint by its outcome.`);
			this.rules.set(rule.outcome, rule);
			return `${reading}(${this.add({ step })})`;
		}
		const joined = joinedParam(declared);
		if (joined !== undefined) {
			const held = this.heldSteps(parsedStatement(step, joined));
			const parts = await Promise.all(held.map((one) => this.listOf(statedAt([one], step.source))));
			return `${reading}(${this.add({ step })}, ${list(parts)})`;
		}
		const what = reading === READING.some || reading === READING.every ? writtenTerm(step, "what") : undefined;
		const statements = await Promise.all(statementParams(declared).map((name) => this.listOf(this.statedSteps(step, name))));
		return `${reading}(${[this.add({ step, what }), ...statements].join(", ")})`;
	}

	/**
	 * Returns the segment of the line's path that the first position `first` of the proof takes: the segment its statement was
	 * placed at, or the next segment the count under the line allocates (`nextSeqPath`), once for each position. A step that the
	 * line's caller dispatches under the line, such as a debugger's command, takes its segment from the same count, so its
	 * record and a record of the line's proof don't share a path.
	 */
	private segmentOf(first: number): number {
		if (this.placed !== undefined) return itemAt(this.placed.segments, first - 1);
		const held = this.segments.get(first);
		if (held !== undefined) return held;
		const segment = itemAt(nextSeqPath(this.ctx.world, this.line.seqPath), this.line.seqPath.length);
		this.segments.set(first, segment);
		return segment;
	}

	/** The step a node states at a position of the proof, with the arguments its bindings supply. */
	private instance(node: TNode, path: readonly number[], bindings: TBinding[]): TFeatureStep {
		if (path.length === 0) return this.line;
		const bound = this.boundOf(bindings);
		const boundAbove = this.boundAbove(path, bound.runtimeArgs);
		const { line, placed } = this;
		const [first, ...rest] = path;
		const seqPath = first === undefined ? line.seqPath : [...line.seqPath, this.segmentOf(first), ...rest];
		return {
			...node.step,
			seqPath,
			isSubStep: true,
			...(placed?.targetHostId === undefined ? {} : { targetHostId: placed.targetHostId }),
			source: node.step.source === undefined ? line.source : node.step.source,
			...(Object.keys(bound.runtimeArgs).length === 0 ? {} : { runtimeArgs: bound.runtimeArgs, argDomains: bound.argDomains }),
			...(boundAbove === undefined ? {} : { bound: boundAbove }),
			...(Object.keys(bound.boundItems).length === 0 ? {} : { boundItems: bound.boundItems }),
			...(line.programmatic === true ? { programmatic: true } : {}),
		};
	}

	/** The arguments a call reads from its bindings, outermost first, over the line's own: each waypoint's arguments, and each
	 *  quantifier's member with the item whose fields its statement reads as `variable.field`, with the domain each is stated in. */
	private boundOf(bindings: TBinding[]): Required<Pick<TFeatureStep, "runtimeArgs" | "argDomains" | "boundItems">> {
		const runtimeArgs: Record<string, string | number> = { ...this.line.runtimeArgs };
		const argDomains: Record<string, string> = { ...this.line.argDomains };
		const boundItems: Record<string, TListItem> = { ...this.line.boundItems };
		for (const binding of [...bindings].reverse()) {
			if ("member" in binding) {
				const { what } = this.node(binding.node);
				const quantified = this.quantified.get(binding.node);
				const item = quantified?.items.get(binding.member);
				if (what === undefined || quantified === undefined || item === undefined) throw this.differentBuilds("gives a value to a variable outside the line's quantifiers");
				runtimeArgs[what] = boundValue(item);
				argDomains[what] = quantified.domain;
				boundItems[what] = item;
			} else if ("args" in binding) {
				const { stepValuesMap } = this.node(binding.node).step.action;
				for (const { name, value } of binding.args) {
					const domain = stepValuesMap?.[name]?.domain;
					runtimeArgs[name] = value;
					if (domain === undefined) delete argDomains[name];
					else argDomains[name] = domain;
				}
			}
		}
		return { runtimeArgs, argDomains, boundItems };
	}

	/** The names of `args` that the statement right above a position binds, and the levels it read them at, or undefined where it binds none. It binds each value that its own step doesn't hold.
	 *  A statement's arguments are read in its author's scope, so the level is that scope's, which `reading at` around the statement doesn't narrow. A line opens as each statement within it does, and
	 *  only a line that places its statements binds them without opening. */
	private boundAbove(path: readonly number[], args: Record<string, string | number>): TFeatureStep["bound"] {
		const above = path.length === 1 && this.placed !== undefined ? { step: this.line, levels: this.levels } : this.opened.get(keyOf(path.slice(0, -1)));
		if (above === undefined) throw this.differentBuilds("reaches a part of a step it didn't open");
		const { runtimeArgs, bindsWithin } = above.step;
		const names = Object.keys(args).filter((name) => runtimeArgs?.[name] !== args[name] || bindsWithin?.includes(name));
		return names.length === 0 ? undefined : { names, ...above.levels };
	}

	/** Runs a call inside each context its bindings name, outermost first. */
	private withinContexts<T>(bindings: TBinding[], run: () => Promise<T>): Promise<T> {
		const contexts = contextPaths(bindings).map((within) => this.contextAt(within));
		return contexts.reduce<() => Promise<T>>((inner, context) => () => context(inner), run)();
	}

	private contextAt(path: readonly number[]): TStepContext {
		const context = this.contexts.get(keyOf(path));
		if (context === undefined) throw this.differentBuilds("runs a call inside a context it didn't open");
		return context;
	}

	/** Performs the effect a query needs, and returns its outcome as the engine reads it. */
	perform(need: Extract<TProofState, { need: string }>): Promise<string> {
		return this.lineWork === undefined ? this.performed(need) : this.lineWork(() => this.performed(need));
	}

	private async performed(need: Extract<TProofState, { need: string }>): Promise<string> {
		const { path, request } = need;
		if (need.need === EFFECT.call) return await this.call(path, request as TNodeRequest);
		if (need.need === EFFECT.open) return await this.open(path, request as TNodeRequest);
		if (need.need === EFFECT.close) return await this.close(path, request as TCloseRequest);
		if (need.need === EFFECT.members) return await this.members(path, request as TNodeRequest);
		if (need.need === EFFECT.waypoint) return await this.waypoint(path, request as TWaypointEffect);
		if (need.need === EFFECT.wait) return await this.wait(path, request as { node: string });
		if (need.need === EFFECT.refusal) return this.refusal(path, request as TRefusalRequest);
		throw this.differentBuilds("makes a request the TypeScript prover doesn't handle");
	}

	/** The error where the proof of the line reaches what the prover doesn't hold, as `what` states it. */
	private differentBuilds(what: string): DifferentBuilds {
		return new DifferentBuilds(differentBuildsRefusal(this.recordedLine(this.line), what));
	}

	/** A step's line as the step's record states it, which every reason and result of the proof states. */
	private recordedLine(step: TFeatureStep): string {
		return withRecordedValues(step, this.ctx.world.domains).in;
	}

	private call(path: number[], request: TNodeRequest): Promise<string> {
		return this.callIn(path, request, this.scopeAt(path), () => dispatchStep(this.ctx, this.instance(this.node(request.node), path, request.bindings)));
	}

	/** States the part at a position as one that the verdict of the node above it is judged by. */
	private judge(path: readonly number[]): void {
		const segment = path.length === 1 ? this.segmentOf(itemAt(path, 0)) : path.at(-1);
		if (segment === undefined) return;
		const above = keyOf(path.slice(0, -1));
		const held = this.judgedBy.get(above);
		if (held === undefined) this.judgedBy.set(above, [segment]);
		else held.push(segment);
	}

	/** Performs a call in a waypoint scope inside the contexts its bindings name, and holds its result at its position. */
	private async callIn(path: readonly number[], request: TNodeRequest, scope: TWaypointScope, proving: () => Promise<TStepResult>): Promise<TVerdict> {
		this.judge(path);
		try {
			return this.held(path, await waypointScope.run(scope, () => this.withinContexts(request.bindings, () => runBefore(this.deadlineAbove(path), proving))));
		} catch (caught) {
			return this.threw(path, this.instance(this.node(request.node), path, request.bindings), caught);
		}
	}

	/** The verdict of a line of a waypoint's proof that doesn't apply a waypoint: a built-in's call, or a reading's proof of its own. */
	private async lineVerdict(path: readonly number[], request: TNodeRequest, scope: TWaypointScope): Promise<TVerdict> {
		const step = this.instance(this.node(request.node), path, request.bindings);
		return await this.callIn(path, request, scope, () => (step.action.step.reading === undefined ? dispatchStep(this.ctx, step) : proveStep(this.ctx, step)));
	}

	/** The waypoint scope at a position: the enclosing scope's ancestors with the keys of the applications above the position. */
	private scopeAt(path: readonly number[]): TWaypointScope {
		const above = path.flatMap((_, depth) => {
			const key = this.keys.get(keyOf(path.slice(0, depth)));
			return key === undefined ? [] : [key];
		});
		return { ancestors: [...this.enclosing.ancestors, ...above], sessions: this.enclosing.sessions };
	}

	/** Holds a call that threw at its position, as a failed result with the refusal it carries. An error of the line's own call reaches the line's
	 *  caller, as a transport reports a refused call. */
	private threw(path: readonly number[], step: TFeatureStep, caught: unknown): TVerdict {
		if (path.length === 0) throw caught;
		return this.held(path, {
			ok: false,
			errorMessage: errorDetail(caught),
			name: step.action.actionName,
			in: this.recordedLine(step),
			seqPath: step.seqPath,
			...carriedRefusal(caught),
		});
	}

	/** Holds a result at its position, and returns its verdict. */
	private held(path: readonly number[], result: TStepResult): TVerdict {
		this.hold(path, result);
		return verdictOf(result);
	}

	/** Holds a result at its position, and its products as the last products under each position above it. */
	private hold(path: readonly number[], result: TStepResult): void {
		this.results.set(keyOf(path), result);
		for (let depth = 0; depth < path.length; depth++) {
			const above = keyOf(path.slice(0, depth));
			if (result.products === undefined) this.productsUnder.delete(above);
			else this.productsUnder.set(above, result.products);
		}
	}

	private async open(path: number[], request: TNodeRequest): Promise<TOpenedOutcome> {
		this.judge(path);
		const node = this.node(request.node);
		const step = this.instance(node, path, request.bindings);
		const began = Promise.withResolvers<TOpening & Pick<TOpened, "at" | "levels">>();
		const closed = Promise.withResolvers<TActionResult>();
		let isOpen = false;
		// A node reads its arguments and opens its context as the work of its own step, inside the contexts that enclose it, so the gate admits the step first, and a statement holds
		// less than its caller, and never more. It reads the arguments in its author's scope, so `levels` are that scope's.
		// Where a cycle runs the step again, a refused opening is tried again, and a disclosed one stays open.
		const dispatched = this.withinContexts(request.bindings, () =>
			dispatchStep(this.ctx, step, async () => {
				if (path.length === 0) this.lineWork = resumingCall();
				if (isOpen) return await closed.promise;
				const opening = await this.contextOf(node, step).catch(contextThrew);
				if ("refused" in opening) return contextRefused(opening);
				began.resolve({ ...opening, levels: await readingAsStated(async () => valueLevels()), at: this.ctx.world.clock.now() });
				isOpen = true;
				return await closed.promise;
			}),
		);
		let opening: Awaited<typeof began.promise> | "ended";
		try {
			opening = await Promise.race([began.promise, dispatched.then(() => "ended" as const)]);
		} catch (caught) {
			this.threw(path, step, caught);
			return OPENED.refused;
		}
		if (opening === "ended") {
			this.hold(path, await dispatched);
			return OPENED.refused;
		}
		this.contexts.set(keyOf(path), opening.context);
		this.argsAt.set(keyOf(path), opening.args);
		this.opened.set(keyOf(path), { node: request.node, step, close: closed.resolve, dispatched, at: opening.at, levels: opening.levels });
		return OPENED.opened;
	}

	/** A node's arguments and the context it opens: a step that reads as within opens its own, and every other node runs its
	 *  calls as they are. */
	private async contextOf(node: TNode, step: TFeatureStep): Promise<TOpening | TContextRefusal> {
		const read = await new StepArguments(this.ctx.world, step).read();
		if ("refused" in read) return read;
		const { context } = node.step.action.step;
		if (context === undefined) return { context: (run) => run(), args: read.args };
		const open = async (): Promise<TStepContext> => {
			const opened = await context(read.args, step);
			if ("refused" in opened) throw contextError(opened);
			return opened;
		};
		return { context: enclosedBy(open, await open()), args: read.args };
	}

	/** The arguments the node at a position read when it opened. */
	private openedArgs(path: readonly number[]): TStepArgs {
		const args = this.argsAt.get(keyOf(path));
		if (args === undefined) throw this.differentBuilds("reads the values of a step it didn't open");
		return args;
	}

	private async close(path: number[], request: TCloseRequest, unheld?: TJudgedRefusal): Promise<string> {
		const opened = this.opened.get(keyOf(path));
		if (opened === undefined) throw this.differentBuilds("ends a step it didn't open");
		const products = request.verdict === VERDICT.proved ? this.provedProducts(path, request.node) : undefined;
		const premises = this.judgedBy.get(keyOf(path)) ?? [];
		opened.close(
			request.verdict === VERDICT.proved
				? { ok: true, verdict: request.verdict, premises, ...(products === undefined ? {} : { products }) }
				: unheld === undefined
					? { ok: false, verdict: request.verdict, premises, errorMessage: this.why(path, request, opened.step), ...this.refusedBy(path, request) }
					: { ...unheld, premises, errorMessage: `${lineVerdictSaid(this.recordedLine(this.node(request.node).step), request.verdict)}: ${unheld.errorMessage}` },
		);
		this.hold(path, await opened.dispatched);
		return "closed";
	}

	/** Whether the part that left a node's statements unknown is a refusal that matches what the node's line states: any refusal, one
	 *  that lacks the action the line names, one of the cause it names, or both where it names both. */
	private refusal(path: number[], request: TRefusalRequest): string {
		const opened = this.opened.get(keyOf(path));
		if (opened?.node !== request.node || this.node(request.node).step.action.step.reading !== READING.refused)
			throw this.differentBuilds("reads the refusal of a step that doesn't read as refused");
		const part = Array.isArray(request.why) ? this.results.get(keyOf(request.why)) : undefined;
		if (part === undefined || part.ok || part.refused === undefined) return REFUSAL_MATCH.unmatched;
		const { refused } = part;
		const { action, cause } = this.openedArgs(path);
		const lacks = action === undefined || (refused.cause === REFUSAL_CAUSE.lacksAction && refused.action === action);
		return lacks && (cause === undefined || refused.cause === cause) ? REFUSAL_MATCH.matched : REFUSAL_MATCH.unmatched;
	}

	/** The products of a node that holds: why the statement under a negation, a reading of the unknown or a reading of a refusal didn't hold, and otherwise
	 *  the products of its statements. */
	private provedProducts(path: readonly number[], node: string): Record<string, unknown> | undefined {
		const { reading } = this.node(node).step.action.step;
		if (reading !== READING.notThat && reading !== READING.unknownWhether && reading !== READING.refused) return this.productsUnder.get(keyOf(path));
		// A negation's statements end at the part that refuted them, and the unknown part of a reading of the unknown is its first that
		// didn't hold, since the reads after it still run.
		const part = reading === READING.notThat ? this.lastPart(path) : this.firstFailedPart(path);
		if (part === undefined || part.ok) throw this.differentBuilds(`holds ${reading} over a statement that held`);
		return refusalOf(part);
	}

	/** The refusal's cause, the remedy and the contract's refusing statement of the part that determined a node's verdict, where that
	 *  part carries them, so a refusal's cause and its statement reach the line. An until that ended without its statements holding
	 *  has the first part that didn't hold the last time. A part refuted since a record isn't held is stated ahead of another, whichever of a
	 *  disjunction's parts the engine keeps, so a waypoint proved by it reads that the record isn't held. */
	private refusedBy(path: readonly number[], { why }: Pick<TCloseRequest, "why">): { refused?: TRefusalCause; remedy?: TRemedy; contract?: TContractRefusal } {
		const unread = this.partsOf(path).find((one) => !one.ok && one.refused?.cause === REFUSAL_CAUSE.unheld && verdictOf(one) === VERDICT.refuted);
		// A quantifier whose caller can't read each member of its domain has no part that determined its verdict.
		if (why === UNREAD && unread === undefined) return unreadRefusal();
		const part = unread ?? (why === "expired" ? this.firstFailedPart(path) : Array.isArray(why) ? this.results.get(keyOf(why)) : undefined);
		if (part === undefined || part.ok) return {};
		const { refused, remedy, contract } = part;
		return { ...(refused === undefined ? {} : { refused }), ...(remedy === undefined ? {} : { remedy }), ...(contract === undefined ? {} : { contract }) };
	}

	/** Why a node's verdict isn't proved: the part that determined it, with that part's own reason, or the reason the engine states. */
	private why(path: readonly number[], request: TCloseRequest, step: TFeatureStep): string {
		const { node, verdict, why } = request;
		const line = this.recordedLine(this.node(node).step);
		const expired = why === "expired";
		if (typeof why === "string" && !expired) return whyText(line, verdict, why);
		const part = expired ? this.firstFailedPart(path) : this.results.get(keyOf(why));
		if (expired && !this.failedAtEvent(path, step)) {
			const within = heldWithinRefusal(line, verdict, durationOf(step, this.openedArgs(path)));
			return part === undefined || part.ok ? within : `${within}, ${lastTimeSinceSaid(part.in, verdictOf(part))}: ${part.errorMessage}`;
		}
		if (part === undefined) return lineVerdictSaid(line, verdict);
		return `${lineVerdictSaid(line, verdict)}, since \`${part.in}\` is ${verdictOf(part)}${part.ok ? "" : `: ${part.errorMessage}`}`;
	}

	/** The results of a node's parts, in their order, up to the last part a proof of its statements reached. */
	private partsOf(path: readonly number[]): TStepResult[] {
		const parts: TStepResult[] = [];
		for (let part = this.results.get(keyOf([...path, 1])); part !== undefined; part = this.results.get(keyOf([...path, parts.length + 1]))) parts.push(part);
		return parts;
	}

	/** The first part of a node's statements that didn't hold, where one didn't. An attempt that stops at a part rewrites the
	 *  results up to that part, so the first part that failed is the last attempt's. */
	private firstFailedPart(path: readonly number[]): Extract<TStepResult, { ok: false }> | undefined {
		return this.partsOf(path).find((part): part is Extract<TStepResult, { ok: false }> => !part.ok);
	}

	/** Whether the statement that failed in the until `step` at `path` waits for an event. It returned once its event arrived or its limit passed, so
	 *  proving it again waits for no other event, and its own reason states which. */
	private failedAtEvent(path: readonly number[], step: TFeatureStep): boolean {
		const failed = statementsOf(step)[this.partsOf(path).findIndex((part) => !part.ok)];
		return failed !== undefined && waitsForEvent(failed);
	}

	/** The result of a node's last part, at which the proof of its statements ended. */
	private lastPart(path: readonly number[]): TStepResult {
		const part = this.partsOf(path).at(-1);
		if (part === undefined) throw this.differentBuilds("ends a step without the result of its last part");
		return part;
	}

	/** Reads a quantifier's members inside each context its bindings name, under the authority and read scope of a dispatched step,
	 *  and returns them as rows, or as partial where the caller can't read each one, or the read's refusal. */
	private async members(path: readonly number[], { node, bindings }: TNodeRequest): Promise<string> {
		try {
			const { members, partial } = await this.withinContexts(bindings, () => runNested(() => this.membersOf(path, node)));
			return `${partial ? "partial" : "rows"}(${list(members.map(atom))})`;
		} catch (caught) {
			return `refused(${atom(errorDetail(caught))})`;
		}
	}

	/** A quantifier's members, as the stages of the statement it ends select them from its domain, which ended by the quantifier's
	 *  start, by the value its variable binds. */
	private async membersOf(path: readonly number[], id: string): Promise<{ members: string[]; partial: boolean }> {
		const opened = this.opened.get(keyOf(path));
		if (opened === undefined) throw this.differentBuilds("reads the members of a quantifier it didn't open");
		const { domain } = quantifierOf(this.openedArgs(path));
		const { items, partial } = await this.ctx.world.shared.getDomainMembers(domain, opened.at, opened.step.listings === undefined ? [] : opened.step.listings);
		const byMember = new Map(items.map((item) => [String(boundValue(item)), item]));
		this.quantified.set(id, { domain, items: byMember });
		return { members: [...byMember.keys()], partial };
	}

	private ruleOf(outcome: string): TWaypointRule {
		const rule = this.rules.get(outcome);
		if (rule === undefined) throw this.differentBuilds(`requests the rule of the waypoint "${outcome}", which the line doesn't apply`);
		return rule;
	}

	/** The key of the application at a position, its outcome with the arguments it read, which the proof then holds by the position. */
	private keyOf(path: readonly number[], outcome: string): string {
		// A key is a string the rules compare, so its JSON is encoded to the characters an N3 string holds without escapes.
		const key = encodeURIComponent(JSON.stringify([outcome, this.openedArgsOf(path)]));
		this.keys.set(keyOf(path), key);
		return key;
	}

	/** The arguments the application at a position read, as a binding of its node: a reference to a record by the record's id, as a line states it, and another value by its text. */
	private openedArgsOf(path: readonly number[]): { name: string; value: string }[] {
		const { domains } = this.ctx.world;
		const stated = this.opened.get(keyOf(path))?.step.action.stepValuesMap;
		return Object.entries(this.openedArgs(path)).map(([name, value]) => {
			const domain = domains[normalizeDomainKey(domainOfTerm(stated?.[name]?.domain))];
			const refers = domain !== undefined && refTargetOf(domain, domains) !== undefined;
			return { name, value: refers ? ReferenceIdSchema.parse(value).id : textOfValue(value) };
		});
	}

	/** Proves the waypoint a node applies, as the waypoint effect requests: in a proof, the reasoner's proof of the waypoint as a
	 *  goal; under a negation, its proof alone; in ensure, its proof, and where that doesn't hold, its wayfare and its proof again;
	 *  and in a line run alone, its proof, and where that doesn't hold, its wayfare. Returns the verdict. The waypoint is judged by the lines of
	 *  the last proof, or by none where its wayfare alone reached its state. */
	private async waypoint(path: readonly number[], { mode, node, bindings }: TWaypointEffect): Promise<string> {
		const { rule } = this.node(node).step.action.step;
		if (rule === undefined) throw this.differentBuilds("requests the proof of a waypoint that a node doesn't apply");
		const session = (sessionMode: TSessionMode, base: number, opened?: TApplied) => {
			this.judgedBy.delete(keyOf(path));
			return waypointProof(this.reasoner, this.waypointHost(), path, {
				mode: sessionMode,
				node,
				outcome: rule.outcome,
				bindings,
				base,
				...(opened === undefined ? {} : { opened }),
			});
		};
		const proved = (verdict: TVerdict): string => `proved(${verdict})`;
		if (mode === APPLY_MODE.prove) return proved((await session(SESSION_MODE.prove, 0)).verdict);
		return await StatedRecords.within(this.ctx.world, async (records) => {
			if ((await this.open([...path], { node, bindings })) !== OPENED.opened) return proved(VERDICT.unknown);
			const opened = this.applied(path, node, rule.outcome);
			records.nameIn(this.node(node).step.action.step, this.openedArgs(path));
			const { ancestors } = this.scopeAt(path);
			const established = async (): Promise<{ verdict: TVerdict; why: TWhy }> => {
				if (ancestors.length >= MAX_APPLICATIONS) return { verdict: VERDICT.unknown, why: `depth(${MAX_APPLICATIONS})` };
				const hasProof = rule.proof.length > 0;
				// A waypoint without a proof is unknown, since only its wayfare reaches its state.
				if (!hasProof && (mode !== APPLY_MODE.run || rule.wayfare.length === 0)) return { verdict: VERDICT.unknown, why: "no_proof" };
				const first = hasProof
					? await session(mode === APPLY_MODE.ensure ? SESSION_MODE.judge : SESSION_MODE.check, 0, opened)
					: { verdict: VERDICT.refuted, why: "none", used: 0 };
				// U-DECISION: a negation reads a waypoint's proof as the check session states it, so `not that` holds where the proof is
				// refuted, while ensure's judge session leaves a refuted proof unknown.
				if (first.verdict === VERDICT.proved || mode === APPLY_MODE.check || rule.wayfare.length === 0) return first;
				const wayfare = await this.wayfare(path, rule, [...opened.bindings, ...bindings], first.used);
				this.judgedBy.delete(keyOf(path));
				if (mode === APPLY_MODE.run) return wayfare;
				// A line of the wayfare that doesn't hold, such as a create another caller's write refused, leaves the proof to
				// judge: where it holds now, the waypoint holds, and where it doesn't, the line's refusal is why.
				const again = await session(SESSION_MODE.judge, wayfare.used, opened);
				return wayfare.verdict === VERDICT.proved || again.verdict === VERDICT.proved ? again : { ...again, why: wayfare.why };
			};
			const { verdict, why } = await established();
			// The proof alone refutes a waypoint. Where a line of its wayfare didn't hold, that line's reason is why.
			const byProof = rule.proof.length > 0 && (mode === APPLY_MODE.check || rule.wayfare.length === 0);
			const unheld = byProof && verdict === VERDICT.refuted ? await this.withinContexts(bindings, () => runNested(() => this.unheldBy(path, why, records))) : undefined;
			await this.close([...path], { node, verdict: unheld === undefined ? verdict : VERDICT.unknown, why: verdict === VERDICT.proved ? "none" : why }, unheld);
			return proved(unheld === undefined ? verdict : VERDICT.unknown);
		});
	}

	/** Returns why the waypoint at a position is unknown where its proof was refuted and names a record that isn't held for the caller: a record its
	 *  arguments or a statement of its proof name, or one a part of it read and didn't find. A waypoint states something about the record, and
	 *  not that it's held. */
	private async unheldBy(path: readonly number[], why: TWhy, records: StatedRecords): Promise<TJudgedRefusal | undefined> {
		const { refused } = this.refusedBy(path, { why });
		const unread = refused?.cause === REFUSAL_CAUSE.unheld ? [{ label: refused.ref.persistedAs, id: refused.ref.id }] : [];
		const judged = await records.judged(actionRefuted(REFUTED_BY_PROOF), unread);
		return judged.ok || verdictOf(judged) === VERDICT.refuted ? undefined : judged;
	}

	/** Runs a waypoint's wayfare under its application, each line at the position after the last, in the scope of the position,
	 *  until a line doesn't hold. Returns its verdict, why, and the last position its lines took. */
	private async wayfare(path: readonly number[], rule: TWaypointRule, bindings: TBinding[], base: number): Promise<{ verdict: TVerdict; why: TWhy; used: number }> {
		const steps = this.heldSteps(rule.wayfare);
		let used = base;
		for (const step of steps) {
			used += 1;
			const position = [...path, used];
			const node = this.add({ step });
			const verdict = await this.lineVerdict(position, { node, bindings }, this.scopeAt(position));
			if (verdict !== VERDICT.proved) return { verdict, why: position, used };
		}
		return { verdict: VERDICT.proved, why: "none", used };
	}

	/** The application a node opened at a position: its key, which the proof then holds by the position, and its arguments. */
	private applied(path: readonly number[], node: string, outcome: string): TApplied {
		return {
			key: this.keyOf(path, outcome),
			bindings: [
				{ node, args: this.openedArgsOf(path) },
				{ node, within: [...path] },
			],
		};
	}

	/** What a waypoint session performs through this proof. */
	private waypointHost(): TWaypointHost {
		return {
			lines: (outcome) => this.proofLinesOf(outcome),
			scope: (path) => this.scopeAt(path),
			open: async (path, node, bindings) => {
				if ((await this.open([...path], { node, bindings: [...bindings] })) !== OPENED.opened) return OPENED.refused;
				const { rule } = this.node(node).step.action.step;
				if (rule === undefined) throw this.differentBuilds("opens an application of a node that doesn't apply a waypoint");
				return this.applied(path, node, rule.outcome);
			},
			call: (path, node, bindings, scope) => this.lineVerdict(path, { node, bindings: [...bindings] }, scope),
			close: async (path, node, verdict, why) => {
				await this.close([...path], { node, verdict, why });
			},
		};
	}

	/** The lines of a waypoint's proof, each an outcome its application applies or a step it calls, by a node of this proof. */
	private proofLinesOf(outcome: string): readonly TProofLine[] {
		const held = this.proofLines.get(outcome);
		if (held !== undefined) return held;
		const steps = this.heldSteps(this.ruleOf(outcome).proof);
		const lines = steps.map((step): TProofLine => {
			const { rule } = step.action.step;
			if (step.action.step.reading !== READING.apply || rule === undefined) return { kind: "call", node: this.add({ step }) };
			this.rules.set(rule.outcome, rule);
			return { kind: "apply", node: this.add({ step }), outcome: rule.outcome };
		});
		this.proofLines.set(outcome, lines);
		return lines;
	}

	/** The soonest time an until open above `path` ends at, which a step that waits for an event waits until at most, or undefined where none is open. */
	private deadlineAbove(path: readonly number[]): number | undefined {
		const ends = path.flatMap((_, depth) => {
			const opened = this.opened.get(keyOf(path.slice(0, depth)));
			return opened?.step.action.step.reading === READING.until ? [opened.at + durationOf(opened.step, this.openedArgs(path.slice(0, depth)))] : [];
		});
		return ends.length === 0 ? undefined : Math.min(...ends);
	}

	/** Waits once for an until whose statements don't hold yet. Throws where the node the engine names isn't the until open at
	 *  its position, since the engine and the proof then disagree about the proof. */
	private async wait(path: number[], request: { node: string }): Promise<string> {
		const opened = this.opened.get(keyOf(path));
		const { reading } = this.node(request.node).step.action.step;
		if (opened?.node !== request.node || reading !== READING.until) throw this.differentBuilds(TRIES_AGAIN_UNTIL);
		const { clock } = this.ctx.world;
		if (clock.now() >= opened.at + durationOf(opened.step, this.openedArgs(path))) return "expired";
		if (this.failedAtEvent(path, opened.step)) return "expired";
		await clock.wait(UNTIL_RETRY_MS);
		this.judgedBy.delete(keyOf(path));
		return "again";
	}

	/** The result of a step's statements: the result of the first that isn't proved, or of the last. */
	statementsResult(count: number): TStepResult {
		for (let position = 1; position <= count; position++) {
			const result = this.results.get(String(position));
			if (result === undefined) throw this.differentBuilds(`ends without the result of its statement ${position}`);
			if (!result.ok || position === count) return result;
		}
		throw this.differentBuilds("ends before its first statement");
	}

	/** Whether the line's own node is open, so a proof that stops ends the line's record with its cause. */
	lineOpen(): boolean {
		return this.opened.has(keyOf([])) && !this.results.has(keyOf([]));
	}

	/** Ends each record the proof left open when it stopped on an exception, innermost first, as unknown with the cause, which
	 *  names the line, and returns the cause. */
	async stopped(caught: unknown): Promise<string> {
		const errorMessage = caught instanceof DifferentBuilds ? caught.message : `The proof of \`${this.recordedLine(this.line)}\` stopped: ${errorDetail(caught)}`;
		const depth = (key: string): number => (key === "" ? 0 : key.split(".").length);
		const open = [...this.opened.entries()].filter(([key]) => !this.results.has(key)).sort(([a], [b]) => depth(b) - depth(a));
		for (const [key, opened] of open) {
			opened.close({ ok: false, errorMessage });
			this.results.set(key, await opened.dispatched);
		}
		return errorMessage;
	}

	/** The line's result: the result of its own call, or of its node. */
	result(): TStepResult {
		const result = this.results.get("");
		if (result === undefined) throw this.differentBuilds("ends without the line's result");
		return result;
	}
}

/** The term a step's line writes for a parameter of a written domain, such as a statement or a quantifier's variable. */
function writtenTerm(step: TFeatureStep, name: string): string {
	const value = step.action.stepValuesMap?.[name];
	if (value === undefined)
		throw new Error(`\`${step.in}\` gives no value for {${name}}, which the step needs. Add it to the line, and to the step's pattern if the pattern has no placeholder for it.`);
	return value.term;
}

/** The statements a step holds, in the order its line states them. */
const statementsOf = (step: TFeatureStep): TFeatureStep[] => [...step.statements.values()].flat();

/** Whether a statement waits for an event: its step declares it, or it wraps statements that each do, as a qualifier's step does. */
function waitsForEvent(step: TFeatureStep): boolean {
	const held = statementsOf(step);
	return step.action.step.waitsForEvent === true || (held.length > 0 && held.every(waitsForEvent));
}

/** The length of time the line of an until states, in milliseconds, from the values its step read. */
function durationOf(step: TFeatureStep, args: TStepArgs): number {
	const ms = Number(args[UNTIL_DURATION]);
	if (!Number.isFinite(ms)) throw new Error(untilWithoutDuration(step.in));
	return ms;
}

/** The proofs the engine of this process has started, so each holds an id of its own until it completes. */
let proofs = 0;

/** Proves a term to its end, performing each effect it needs, and removes what the engine holds for it. Returns how it ended. */
export async function proved(engine: TLogicEngine, term: string, perform: (need: Extract<TProofState, { need: string }>) => Promise<string>): Promise<TProofState> {
	proofs += 1;
	const top = `q${proofs}`;
	try {
		let outcome = engine.prove(top, term);
		while ("need" in outcome) outcome = engine.resume(top, await perform(outcome));
		return outcome;
	} finally {
		engine.forget(top);
	}
}

/** Why a context that threw as it opened didn't open: the cause and remedy of the refusal it threw, or else the failure's message. */
function contextThrew(caught: unknown): TContextRefusal {
	const { refused, remedy } = carriedRefusal(caught);
	return refused === undefined || remedy === undefined ? { refused: errorDetail(caught) } : { refused, remedy };
}

/** The error of a context that didn't open, which `contextThrew` reads as the same refusal. */
const contextError = (opening: TContextRefusal): Error => ("remedy" in opening ? refusalError(opening) : new Error(opening.refused));

/** The failed result of a step whose context didn't open: its refusal, with its cause and remedy where it states them. Its statements don't run, so its verdict is unknown. */
const contextRefused = (opening: TContextRefusal): TActionResult => ("remedy" in opening ? refusedResult(opening) : actionNotOK(opening.refused));

/** Why a statement didn't hold: the failed step's cause and remedy, where it states them, its seqPath and what it found, which are its products. */
function refusalOf(failed: TStepResult & { ok: false }): TRefusal {
	const at = { seqPath: formatSeqPath(failed.seqPath), ...(failed.products === undefined ? {} : { found: failed.products }) };
	return failed.refused === undefined || failed.remedy === undefined ? { cause: FAILED_CAUSE, ...at } : { ...failed.refused, remedy: failed.remedy, ...at };
}

/** The prover of an engine, which proves a permission's containment through the reasoner and checks a call against its step's
 *  contract over the rules of the relations `steppers` declare and of each field their types state every member has. */
export function proverOf(engine: TLogicEngine, reasoner: TReasoner, steppers: readonly AStepper[]): TProver {
	const checkContract = contractChecks(checkedRelations(steppers), reasoner, engine);
	const claimChecks = translatedChecks(reasoner, engine);
	return {
		checkContract,
		exceeding: async (candidate, bound) => (await containment(reasoner, candidate, bound)).exceeds,
		entailed: (world, expression) =>
			new ClassExpressionClaims({ reasoner, store: world.shared.getStore(), domains: world.domains, records: world.runtime.records }).entailedMembers(expression),
		assumedClaims: (world, written) =>
			assumedClaims(
				{ reasoner, store: world.shared.getStore(), domains: world.domains, records: world.runtime.records },
				written,
				async (record, quoting) => {
					const call = { parameters: { record: referenceTo(record.label, record.id) }, principal: ACTUALITY_PRINCIPAL };
					const { verdicts, facts } = await checkContract(world, anchorCurrentCheck("record", quoting), call);
					return { ...itemAt(verdicts, 0), facts };
				},
				claimChecks,
			),
		prove: async (ctx, line) => {
			const proof = new Proof(ctx, reasoner, line);
			let term: string;
			try {
				term = await proof.termOf(line);
			} catch (caught) {
				// A line whose term doesn't build ends unknown with the reason. Dispatch checks its caller's capability first,
				// so a call its caller may not make returns only its refusal.
				return await dispatchStep(ctx, line, () => Promise.resolve({ ok: false, errorMessage: errorDetail(caught) }));
			}
			try {
				await proved(engine, term, (need) => proof.perform(need));
			} catch (caught) {
				// A refusal of the line's own call reaches the line's caller. An exception within a node the line opened fails the
				// line with its cause, and the features after it run.
				if (!proof.lineOpen()) throw caught;
				await proof.stopped(caught);
			}
			return proof.result();
		},
		proveStatements: async (ctx, parent, statements, targetHostId) => {
			if (statements.length === 0) return { ok: true };
			const segments = statements.map(() => itemAt(nextSeqPath(ctx.world, parent.seqPath), parent.seqPath.length));
			const proof = new Proof(ctx, reasoner, parent, { segments, ...(targetHostId === undefined ? {} : { targetHostId }) });
			let terms: string[];
			try {
				terms = await Promise.all(statements.map((statement) => proof.termOf(statement)));
			} catch (caught) {
				return { ok: false, errorMessage: errorDetail(caught) };
			}
			try {
				await proved(engine, `all(${list(terms)})`, (need) => proof.perform(need));
			} catch (caught) {
				return { ok: false, errorMessage: await proof.stopped(caught) };
			}
			return proof.statementsResult(statements.length);
		},
	};
}
