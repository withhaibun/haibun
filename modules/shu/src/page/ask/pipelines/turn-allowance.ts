/**
 * What this page gives the turns it sends beyond what the instance names for every turn: the actions the reader allowed
 * after a turn was refused one. It is kept in the page's own store beside its key, so it outlives a reload, and held in a
 * cell, so the ask shows it and the reader withdraws any of it there. A turn is given only what the page holds of it.
 */
import * as z from "zod";
import { PermissionDecisionSchema, TurnDelegationSchema, type TPermissionDecision, type TTurnDelegation } from "../../../domains/schemas.js";
import type { ICell } from "@haibun/core/lib/machines/cell.js";
import type { TAllowanceScope, TKept } from "../ports.js";

/** The name the page keeps the reader's decisions under, in its own store. */
export const TURN_DECISIONS_KEPT_AS = "turn-decisions";
/** The name the page keeps the delegations its turns carried under, in its own store. */
export const TURN_DELEGATIONS_KEPT_AS = "turn-delegations";

/** A list the page appends to in its store and holds in a cell, read from the store once per page. */
type TKeptList<T> = { kept: TKept; name: string; schema: z.ZodType<T>; cell: ICell<readonly T[]>; reading: { read?: Promise<void> } };

async function readList<T>({ kept, name, schema, cell, reading }: TKeptList<T>): Promise<readonly T[]> {
	reading.read ??= kept.read(name).then((held) => cell.set(held === undefined ? [] : z.array(schema).parse(held)));
	await reading.read;
	return cell.get();
}

async function appendTo<T>(list: TKeptList<T>, entry: T): Promise<void> {
	const changed = [...(await readList(list)), list.schema.parse(entry)];
	await list.kept.keep(list.name, changed);
	list.cell.set(changed);
}

const decisionList = (scope: TAllowanceScope): TKeptList<TPermissionDecision> => ({
	kept: scope.kept,
	name: TURN_DECISIONS_KEPT_AS,
	schema: PermissionDecisionSchema,
	cell: scope.decisions,
	reading: scope.reading.decisions,
});
const delegationList = (scope: TAllowanceScope): TKeptList<TTurnDelegation> => ({
	kept: scope.kept,
	name: TURN_DELEGATIONS_KEPT_AS,
	schema: TurnDelegationSchema,
	cell: scope.delegations,
	reading: scope.reading.delegations,
});

/** The reader's decisions on turns' authority. */
export const readTurnDecisions = (scope: TAllowanceScope): Promise<readonly TPermissionDecision[]> => readList(decisionList(scope));
/** Keeps a reader's decision after the ones made before it. */
export const keepDecision = (scope: TAllowanceScope, decision: TPermissionDecision): Promise<void> => appendTo(decisionList(scope), decision);
/** The delegations the page's turns carried. */
export const readTurnDelegations = (scope: TAllowanceScope): Promise<readonly TTurnDelegation[]> => readList(delegationList(scope));
/** Keeps the delegation a turn carried. */
export const keepDelegation = (scope: TAllowanceScope, delegation: TTurnDelegation): Promise<void> => appendTo(delegationList(scope), delegation);

/** What the page keeps of what it allows its turns: the actions. */
const TurnAllowanceSchema = z.array(z.string());

/** The name the page keeps what it allows its turns under, in its own store. */
export const TURN_ALLOWANCE_KEPT_AS = "turn-allowance";

/** What this page allows its turns, read from its store once per page. A store that doesn't hold an allowance allows
 *  only what the instance names. */
export async function readTurnAllowance(scope: TAllowanceScope): Promise<readonly string[]> {
	scope.reading.read ??= scope.kept.read(TURN_ALLOWANCE_KEPT_AS).then((kept) => scope.allowed.set(kept === undefined ? [] : TurnAllowanceSchema.parse(kept)));
	await scope.reading.read;
	return scope.allowed.get();
}

/** Allows `action` for the turns this page sends. */
export const allowForTurns = (scope: TAllowanceScope, action: string): Promise<void> =>
	changeAllowance(scope, (allowed) => (allowed.includes(action) ? allowed : [...allowed, action]));

/** Withdraws `action` from what the turns this page sends are given. */
export const withdrawFromTurns = (scope: TAllowanceScope, action: string): Promise<void> => changeAllowance(scope, (allowed) => allowed.filter((kept) => kept !== action));

async function changeAllowance(scope: TAllowanceScope, change: (allowed: readonly string[]) => readonly string[]): Promise<void> {
	const changed = change(await readTurnAllowance(scope));
	await scope.kept.keep(TURN_ALLOWANCE_KEPT_AS, [...changed]);
	scope.allowed.set(changed);
}
