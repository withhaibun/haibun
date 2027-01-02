/**
 * The staleness engine (reactive-proof-graph.md, "Design note: the staleness engine") over the store that states itself as its store,
 * which writes each registered queue within the transaction of a write. A write of a record that a derivation depends on, or that a
 * standing query read, joins the engine's queue within the write's transaction. The engine's ticker flags each derivation of the written
 * record stale, transitively and within its bounds, and evaluates each standing query again as a reader at the standing query's level,
 * so its verdict, its EARL assertion and the announcement of a change of it state that level alone. A flagged step cell whose statement
 * is a read is dispatched again as a reader at the cell's level, as a step whose record replies to the cell.
 */
import { OPTION_CATEGORY } from "../domains/base-options.js";
import { AStepper, declareSteps, type IHasCycles, type IHasOptions } from "../steps/domains/stepper.js";
import { actionOKWithProducts, getStepperOption, intAtLeastOrError, actionRefuted } from "../domains/util.js";
import { constructorName } from "../domains/constructor-name.js";
import { Access } from "../domains/resources.js";
import { actionsToReadAndWrite, requiredAction, widening, type TAction } from "../domains/actions.js";
import { writingAsCycle } from "../domains/capability-context.js";
import { DOMAIN_READ_STATEMENT } from "../domains/domains.js";
import { REFUSAL_CAUSE } from "../domains/refusal.js";
import { DOMAIN_INDIVIDUAL_ADDRESS, individualRemedy, type TIndividualAddress } from "../domains/references.js";
import { refusedResult, actionRefused, carriedRefusal, PROVE_KEY } from "../transport/domains/rpc-wire.js";
import { fieldRefusal } from "../domains/refusal-terms.js";
import { writingPrincipal } from "../pipelines/principal.js";
import { recordChange } from "../steps/domains/contract.js";
import type { TFeatureStep } from "../steps/domains/stepper.js";
import { StatementLines, statementOf } from "../steps/pipelines/statement-asts.js";
import { featureStepOfStatement, refuseUnread } from "../actuality/pipelines/resolver.js";
import { proveClaimed, stepperContext } from "../actuality/pipelines/step-dispatch.js";
import { allocateSyntheticSeqPath } from "../domains/host-id.js";
import type { TStatedStatement } from "../steps/domains/statement-value.js";
import type { TNote } from "../domains/note-domain.js";
import type { TWorld } from "../actuality/domains/world.js";
import type { TTickerDeclaration, TTickerRun } from "../domains/urakata.js";
import { DOMAIN_INVALIDATION, INVALIDATION_DOMAINS, INVALIDATION_LABEL, STALENESS_TICKER_ID, STANDING_QUERY_LABEL, type TStandingQuery } from "./domains/invalidation.js";
import {
	STALENESS_TYPES,
	evaluateAtRegistration,
	invalidationOfRemoval,
	invalidationOfWrite,
	staleInvalidation,
	watchedQuery,
	stalenessTick,
	type TEvaluation,
	type TRedispatch,
	type TStalenessPorts,
	type TStalenessTick,
	type TStepCell,
} from "./pipelines/staleness.js";
import type { TQueueAt } from "./pipelines/queue.js";
import { earlDomainDefinitions } from "../domains/earl.js";
import { providesWaypoints } from "../domains/goal-resolution.js";
import { WaypointQueries } from "../actuality/pipelines/waypoint-queries.js";
import { QUEUE_UPDATES } from "./domains/queue-updates.js";
import { declaredPathOf } from "../actuality/pipelines/waypoint-cycles.js";
import { VERDICT, verdictOf, type TActionResult } from "../domains/protocol.js";
import { holdWriteQueue } from "./domains/write-queues.js";
import { runEngineWrite } from "./domains/engine-writes.js";
import { roundsUntil } from "../domains/pacing.js";
import { readingKeys, readingThrough, stalenessPorts } from "./root.js";
import { writeAll } from "./pipelines/write-many.js";
import { WRITE_VERB } from "./domains/unit.js";
import { stepRecordOf } from "../actuality/domains/seq-path.js";
import { DOMAIN_STANDING_QUERY_NAME, STALENESS_STEP_DOMAINS } from "./domains/staleness-steps.js";

