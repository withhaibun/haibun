/**
 * A model's turn, as each call made in it states it: the limit it opened at, which bounds what its calls send outside the instance, and the agents that derived what its calls write,
 * which each record the turn writes links as its influences (`influencesOf`). The instance that opens a turn states both. A boundary takes a turn from a caller only where the caller's proof covers it.
 */
import * as z from "zod";
import { NamedActionSchema } from "./actions.js";
import { limitOfBoth, ReaderLimitSchema, type TReaderLimit } from "./readable.js";

/** The actions that a call takes only as the call of a granted change request that a person attests (`QUALIFIER.confirming`). */
export const ConfirmingSchema = z.array(NamedActionSchema).min(1).readonly();

/** `agents` is the ids of the models whose turn it is: one as a turn opens, and more where a page that the turns of two models acted on makes the call. */
const OwnTurnSchema = ReaderLimitSchema.extend({ agents: z.array(z.string().min(1)).min(1).readonly() }).strict();
/** A turn as it leaves its call, such as on the requests of a page it acted on: `confirming` is the actions that a person confirms before the call takes them (`turnBound`). */
export const TurnSchema = OwnTurnSchema.extend({ confirming: ConfirmingSchema.optional() }).strict();
export type TTurn = z.infer<typeof TurnSchema>;
/** A turn as its call and an envelope hold it. The call holds the actions that a person confirms, and holds them once, so a turn that states them isn't assignable to this type. */
export type TCallTurn = z.infer<typeof OwnTurnSchema> & { readonly confirming?: never };
export const CallTurnSchema: z.ZodType<TCallTurn> = OwnTurnSchema;
/** Returns the turn that `turn` states, without the actions beside it, which the call that receives it holds. */
export const callTurnOf = ({ confirming: _confirming, ...own }: TTurn): TCallTurn => own;

const limitOfTurn = ({ agents: _agents, confirming: _confirming, ...limit }: TTurn): TReaderLimit => limit;

/** Returns the actions that each of `stated` states a person confirms, together, as the field a call and a turn hold them in, or no field where none states one. */
export function confirmingAll(...stated: readonly (Pick<TTurn, "confirming"> | undefined)[]): Pick<TTurn, "confirming"> {
	const actions = [...new Set(stated.flatMap((each) => each?.confirming ?? []))];
	return actions.length === 0 ? {} : { confirming: actions };
}

/** The limit of `one` and of `other`, with the agents of each. */
const joined = (one: TTurn, other: TTurn): TCallTurn => ({ ...limitOfBoth(limitOfTurn(one), limitOfTurn(other)), agents: [...new Set([...one.agents, ...other.agents])] });

/** Returns the turn of what a call of `one` and a call of `other` each wrote or put in a page: the limit of both, with the agents of each and what each states a person confirms. */
export const turnOfBoth = (one: TTurn, other: TTurn): TTurn => ({ ...joined(one, other), ...confirmingAll(one, other) });

/** Returns the turns `turns` holds as one, with the limit of all and the agents of each, or undefined where it holds none. */
export const turnOfAll = (turns: readonly (TCallTurn | undefined)[]): TCallTurn | undefined =>
	turns.reduce((all, turn) => (all === undefined ? turn : turn === undefined ? all : joined(all, turn)), undefined);
