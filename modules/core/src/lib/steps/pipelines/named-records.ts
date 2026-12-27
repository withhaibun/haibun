/** The records that a step's arguments name, and the names those records have now. */
import type { TWorld } from "../../actuality/domains/world.js";
import { AccessQuery } from "../../domains/access-levels.js";
import { callReadsRecords } from "../../domains/capability-context.js";
import { normalizeDomainKey, persistedDomainOf, refTargetOf } from "../../domains/domains.js";
import type { TStepArgs } from "../../domains/protocol.js";
import { DOMAIN_INDIVIDUAL_ADDRESS, IndividualAddressSchema } from "../../domains/references.js";
import { isPersisted } from "../../domains/resources.js";
import { curieOf, type TRecordName } from "../../records/domains/unit.js";
import { heldLevels, renamedOf } from "../../records/pipelines/record-reads.js";
import { stepParts } from "../domains/phrase.js";
import type { TStepperStep } from "../domains/stepper.js";

/** Returns the records that `args` of a call of `step` name, each with its parameter: by its address, by a reference to its type, or by its id beside its type, which the parameter `typeIn` states. */
export function namedRecords(domains: TWorld["domains"], step: TStepperStep, args: TStepArgs): { param: string; name: TRecordName; typeIn?: string }[] {
	const addressed = stepParts(step).flatMap(({ name: param, domain }) => {
		const registered = domains[normalizeDomainKey(domain)];
		const address = IndividualAddressSchema.partial({ persistedAs: true }).safeParse(args[param]);
		if (registered === undefined || !address.success) return [];
		const { id, persistedAs } = address.data;
		const target = refTargetOf(registered, domains);
		const topology = target === undefined ? undefined : domains[target]?.topology;
		const label = normalizeDomainKey(domain) === DOMAIN_INDIVIDUAL_ADDRESS ? persistedAs : isPersisted(topology) ? topology.persistedAs : undefined;
		return label === undefined ? [] : [{ param, name: { label, id } }];
	});
	const paired = Object.entries(step.recordIds ?? {}).flatMap(([param, type]) => {
		const [id, label] = [args[param], args[type]];
		return typeof id === "string" && typeof label === "string" ? [{ param, name: { label, id }, typeIn: type }] : [];
	});
	return [...addressed, ...paired];
}

/** Whether what the record `name` names is the store's record. A record whose id is an address outside the store, such as a principal's did, is what the address names, whether or not the store
 *  holds a record of it. */
export const namesStoredRecord = (domains: TWorld["domains"], { label }: TRecordName): boolean => persistedDomainOf(domains, label)?.topology.idScheme === undefined;

/** Returns `args` with each id that an update gave another name to replaced by the name its record has now, where the caller reads the record. An id that the store holds a record of names that
 *  record, and an id of a record that the caller doesn't read stays as it is stated, as one that no record had does. */
export async function atPresentNames(world: TWorld, step: TStepperStep, args: TStepArgs): Promise<TStepArgs> {
	if (!callReadsRecords()) return args;
	const named = namedRecords(world.domains, step, args).filter(({ name }) => persistedDomainOf(world.domains, name.label) !== undefined && namesStoredRecord(world.domains, name));
	if (named.length === 0) return args;
	const store = world.shared.getStore();
	const levels = await heldLevels(
		store,
		named.map(({ name }) => name),
	);
	const present = { ...args };
	for (const { param, name, typeIn } of named.filter((each) => levels.get(curieOf(each.name)) === undefined)) {
		const renamed = await renamedOf(store, name, AccessQuery.all);
		const stated = IndividualAddressSchema.partial({ persistedAs: true }).safeParse(args[param]).data;
		// A parameter that takes one type's records can't name a record that is of another type now.
		if (renamed === undefined || (renamed.label !== name.label && typeIn === undefined && stated?.persistedAs === undefined)) continue;
		if (typeIn !== undefined) present[typeIn] = renamed.label;
		present[param] = stated === undefined ? renamed.id : { ...stated, id: renamed.id, ...(stated.persistedAs === undefined ? {} : { persistedAs: renamed.label }) };
	}
	return present;
}
