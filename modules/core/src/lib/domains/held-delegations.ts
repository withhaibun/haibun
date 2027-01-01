/**
 * What a caller holds under delegations whose targets differ: one over the whole instance, and others that each name one record, as a delegation over a conversation does. An action that a
 * delegation allows at its target counts at no other, so the delegations are held as a list and never as one list of actions. What a step may do is read from one delegation, and which
 * confidential records a call reads from each delegation that names one.
 *
 * A list of actions states what its holder may do over the instance. So where a delegation names records, its read of confidential records is stated by those records (`TReadBound`) and the list
 * states the unrestricted read in its place: a gate, a ceiling, a returned value, a subscription or a request to another host that reads the list doesn't take it for a read of every confidential record.
 */
import { capabilityAllows, lackedAction, namesRecord, narrowedRecords, readAction, readCeilingOf, type TRequirements } from "./actions.js";
import { Access } from "./access-levels.js";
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

/** Returns the one delegation of `delegations` that a call of `step` is made under: the first that allows the step whole, and otherwise the first that allows its action, of those over the instance
 *  where the caller holds one, and else of those that name records. Returns undefined where none allows the action. */
// X-DECISION: a call that reads the named records is still made under one delegation, so the actions of a delegation over a record don't count for a step over the instance.
export function stepDelegation<D extends THeldDelegation>(delegations: readonly D[], step: TRequirements): D | undefined {
	const whole = delegations.filter(({ records }) => records === undefined);
	const reached = whole.length > 0 ? whole : delegations;
	return reached.find(({ held }) => lackedAction(held, step) === undefined) ?? reached.find(({ held }) => capabilityAllows(held, step.capability));
}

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
