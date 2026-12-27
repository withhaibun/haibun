/**
 * The ports and lanes of a suite, a JSON file whose `configs` lists configs in the order they run, each a directory that holds its
 * config.json or a config's .json file, by its path from the suite's directory. A suite is the one place that selects configs, so a config
 * that needs a service or a model runs where a person names it, and a suite that CI runs leaves it out. Core's `records/domains/suite.ts`
 * declares the suite's schema.
 */
import { OPTION_DRY_RUN } from "@haibun/core/run-policy/domains/run-policy.js";

/** Whether a command line rehearses: it runs no feature, so it writes nothing, opens no port and starts no browser. */
export const rehearses = (args: readonly string[]): boolean => args.includes(OPTION_DRY_RUN) || args.includes(OPTION_LIST);

/** The option that prints a suite's configs as a JSON array in place of running them, which a CI matrix reads. */
export const OPTION_LIST = "--list";

/** The configs of a suite that run one after another, in the order the suite lists them, the ports they open, the directories
 *  their configs state they write beside their own (`writes`), the files of the configs that leave what they read (`informedBy`), and the instances its configs start (`instances`): each config of the
 *  lane, and every instance config and space template its directory declares. A suite runs its lanes at once.
 *  The configs of one directory share their actualities file and their captures, and a later one can read what an earlier one
 *  wrote, so they form one lane. */
export type TLane = { configs: string[]; files: readonly string[]; informedBy: readonly string[]; ports: readonly number[]; writes: readonly string[]; instances: number };

/** The processors one instance holds while its config runs: the CLI process it forks loads its steppers and opens its store, and the steps
 *  that drive it query that store and warm a browser or a client beside it. A suite runs as many instances at once as its host's processors hold. */
export const PROCESSORS_PER_INSTANCE = 2;

/** The processors a lane holds while it runs: what one instance takes, for every instance its configs declare. */
export const laneStartCost = (lane: TLane): number => lane.instances * PROCESSORS_PER_INSTANCE;

/** Returns the lanes a suite may start now, in the order it starts them: the waiting lane that declares most instances first, then each
 *  that fits the processors `held` leaves of the host's `capacity`, the lighter ones filling what a heavier one leaves. The suite orders by
 *  instances so a config that launches several at once has the host while they run, rather than sharing it with every other config's
 *  instances. Returns none where every waiting lane needs more than the host leaves and others still hold theirs. Where nothing holds a
 *  processor and the lane that declares most instances still doesn't fit, it returns that lane alone: it waits for an empty host, not forever. */
export const startOrder = (waiting: readonly TLane[], held: number, capacity: number): TLane[] => {
	const byCost = [...waiting].sort((a, b) => laneStartCost(b) - laneStartCost(a));
	const [heaviest] = byCost;
	if (heaviest !== undefined && held === 0 && laneStartCost(heaviest) > capacity) return [heaviest];
	const fitting: TLane[] = [];
	let left = capacity - held;
	for (const lane of byCost) {
		const cost = laneStartCost(lane);
		if (cost > left) continue;
		fitting.push(lane);
		left -= cost;
	}
	return fitting;
};

/** How far above a stated port a config's features listen. A feature derives the ports of the instances and the containers it starts
 *  from its own port, up to 20 above it (a federation's peer instances and their containers). */
export const DERIVED_PORT_SPAN = 21;

/** Whether two lanes can open one port or write one directory, so they run one after the other. */
export const lanesCollide = (a: TLane, b: TLane): boolean =>
	a.ports.some((port) => b.ports.some((other) => Math.abs(port - other) < DERIVED_PORT_SPAN)) || a.writes.some((written) => b.writes.includes(written));
