/**
 * What a caller holds under delegations whose targets differ: one over the whole instance, and others that each name one record, as a delegation over a conversation does. An action that a
 * delegation allows at its target counts at no other, so the delegations are held as a list and never as one list of actions. What a step may do is read from one delegation, and which
 * confidential records a call reads from each delegation that names one.
 *
 * A list of actions states what its holder may do over the instance. So where a delegation names records, its read of confidential records is stated by those records (`TReadBound`) and the list
 * states the unrestricted read in its place: a gate, a ceiling, a returned value, a subscription or a request to another host that reads the list doesn't take it for a read of every confidential record.
 */
import {
	actionsRequired,
	actionsWithin,
	lackedAction,
	lackedActions,
	mayCall,
	namesRecord,
	narrowedRecords,
	readAction,
	readCeilingOf,
	type TAction,
	type TRequirements,
} from "./actions.js";
import { Access } from "./access-levels.js";
import type { TChain, TRestsOn } from "./authority-types.js";
import { recordsFields, type TNamedRecord } from "./readable.js";
import type { TOpeningCaveat } from "./caveats.js";

/** The actions a caller holds, with the confidential records it reads and writes into where a delegation's target names them. Absent records don't confine it, and an empty list names none. */
export type TConfinedActions = { readonly held: string[]; readonly records?: readonly TNamedRecord[] };

/** Returns `held` without its read of every confidential record: that read, and a wildcard that holds it, as the read of unrestricted records. */
// X-DECISION: a wildcard over a record, as `*` is, states the unrestricted read alone, since a list that kept it would hold the read of every confidential record and each action over the instance.
const overRecords = (held: readonly string[]): string[] => [
	...new Set(held.map((action) => (readCeilingOf(action) === Access.confidential ? readAction(Access.unrestricted) : action))),
];

/** Returns what a caller that holds `held` holds once `presented` confines it to records, or a refusal where they name a record it doesn't hold. */
// X-DECISION: a caller that doesn't read confidential records is confined to none, so naming a record gives it no read of that record.
export function confinedToRecords({ held, records }: TConfinedActions, presented: readonly TNamedRecord[] | undefined): TConfinedActions | { refused: string } {
	const named = narrowedRecords(records, presented);
	if ("refused" in named) return named;
	if (named.records === undefined) return { held };
	return { held: overRecords(held), records: records !== undefined || readCeilingOf(held) === Access.confidential ? named.records : [] };
}

/** One delegation that a caller holds, as its verdict states it: what it allows, what confines that, and the caveats that bound what a step of it opens. */
export type THeldDelegation = TConfinedActions & { readonly audience?: string; readonly caveats?: TOpeningCaveat[] };

/** A delegation that the gate reads beside others: its record, the chain it rests on, and the steps it is for, where it names them. */
export type THeldGrant = THeldDelegation & { readonly delegation: TRestsOn["delegation"]; readonly chain: TChain; readonly steps?: readonly string[] };
/** The grants that a call holds beside each other, each to `holder`, the principal of the agent that makes the call. `within` states those of the turn that called the one that holds these, each of which allows a step
 *  too, and `caveats` those of the call itself, which bound a step under any of them. */
export type THeldGrants = { readonly holder: string; readonly grants: readonly THeldGrant[]; readonly within?: THeldGrants; readonly caveats?: TOpeningCaveat[] };
/** A step as a grant is read for it: what a call of it requires, and its method. */
export type TGrantedStep = TRequirements & { readonly method: string };

/** Returns the grant of `held` that the step `step` runs under: the first over the instance that allows the step whole, and else the first over a record for which `covers` holds, which states whether that grant's records
 *  cover each record the step names. Returns undefined where none allows it, or where the grants of a turn above don't. */
// X-DECISION: a step runs under one grant, so the actions of a grant over a record never count for a step over the instance, and those of two grants never count together.
export function grantOf({ grants, within }: THeldGrants, step: TGrantedStep, covers: (grant: THeldGrant) => boolean = () => false): THeldGrant | undefined {
	if (within !== undefined && grantOf(within, step, covers) === undefined) return undefined;
	const allowing = grants.filter(({ held, steps }) => (steps === undefined || steps.includes(step.method)) && lackedAction(held, step) === undefined);
	return allowing.find(({ records }) => records === undefined) ?? allowing.find((grant) => grant.records !== undefined && covers(grant));
}