/** The option naming how many milliseconds pass between ticks of the engine. */
const TICK_MS_OPTION = "TICK_MS";
/** The interval between ticks, which TICK_MS declares as its default: a second, so a page reads a derivation's staleness and a standing query's
 *  verdict within about a second of the write. */
const STALENESS_TICK_MS = 1_000;
/** How long one tick runs before it is ended: the hold of one attempt, so a slow standing query doesn't hold the engine. */
const STALENESS_TICK_TIMEOUT_MS = 60_000;

/** What the engine writes as its own act within a write's transaction: the write's invalidation. */
const QUEUE_CHANGES = [recordChange(INVALIDATION_LABEL)];
/** The placeholder of `watch` that holds the statement a standing query evaluates, which a refusal of the statement names. */
const WATCHED = "statement";
/** The issue of a `watch` that states more or fewer statements than one. */
const ONE_STATEMENT = "one-statement";
/** The field of a step cell that holds the statement it dispatches, which a refusal of the statement names. */
const CELL_STATEMENT = "statement" satisfies keyof TNote;

export class StalenessStepper extends AStepper implements IHasOptions, IHasCycles {
	description = "Flags each record derived from an edited record stale, and evaluates each standing query again after a write it read, within its subscriber's read level.";
	private steppers: AStepper[] = [];

	options = {
		[TICK_MS_OPTION]: {
			base: OPTION_CATEGORY.run,
			desc: "The milliseconds between ticks of the staleness engine. 0 leaves the engine unticked, so a queued invalidation waits for a tick to be started.",
			default: String(STALENESS_TICK_MS),
			parse: (input: string) => intAtLeastOrError(input, 0),
		},
	};

	steps = declareSteps({
		watch: {
			gwta: `watch {name: ${DOMAIN_STANDING_QUERY_NAME}} for {${WATCHED}: ${DOMAIN_READ_STATEMENT}}`,
			description:
				"Registers a read statement as a standing query, under a name. The query is stored at the level the call writes at, which is the caller's read level unless the line states another or the name is read at a more confidential one, and the statement is evaluated as a reader at that level. The staleness engine evaluates the statement immediately, and again each time a record that its last evaluation read is written. Returns the standing query's address. The statement must only read: one that acts, waits or runs a waypoint's wayfare is rejected. Registering a name the caller has already used replaces the earlier statement.",
			contract: { products: DOMAIN_INDIVIDUAL_ADDRESS, changes: [recordChange(STANDING_QUERY_LABEL)] },
			action: ({ name, statement }) => this.watched(name, statement),
		},
		isStale: {
			readsRecordsAt: Access.unrestricted,
			gwta: `{record: ${DOMAIN_INDIVIDUAL_ADDRESS}} is stale`,
			// X-DECISION: the approved pattern starts with its placeholder, so each line that ends with `is stale` matches it, such as
			// `not that {record} is stale`, `given {what} as {record} is stale` or `variable {what} is stale`. Another step takes such a
			// line, as `{value} is in {domain}` leaves a quantifier's line to the quantifier.
			fallback: true,
			description:
				"Holds when the record is stale: a record it depends on was written, and it hasn't been written again since. Returns the latest invalidation of the record that the caller's read level allows. Is refuted when the record is current. Is unknown when the store doesn't hold the record for the caller, and when the caller doesn't read every record and reads no invalidation of it, since a record it can't read can have made it stale.",
			contract: { products: DOMAIN_INVALIDATION },
			action: ({ record }) => this.stale(record),
		},
	});

	cycles = {
		getConcerns: () => ({
			domains: [...INVALIDATION_DOMAINS, ...earlDomainDefinitions, ...STALENESS_STEP_DOMAINS],
			updates: QUEUE_UPDATES,
			tickers: [this.ticker()],
			phrases: { watch: "watch", isStale: "is stale" },
		}),
	};

	/** Registers the engine's queue beside the world, so a committed write that a derivation or a standing query reads joins the queue
	 *  within the transaction that wrote it. The queue's record is written as this stepper's act, so the step that wrote the record
	 *  isn't held to it. */
	async setWorld(world: TWorld, steppers: AStepper[]): Promise<void> {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
		const name = constructorName(this);
		holdWriteQueue(world, name, {
			needed: (unit) => invalidationOfWrite(this.ports(), unit),
			neededOfRemoval: (removal) => invalidationOfRemoval(this.ports(), removal),
			write: (node, write) => runEngineWrite(() => writingAsCycle(name, QUEUE_CHANGES, () => write(node))),
		});
	}

