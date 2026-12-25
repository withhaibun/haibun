/**
 * A model's turn, as each call made in it states it: the limit it opened at, which bounds what its calls send outside the instance, and the agents that derived what its calls write,
 * which each record the turn writes links as its influences (`influencesOf`). The instance that opens a turn states both. A boundary takes a turn from a caller only where the caller's proof covers it.
 */
import * as z from "zod";
import { limitOfBoth, ReaderLimitSchema, type TReaderLimit } from "./readable.js";

/** `agents` is the ids of the models whose turn it is: one as a turn opens, and more where a page that the turns of two models acted on makes the call. */
export const TurnSchema = ReaderLimitSchema.extend({ agents: z.array(z.string().min(1)).min(1).readonly() }).strict();
export type TTurn = z.infer<typeof TurnSchema>;

const limitOfTurn = ({ agents: _agents, ...limit }: TTurn): TReaderLimit => limit;

/** Returns the turn of what a call of `one` and a call of `other` each wrote or put in a page: the limit of both, with the agents of each. */
export const turnOfBoth = (one: TTurn, other: TTurn): TTurn => ({ ...limitOfBoth(limitOfTurn(one), limitOfTurn(other)), agents: [...new Set([...one.agents, ...other.agents])] });

/** Returns the turns `turns` holds as one, as `turnOfBoth` joins two, or undefined where it holds none. */
export const turnOfAll = (turns: readonly (TTurn | undefined)[]): TTurn | undefined =>
	turns.reduce((all, turn) => (all === undefined ? turn : turn === undefined ? all : turnOfBoth(all, turn)), undefined);
