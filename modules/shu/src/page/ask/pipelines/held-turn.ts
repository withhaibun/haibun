/**
 * The delegation a page sends with a turn's question: the one it holds while that one serves (`heldTurnServes`), else a
 * delegation to a key it opens, which it then holds for its later turns.
 */
import type { TTurnKey } from "@haibun/core/lib/conversation/domains/conversation.js";
import { heldTurnServes } from "../derivations/held-turn.js";
import type { THeldTurnHolder } from "../ports.js";

/** What holding a turn's delegation reads: the step that opens a key, the time, the actions a delegation grants for the actions the instance names for a
 *  turn, the opening of a key, and the page's signature of a delegation to it. */
export type THeldTurnPorts = {
	method: string;
	now: () => number;
	wantedFor: (turnActions: readonly string[]) => readonly string[];
	open: () => Promise<TTurnKey>;
	delegate: (key: TTurnKey, wanted: readonly string[]) => Promise<Record<string, unknown>>;
};

/** Returns the delegation `holder` holds where it serves, else opens a key, delegates to it and holds that delegation. */
export async function heldTurnDelegation(holder: THeldTurnHolder, ports: THeldTurnPorts): Promise<Record<string, unknown>> {
	const held = holder.turn;
	if (held !== undefined && heldTurnServes(held, ports.method, ports.wantedFor(held.turnActions), ports.now())) return held.delegation;
	const opened = ports.now();
	const key = await ports.open();
	const wanted = ports.wantedFor(key.actions);
	const delegation = await ports.delegate(key, wanted);
	holder.turn = { method: ports.method, delegation, wanted, turnActions: key.actions, opened, expires: Date.parse(key.expires) };
	return delegation;
}