	/** Evaluates the standing query the store holds at `id` where it states no verdict yet, as its subscriber registers it: a caller that
	 *  reads the verdict of a query it registered in the next breath is served by its own call, and the engine's tick holds the schedule of
	 *  every later evaluation. Where the query holds no verdict to state, the query, and the store without one, are left as they are. */
	async evaluateRegisteredQuery(id: string): Promise<void> {
		await evaluateAtRegistration(this.ports(), id);
	}

	/** The engine's ports over the world's staleness store, whose standing queries and step cells dispatch to the steps of the world's steppers. */
	private ports(): TStalenessPorts {
		const world = this.getWorld();
		const rules = (outcome: string) => this.steppers.filter(providesWaypoints).flatMap((stepper) => stepper.declaredWaypointRules(outcome));
		return stalenessPorts(world, {
			evaluate: (query) => this.evaluated(query),
			declaredStatements: (outcome) => new WaypointQueries(world, this.steppers).statementsOf(rules(outcome)),
			redispatch: (cell) => this.redispatched(cell),
		});
	}

	/** Registers the standing query `name` of the caller, the principal it proved or the instance's own, for the one statement `statements`
	 *  holds, at the level the call writes at, evaluates it, and returns its address. The record holds the statement as data with the canonical line it renders as. A caller that didn't
	 *  prove a key is refused, with the remedy of proving one. */
	private async watched(name: string, statements: readonly TFeatureStep[]): Promise<TActionResult> {
		const [watched, ...others] = statements;
		if (watched === undefined || others.length > 0) return refusedResult(fieldRefusal(WATCHED, ONE_STATEMENT));
		const world = this.getWorld();
		const subscriber = writingPrincipal(world);
		if (subscriber === undefined) return actionRefused({ cause: REFUSAL_CAUSE.unproven }, PROVE_KEY);
		const statement = statementOf(watched, world.domains);
		const stated = new StatementLines(world, this.steppers).stated(statement);
		const ports = this.ports();
		const node = await watchedQuery(name, stated, subscriber, ports.now(), declaredPathOf(world, watched.source));
		const [id] = await runEngineWrite(() => writeAll(ports.store, [{ verb: WRITE_VERB.merge, node }]));
		if (id === undefined) throw new Error(`the store didn't return the id of the standing query "${name}" it wrote`);
		await evaluateAtRegistration(ports, id);
		return actionOKWithProducts({ persistedAs: STANDING_QUERY_LABEL, id });
	}

	/** Returns the invalidation that states `record` stale to the call in force, or a refuted result whose remedy opens the record. */
	private async stale(record: TIndividualAddress): Promise<TActionResult> {
		const stale = await staleInvalidation(this.ports(), { label: record.persistedAs, id: record.id });
		if (stale !== undefined) return actionOKWithProducts(stale);
		return actionRefuted(`the ${record.persistedAs} "${record.id}" isn't stale: no record it depends on was written after it`, { remedy: individualRemedy(record) });
	}

	/** Dispatches the statement `query` holds to the step that proves it, as a recorded step, and returns its verdict with its cause
	 *  where it isn't proved, the keys the store read while it ran, and the record of its step. Throws the refusal of a statement that
	 *  isn't a read, as a standing query written without `watch` may hold, before a step of it runs. */
	private async evaluated(query: TStandingQuery): Promise<TEvaluation> {
		const world = this.getWorld();
		const { seqPath, step } = this.statementStep(query.statement);
		const held = this.heldThrough(step, query.statement.line, WATCHED);
		const proved = () => proveClaimed(stepperContext(world, this.steppers), step);
		const { value, readKeys } = await readingKeys(world, () => readingThrough(held, proved));
		const verdict = verdictOf(value);
		const evaluated = { readKeys, step: stepRecordOf(world.tag, seqPath) };
		if (verdict === VERDICT.proved) return { verdict, ...evaluated };
		return { verdict, cause: value.ok ? `${query.statement.line} holds as ${verdict}` : value.errorMessage, ...evaluated };
	}

