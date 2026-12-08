/**
 * The engine's write path. A type whose topology states `writtenByEngine` holds what an engine keeps to do its work, as the staleness
 * engine's invalidations and standing queries hold their verdicts and their queue's state. Its records are written only within
 * `runEngineWrite`, which the engine's own code calls around its writes, and every store refuses a write or a removal of one outside
 * it: a generic create, update, merge, delete or import of such a record would state a verdict or a queue's state that no evaluation
 * made. The path is its own asynchronous context, apart from the call in force, so a step the engine runs, as an evaluation's
 * statement, writes outside it (`runOutsideEngineWrite`).
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { typeCollectionRemedy } from "../../domains/typed-links.js";
import { CausedRefusal } from "../../transport/domains/rpc-wire.js";
import { NODE_KEY } from "./unit.js";

const engineWrites = new AsyncLocalStorage<boolean>();

/** Runs `within` on the engine's write path, where a store writes and removes records of a type the engine alone writes. */
export const runEngineWrite = <T>(within: () => T): T => engineWrites.run(true, within);

/** Runs `within` off the engine's write path, as a step the engine runs does. */
export const runOutsideEngineWrite = <T>(within: () => T): T => engineWrites.run(false, within);

/** Why a write of a record of a type the engine alone writes is refused outside the engine's path. */
export const ENGINE_WRITE_ISSUE = "written-by-engine";

/** Throws for a write or a removal of the `label` record `id` outside the engine's write path, where its type's declaration states
 *  `writtenByEngine`. The remedy opens the type's records, which a reader reads. */
export function refuseEngineWrite(declaration: { readonly writtenByEngine?: true } | undefined, label: string, id: string | undefined): void {
	if (declaration?.writtenByEngine !== true || engineWrites.getStore() === true) return;
	throw new CausedRefusal(
		{ cause: REFUSAL_CAUSE.invalid, field: NODE_KEY.type, issue: ENGINE_WRITE_ISSUE },
		typeCollectionRemedy(label),
		`a ${label}${id === undefined ? "" : ` "${id}"`} is written by the engine that keeps it alone, so a write or a removal of one is refused. Read ${label} records, and change what the engine reads`,
	);
}
