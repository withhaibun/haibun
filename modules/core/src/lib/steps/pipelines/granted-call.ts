/**
 * The grant that a step of an agent's call runs under. An agent holds the delegations its asker signed to it beside each other, and each step it dispatches, a waypoint's line among them, runs under one of them: with that
 * grant's actions, caveats and records, and no other's. It is read here, as the step is dispatched, so a caller, a transport or a step chooses none.
 */
import { curieOf, referencedNames, type TRecordName } from "../../records/domains/unit.js";
import { recordsNamed } from "../../records/pipelines/record-reads.js";
import { AccessQuery } from "../../domains/access-levels.js";
import { inCall, runReadingAsTheInstance, underGrant, type TCallContext } from "../../domains/capability-context.js";
import { askedFor, grantOf, recordGrantsOf, type TGrantedStep, type THeldGrant, type THeldGrants } from "../../domains/held-delegations.js";
import { namesRecord } from "../../domains/actions.js";
import type { TNamedRecord } from "../../domains/readable.js";
import { placesInCollection } from "../../domains/link-relations.js";
import { heldAuthority } from "../../domains/session-authority.js";
import { isRefusal } from "../../domains/util.js";
import type { TWorld } from "../../actuality/domains/world.js";
import type { TFeatureStep } from "../domains/stepper.js";
import { namedRecords } from "./named-records.js";
import { StepArguments } from "./populate-action-args.js";

/** Returns the records that the arguments of `featureStep` name, or none where one of them names what holds its value, such as a variable. */
// C-DECISION: a variable can hold another record by the time the step reads it, so a step that names its record by one runs under no grant over a record, and needs one over the instance.
async function statedRecords(world: TWorld, featureStep: TFeatureStep): Promise<TRecordName[]> {
	const stated = new StepArguments(world, featureStep);
	if (stated.readsNames(false)) return [];
	const read = await stated.read();
	return "refused" in read ? [] : namedRecords(world.domains, featureStep.action.step, read.args).map(({ name }) => name);
}

/** Whether `records`, those that a grant's target names, cover `name`: as one of them, or as a record in a collection that they cover, as its own record states. */
// X-DECISION: what a record owns, such as the body of a note, is read and written with its owner. A step that names an owned record alone runs under no grant over the owner.
async function covers(world: TWorld, records: readonly TNamedRecord[], name: TRecordName, seen = new Set<string>()): Promise<boolean> {
	if (namesRecord(records, name)) return true;
	if (seen.has(curieOf(name))) return false;
	seen.add(curieOf(name));
	// The collection is read as the instance, since a grant that writes needs no read. The step is told that it runs or that it lacks its action, which reads the same for a record that isn't held.
	const held = (await runReadingAsTheInstance(() => recordsNamed(world.shared.getStore(), [name], AccessQuery.all))).get(curieOf(name));
	const collections = Object.entries(held ?? {}).flatMap(([field, value]) => (placesInCollection(field) ? referencedNames(value) : []));
	for (const collection of collections) if (await covers(world, records, collection, seen)) return true;
	return false;
}

/** Returns those of `grants`, each over a record, that cover every record of `names`. */
async function coveringOf(world: TWorld, grants: readonly THeldGrant[], names: readonly TRecordName[]): Promise<Set<THeldGrant>> {
	if (names.length === 0) return new Set();
	const covering = await Promise.all(grants.map(async ({ records = [] }) => (await Promise.all(names.map((name) => covers(world, records, name)))).every(Boolean)));
	return new Set(grants.filter((_, at) => covering[at] === true));
}

/** Returns `held` without each grant whose chain expired or was revoked, as the authority's records state now. */
async function inForce(world: TWorld, held: THeldGrants): Promise<THeldGrants> {
	const authority = heldAuthority(world.runtime, "reading the grants an agent holds");
	const lapsed = await Promise.all(held.grants.map(({ chain }) => authority.lapsed(chain)));
	return { ...held, grants: held.grants.filter((_, at) => lapsed[at] === undefined), ...(held.within === undefined ? {} : { within: await inForce(world, held.within) }) };
}

/** Returns `call`, which holds grants, without the confidential records that only its lapsed grants name, so that a step under another grant reads none of them. `held` states the grants in force. */
function withoutLapsed(call: TCallContext, grants: THeldGrants, held: THeldGrants): TCallContext {
	const recordsOf = (of: THeldGrants) => recordGrantsOf(of).flatMap(({ records = [] }) => records);
	const named = recordsOf(held);
	const lapsed = recordsOf(grants).filter((record) => !namesRecord(named, record));
	const scope = call.grantScope;
	if (lapsed.length === 0 || scope?.records === undefined) return call;
	return { ...call, grantScope: { ...scope, records: scope.records.filter((record) => !namesRecord(lapsed, record)) } };
}

/** Returns the call in force as the step `step`, which `featureStep` calls, runs in it: under one of its caller's grants where the caller is an agent, and otherwise as it is. */
export async function grantedCall(world: TWorld, featureStep: TFeatureStep, step: TGrantedStep): Promise<TCallContext | undefined> {
	const call = inCall();
	if (call?.grants === undefined) return call;
	const held = await inForce(world, call.grants);
	const overRecords = grantOf(held, step) === undefined ? recordGrantsOf(held) : [];
	const covering = overRecords.length === 0 ? new Set<THeldGrant>() : await coveringOf(world, overRecords, await statedRecords(world, featureStep));
	const granted = underGrant(withoutLapsed(call, call.grants, held), grantOf(held, step, (grant) => covering.has(grant)) ?? { lacks: askedFor(held, step) });
	if (isRefusal(granted)) throw new Error(granted.refused);
	return granted;
}