	/** Dispatches the statement the step cell `cell` holds again, within the call in force, as a recorded step whose record replies to the
	 *  cell, and returns its record. Returns the refusal of a statement that isn't a read: where its step's contract states the
	 *  changes it writes, the action the step requires, which a reader doesn't hold, and else the read rule's refusal. */
	private async redispatched(cell: TStepCell): Promise<TRedispatch> {
		const world = this.getWorld();
		const { seqPath, step } = this.statementStep(cell.statement);
		const held = this.readHeld(step, cell.statement.line);
		if ("refused" in held) return held;
		await readingThrough(held.through, () => proveClaimed(stepperContext(world, this.steppers), step), cell.id);
		return { step: stepRecordOf(world.tag, seqPath) };
	}

	// A step cell whose step's contract states the changes it writes isn't dispatched again by the engine.
	// A dispatch as a reader at the cell's level doesn't hold the action the step requires, and the engine doesn't hold the cell's author's
	// delegation. The refusal names the action as `lacks-action` with a `request` remedy, the cell stays flagged, and the cell's control
	// dispatches it again under the person's own proof.
	/** The actions a read of `step`, a step cell's statement `line`, holds through, or the refusal of a statement that isn't a read. */
	private readHeld(step: TFeatureStep, line: string): { readonly through: TAction[] } | Extract<TRedispatch, { readonly refused: unknown }> {
		const { action } = step;
		if ((action.step.contract?.changes ?? []).length > 0) return widening(requiredAction(action.stepperName, action.actionName, action.step));
		try {
			return { through: this.heldThrough(step, line, CELL_STATEMENT) };
		} catch (e) {
			const { refused, remedy } = carriedRefusal(e);
			if (refused === undefined || remedy === undefined) throw e;
			return { refused, remedy };
		}
	}

	/** The step `stated` dispatches to, at a path of its own outside every feature. */
	private statementStep(stated: TStatedStatement): { readonly seqPath: number[]; readonly step: TFeatureStep } {
		const world = this.getWorld();
		const seqPath = allocateSyntheticSeqPath(world);
		return { seqPath, step: featureStepOfStatement(stated, this.steppers, world.domains, undefined, seqPath) };
	}

	/** The actions of the combinators and the waypoints `step`, the statement `line` of the placeholder `field`, reads through. Throws the
	 *  read rule's refusal of a statement that isn't a read. */
	private heldThrough(step: TFeatureStep, line: string, field: string): TAction[] {
		return refuseUnread(line, field, [step], this.steppers).map(({ action }) => requiredAction(action.stepperName, action.actionName, action.step));
	}

	/** Attempts the due invalidations, then the due standing queries, once. */
	tick(at: TQueueAt): Promise<TStalenessTick> {
		return stalenessTick(this.ports(), at);
	}

	/** The milliseconds between ticks the options state. */
	private tickMs(): number {
		return Number(getStepperOption(this, TICK_MS_OPTION, this.getWorld()));
	}

	/** The ticker that attempts the due invalidations and standing queries, ticking every TICK_MS milliseconds. */
	private ticker(): TTickerDeclaration {
		return {
			id: STALENESS_TICKER_ID,
			description: "The staleness engine: it flags as stale the records that depend on each written record, and evaluates again each standing query that read a written record",
			targetCollection: [...STALENESS_TYPES],
			startsIn: () => this.tickMs() > 0,
			run: () => this.tickerRun(),
		};
	}

	/** What the ticker ticks: its interval, the actions its tick holds and its timeout. */
	private tickerRun(): TTickerRun {
		const intervalMs = this.tickMs();
		const now = () => new Date(this.getWorld().clock.now());
		return {
			intervalMs,
			keepAlive: true,
			needs: actionsToReadAndWrite(Access.confidential, [Access.confidential]),
			tickTimeoutMs: STALENESS_TICK_TIMEOUT_MS,
			tick: async ({ signal }) => {
				await this.tick({ now, signal, startsRoundsUntil: roundsUntil(now, intervalMs) });
			},
		};
	}
}

export default StalenessStepper;
