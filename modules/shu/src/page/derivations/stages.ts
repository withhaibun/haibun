/** The stages of a wait as a view gives and states them. */
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { STAGE_SAID, type TStage } from "../domains/stage.js";
import { spanSaid } from "./time-format.js";

/** The shortest span that a stage or a wait states, in milliseconds, which is the shortest that `spanSaid` tells apart from none. */
export const SAID_FROM_MS = 1000;

/** Returns `stages`, each of which waited for the one before it. */
export const inTurn = (stages: readonly Omit<TStage, "after">[]): TStage[] =>
	stages.map((stage, at) => ({ ...stage, after: stages.slice(Math.max(at - 1, 0), at).map(({ what }) => what) }));

/** A stage with the stages that waited for it. */
export type TStageNode = { readonly stage: TStage; readonly then: readonly TStageNode[] };

/** Returns `stages`, in the order they started, as the trees of what waited for what: each under the latest earlier stage of a name it waited for, since a step may be called more than once. */
export function stageTree(stages: readonly TStage[]): TStageNode[] {
	const roots: TStageNode[] = [];
	const placed: { stage: TStage; then: TStageNode[] }[] = [];
	for (const stage of stages) {
		const node = { stage, then: [] };
		const at = placed.map(({ stage: { what } }) => stage.after.includes(what)).lastIndexOf(true);
		(at === -1 ? roots : itemAt(placed, at).then).push(node);
		placed.push(node);
	}
	return roots;
}

/** Returns what `stage` does and where it is, and how long it has lasted from its first second. */
export const stageSaid = ({ what, said, why = what, status, lasted = 0 }: TStage): string =>
	`${said ?? why}: ${STAGE_SAID[status]}${lasted < SAID_FROM_MS ? "" : `, ${spanSaid(lasted)}`}`;