/** Returns the action that a caller holding `held` asks for to run `step`, which no grant of it allows: the first that the grant over the instance which lacks the fewest lacks, of the grants for that step, and the step's own
 *  action where there is none. */
export function askedFor({ grants, within }: THeldGrants, step: TGrantedStep): TAction {
	const lacking = grants
		.filter(({ steps, records }) => records === undefined && (steps === undefined || steps.includes(step.method)))
		.map(({ held }) => lackedActions(held, step))
		.sort((one, other) => one.length - other.length);
	const [fewest] = lacking;
	if (fewest?.length === 0 && within !== undefined) return askedFor(within, step);
	return fewest?.[0] ?? step.capability;
}

/** Returns the actions of a grant that allows an agent `step`: each a call of it requires, `lacked`, one that a call of it lacked as it ran, and the read that `held`, what the agent holds under its grants together, states. */
// C-DECISION: a step runs under one grant, and a step that writes may read the record it writes, which its declaration doesn't state. So a grant of a step states the read that the agent already holds, for that step alone,
// and the person who allows it is shown it. It gives the agent no record that the agent doesn't read already.
export function actionsToAllow(step: TRequirements, held: readonly string[], lacked?: TAction): TAction[] {
	const reads = readCeilingOf([...held]);
	const needed = [...new Set([...actionsRequired(step), ...(lacked === undefined ? [] : [lacked])])];
	if (reads === undefined) return needed;
	const read = readAction(reads);
	if (needed.some((action) => mayCall(action, { capability: read }))) return needed;
	return [...needed.filter((action) => !mayCall(read, { capability: action })), read];
}

/** Returns each grant over a record that `step` may run under, of `held` and of each turn above. */
export const recordGrantsOf = ({ grants, within }: THeldGrants): THeldGrant[] => [
	...grants.filter(({ records }) => records !== undefined),
	...(within === undefined ? [] : recordGrantsOf(within)),
];

/** Returns `held` with each grant holding what `actions` and the grant both allow. */
export const grantsWithin = (held: THeldGrants, actions: readonly string[]): THeldGrants => ({
	...held,
	grants: held.grants.map((grant) => ({ ...grant, held: actionsWithin(grant.held, actions) })),
	...(held.within === undefined ? {} : { within: grantsWithin(held.within, actions) }),
});

/** Whether a caller that holds `delegations` reads each confidential record that its reads are confined to by no record's name. A caller that states no delegation, as this instance's own, does. */
const readsWhole = (delegations: readonly THeldDelegation[] | undefined): boolean =>
	delegations === undefined || delegations.some(({ held, records }) => records === undefined && readCeilingOf(held) === Access.confidential);

/** Whether one of `delegations` names `record`, so its holder reads that confidential record. */
export const namesInOne = (delegations: readonly THeldDelegation[] | undefined, record: TNamedRecord): boolean =>
	delegations?.some(({ records }) => records !== undefined && namesRecord(records, record)) === true;

/** Whether a caller that holds `delegations` reads the confidential record `record`. */
export const readsNamed = (delegations: readonly THeldDelegation[] | undefined, record: TNamedRecord): boolean => readsWhole(delegations) || namesInOne(delegations, record);

/** Returns the confidential records that the calls of a turn in the conversation `conversation` read, by a caller that holds `delegations`: undefined where the turn's host is sent confidential records and
 *  the caller reads them whole, and otherwise the conversation and each record a delegation names. `sentPrivate` states whether the host is sent confidential records. */
// X-DECISION: a caller that reads confidential records whole gives a turn whose host isn't sent them the turn's own conversation, which that host is sent, and no other confidential record.
export function turnRecords(delegations: readonly THeldDelegation[] | undefined, conversation: TNamedRecord, sentPrivate: boolean): { records?: readonly TNamedRecord[] } {
	const whole = readsWhole(delegations);
	if (whole && sentPrivate) return {};
	const named = (delegations ?? []).flatMap(({ records = [] }) => records);
	const others = named.filter((record) => !namesRecord([conversation], record));
	return recordsFields(whole || others.length < named.length ? [conversation, ...others] : others);
}
