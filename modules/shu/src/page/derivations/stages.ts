/** The stages of a wait as a view gives and states them. */
import { STAGE_SAID, type TStage } from "../domains/stage.js";
import { spanSaid } from "./time-format.js";

/** The shortest span that a stage or a wait states, in milliseconds, which is the shortest that `spanSaid` tells apart from none. */
export const SAID_FROM_MS = 1000;

/** Returns `stages`, each of which waited for the one before it. */
export const inTurn = (stages: readonly Omit<TStage, "after">[]): TStage[] =>
	stages.map((stage, at) => ({ ...stage, after: stages.slice(Math.max(at - 1, 0), at).map(({ what }) => what) }));

/** Returns what `stage` does and where it is, and how long it has lasted from its first second. */
export const stageSaid = ({ what, said = what, status, lasted = 0 }: TStage): string => `${said}: ${STAGE_SAID[status]}${lasted < SAID_FROM_MS ? "" : `, ${spanSaid(lasted)}`}`;
