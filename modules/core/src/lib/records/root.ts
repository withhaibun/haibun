/**
 * The composition root of the records area: the ports of the read of the staleness of records and of task states over a store, which
 * reads at the call in force and reads whether a flagged record was written again as the instance (`staleInvalidations`), and the
 * ports of the staleness engine over the store that states itself as its store, which reads dependents as the instance and evaluates a
 * standing query as a reader at its level.
 */
import type { TWorld } from "../actuality/domains/world.js";
import { readAction, type TAction } from "../domains/actions.js";
import { callerAt, readerAt, readLevel, runInCall, runReadingAsTheInstance } from "../domains/capability-context.js";
import { holdsSuiteStore, suiteRunsStoreOf } from "./domains/suite.js";
import type { TTaskStatesPorts } from "./pipelines/task-states.js";
import type { TStalenessPorts } from "./pipelines/staleness.js";
import { stalenessStoreOf } from "./domains/write-queues.js";
import type { TRecordStatesPorts } from "../actuality/ports.js";

/** The ports of the read of the staleness of records over `store`, whose types `domains` declare. */
export const staleRecordsPorts: TRecordStatesPorts = (store, domains) => ({ store, domains, asInstance: runReadingAsTheInstance });

/** The ports of the read of task states over the store of `world`, with those over the suite's store where `world` opened one beside
 *  its own, so a task's verdict reads the tests a suite's runs asserted. */
export const taskStatesPorts = (world: TWorld): TTaskStatesPorts => ({
	...staleRecordsPorts(world.shared.getStore(), world.domains),
	...(holdsSuiteStore(world) ? { suite: staleRecordsPorts(suiteRunsStoreOf(world), world.domains) } : {}),
	...declaredFilesOf(world),
});

/** The files port of the read of task states, where the runtime of `world` holds its declared sources. */
const declaredFilesOf = ({ runtime: { declaredSources } }: TWorld): Pick<TTaskStatesPorts, "files"> =>
	declaredSources === undefined
		? {}
		: { files: { repositoryPath: (path) => declaredSources.line({ path, lineNumber: 1 })?.path, workingPath: (path) => declaredSources.workingPath(path) } };

/** Returns the engine's ports over the store that states itself as the staleness store of `world`, whose standing queries `evaluate`
 *  evaluates and whose step cells `redispatch` dispatches again. A read of dependents runs as the instance, and a reader at a level runs
 *  as a caller that holds that level's read alone. */
export function stalenessPorts(
	world: TWorld,
	{ evaluate, declaredStatements, redispatch }: Pick<TStalenessPorts, "evaluate" | "declaredStatements" | "redispatch">,
): TStalenessPorts {
	return {
		store: stalenessStoreOf(world).store,
		domains: world.domains,
		now: () => new Date(world.clock.now()),
		atLevel: (level, work) => runInCall(readerAt(level), work),
		asInstance: (read) => runReadingAsTheInstance(read),
		evaluate,
		declaredStatements,
		redispatch,
	};
}

// X-DECISION: a combinator or a waypoint requires the action of its own name, which a reader at a level doesn't hold. The evaluation of
// a standing query holds the read at the level of the call in force and the action of each combinator and waypoint its statement reads
// through, which the read rule found to act through reads alone, so it holds no action that changes a record.
/** Runs `work` as a reader at the level of the call in force that also holds `through`, the actions of the combinators and the
 *  waypoints a read statement reads through. Where `askedIn` names a Note, the step cell the statement is dispatched for, each step
 *  `work` runs states that it replies to the cell. */
export const readingThrough = <T>(through: readonly TAction[], work: () => Promise<T>, askedIn?: string): Promise<T> =>
	runInCall(callerAt({ held: [readAction(readLevel()), ...new Set(through)], principal: undefined, ...(askedIn === undefined ? {} : { askedIn }) }), work);

/** Runs `within` over the staleness store of `world` and returns its value with the keys of the store's reads while it ran, held apart
 *  from the trace of the feature that runs beside it. */
export const readingKeys = <T>(world: TWorld, within: () => Promise<T>): Promise<{ readonly value: T; readonly readKeys: readonly string[] }> =>
	stalenessStoreOf(world).readingKeys(within);

/** The files of a suite whose records an actuality reads. */
export { suiteFiles } from "./adapters/suite-files.js";

/** The ports of the read of a suite's runs over the store of `world` that holds them. */
export const suiteRunsPorts = (world: TWorld): TTaskStatesPorts => staleRecordsPorts(suiteRunsStoreOf(world), world.domains);
