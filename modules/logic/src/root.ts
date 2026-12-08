/**
 * The logic area's composition root: the engine port and the reasoner port, each made once per process on its first request.
 * The engine's runtime starts in about 100 ms and every actuality of the process proves through it. Every reasoning of the
 * process waits its turn at the same reasoner, whose one runtime serves each session.
 */
import { eyeReasoner } from "./adapters/eye.js";
import { workerPool } from "@haibun/core/lib/workers/adapters/piscina-pool.js";
import { ruleLibrary } from "./adapters/rule-library.js";
import { startSwipl } from "./adapters/swipl.js";
export { declareVocabularies } from "./adapters/vocabulary-library.js";
/** The ports of a read of task states over the world's store, for the waypoints of the unification, of the runs of a suite over the store that
 *  holds them, and the files of a suite. */
export { suiteFiles, suiteRunsPorts, taskStatesPorts } from "@haibun/core/lib/records/root.js";
import type { TLogicEngine, TReasoner } from "./ports.js";

let started: Promise<TLogicEngine> | undefined;
let reasoning: TReasoner | undefined;

/** Returns the process's engine, starting it on the first request. */
export const logicEngine = (): Promise<TLogicEngine> => {
	if (started === undefined) started = startSwipl();
	return started;
};

/** Returns the process's reasoner, making it on the first request. */
export const reasoner = (): TReasoner => {
	if (reasoning === undefined) reasoning = { ...eyeReasoner(workerPool()), rules: ruleLibrary() };
	return reasoning;
};
