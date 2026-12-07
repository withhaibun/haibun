/**
 * How a peer space stands, which the supervisor's provisioning, its `spaces` ticker, its wake listener and its child's exit move. A
 * provisioned or stopped space starts; a starting space serves once its handshake states that it serves, or is stopped where its
 * instance doesn't serve; a serving space stops once its idle time passes; and a space whose instance exits is stopped. An event that
 * doesn't apply leaves the status as it is, so a second wake of a starting space doesn't start it again.
 */
import { SPACE_STATUS, type TSpaceStatus } from "../domains/peer-space.js";

/** What moves a space: a start, its instance serving, a stop, and its instance's exit. */
export const SPACE_EVENT = { start: "start", served: "served", stop: "stop", exited: "exited" } as const;
export type TSpaceEvent = { type: (typeof SPACE_EVENT)[keyof typeof SPACE_EVENT] };

/** The statuses each event moves a space from, and the status it moves to. */
const MOVES: Record<TSpaceEvent["type"], { from: readonly TSpaceStatus[]; to: TSpaceStatus }> = {
	[SPACE_EVENT.start]: { from: [SPACE_STATUS.provisioned, SPACE_STATUS.stopped], to: SPACE_STATUS.starting },
	[SPACE_EVENT.served]: { from: [SPACE_STATUS.starting], to: SPACE_STATUS.serving },
	[SPACE_EVENT.stop]: { from: [SPACE_STATUS.serving], to: SPACE_STATUS.stopping },
	[SPACE_EVENT.exited]: { from: [SPACE_STATUS.starting, SPACE_STATUS.serving, SPACE_STATUS.stopping], to: SPACE_STATUS.stopped },
};

/** Returns the status `event` moves a space at `status` to, or `status` where the event doesn't apply to it. */
export function peerSpaceTransition(status: TSpaceStatus, { type }: TSpaceEvent): TSpaceStatus {
	const move = MOVES[type];
	return move.from.includes(status) ? move.to : status;
}
