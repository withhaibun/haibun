/**
 * The delegations a page sends with a question of a conversation: those it holds for the conversation while they serve (`heldTurnServes`), else
 * delegations to a key it opens, which it then holds for the conversation's later turns.
 */
import type { TTurnKey } from "@haibun/core/lib/conversation/domains/conversation.js";
import type { TGivenToTurn } from "../derivations/given-to-turn.js";
import { heldTurnServes } from "../derivations/held-turn.js";
import type { THeldTurns } from "../ports.js";

/** What holding a turn's delegations reads: the step that opens a key, the time, what a turn is given for the actions the instance names for a
 *  turn, the opening of a key, and the page's signatures of the delegations to it. */
export type THeldTurnPorts = {
	method: string;
	now: () => number;
	givenFor: (turnActions: readonly string[]) => TGivenToTurn;
	open: () => Promise<TTurnKey>;
	delegate: (key: TTurnKey, given: TGivenToTurn) => Promise<Record<string, unknown>[]>;
};

/** Returns the delegations `turns` holds for the conversation `session` where they serve, else opens a key, delegates to it and holds those. */
export async function heldTurnDelegations(turns: THeldTurns, session: string, ports: THeldTurnPorts): Promise<readonly Record<string, unknown>[]> {
	const held = turns.get(session);
	if (held !== undefined && heldTurnServes(held, ports.method, ports.givenFor(held.turnActions), ports.now())) return held.delegations;
	const opened = ports.now();
	const key = await ports.open();
	const given = ports.givenFor(key.actions);
	const delegations = await ports.delegate(key, given);
	turns.set(session, { method: ports.method, delegations, given, turnActions: key.actions, opened, expires: Date.parse(key.expires) });
	return delegations;
}
