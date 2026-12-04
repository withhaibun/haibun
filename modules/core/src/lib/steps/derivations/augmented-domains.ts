/**
 * The domains of an actuality with what each stepper adds to the types other packages declare (`IStepperConcerns.augment`): links,
 * tallies and how the index shows a type. A package declares a type without naming a downstream type, and a downstream stepper adds
 * its links and tallies to it. Each addition is refused where it names a type actuality doesn't declare, or where two sources claim
 * one link, one tally or two layouts of one type. An addition keyed `ANNOTATABLE` reaches every type whose topology states `annotatable`,
 * apart from a link or a tally an addition keyed by the type's label adds.
 */
import { ACTOR_BY_CALLER, ANNOTATABLE, isPersisted, type TDomainAugmentation, type TDomainDefinition, type TIncomingTally, type TIndexView } from "../../domains/resources.js";
import type { TActorResolver } from "../domains/stepper.js";
import { canonicalJson } from "../../domains/content-address.js";

/** A stepper's additions, by the label of each type that takes them. */
export type TStepperAugment = { stepperName: string; augment: Readonly<Record<string, TDomainAugmentation>> };

/** The links and tallies a stepper's addition keyed by a type's label added to that type. */
type TClaimed = { links: Set<string>; tallies: Set<string> };

/**
 * Returns `definitions` with each stepper's additions merged into the topology of the type each names. The additions keyed by a type's
 * label merge first, then the additions keyed `ANNOTATABLE`, which leave out a link or a tally whose key an addition keyed by the
 * type's label added to it.
 */
// U-DECISION: an addition that names a type is more specific than the trait, so the federation's links and tallies of a Note, which
// deliver its reactions as the instance's actor, hold over GraphStepper's annotations of the same name, and GraphStepper's other
// annotations still reach a Note.
export function augmentedDomains(definitions: readonly TDomainDefinition[], augments: readonly TStepperAugment[]): TDomainDefinition[] {
	const merged = [...definitions];
	// The types an augmentation keyed ANNOTATABLE reaches: each that its topology states annotatable.
	// A type two steppers both declare, as core's Note and the graph's record types do, is reached once.
	const annotatable = [...new Set(definitions.flatMap(({ topology }) => (isPersisted(topology) && topology.annotatable === true ? [topology.persistedAs] : [])))];
	const claimed = new Map<string, TClaimed>();
	const merge = (stepperName: string, label: string, addition: TDomainAugmentation): void => {
		const at = merged.findIndex(({ topology }) => isPersisted(topology) && topology.persistedAs === label);
		const found = merged[at];
		if (found === undefined || !isPersisted(found.topology)) throw new Error(`${stepperName} adds to the type ${label}, which the loaded steppers don't declare`);
		const topology = found.topology;
		const where = `${stepperName}'s addition to ${label}`;
		merged[at] = {
			...found,
			topology: {
				...topology,
				...(addition.links === undefined ? {} : { links: unclaimed(where, "link", topology.links, addition.links) }),
				...(addition.incomingTallies === undefined ? {} : { incomingTallies: talliesWith(where, topology.incomingTallies, addition.incomingTallies) }),
				...(addition.index === undefined ? {} : { index: indexWith(where, topology.index, addition.index) }),
			},
		};
	};
	for (const { stepperName, augment } of augments)
		for (const [label, addition] of Object.entries(augment)) {
			if (label === ANNOTATABLE) continue;
			merge(stepperName, label, addition);
			const held = claimed.get(label);
			const links = Object.keys(addition.links === undefined ? {} : addition.links);
			const tallies = (addition.incomingTallies === undefined ? [] : addition.incomingTallies).map(({ id }) => id);
			claimed.set(label, { links: new Set([...(held === undefined ? [] : held.links), ...links]), tallies: new Set([...(held === undefined ? [] : held.tallies), ...tallies]) });
		}
	for (const { stepperName, augment } of augments) {
		const addition = augment[ANNOTATABLE];
		if (addition === undefined) continue;
		for (const label of annotatable) {
			const held = claimed.get(label);
			const { links, incomingTallies } = addition;
			merge(stepperName, label, {
				...addition,
				...(links === undefined ? {} : { links: Object.fromEntries(Object.entries(links).filter(([key]) => held?.links.has(key) !== true)) }),
				...(incomingTallies === undefined ? {} : { incomingTallies: incomingTallies.filter(({ id }) => held?.tallies.has(id) !== true) }),
			});
		}
	}
	return merged;
}

/** Returns `held` with `added`, refusing a key that both hold. */
function unclaimed<T>(where: string, what: string, held: Readonly<Record<string, T>> | undefined, added: Readonly<Record<string, T>>): Record<string, T> {
	const claimed = held === undefined ? [] : Object.keys(added).filter((key) => key in held);
	if (claimed.length > 0) throw new Error(`${where} claims the ${what} ${claimed.join(", ")}, which the type holds`);
	return { ...held, ...added };
}

/** Returns `held` with `added`, refusing a tally id that both hold. */
function talliesWith(where: string, held: readonly TIncomingTally[] | undefined, added: readonly TIncomingTally[]): TIncomingTally[] {
	const ids = new Set(held === undefined ? [] : held.map(({ id }) => id));
	const claimed = added.filter(({ id }) => ids.has(id)).map(({ id }) => id);
	if (claimed.length > 0) throw new Error(`${where} claims the tally ${claimed.join(", ")}, which the type holds`);
	return [...(held === undefined ? [] : held), ...added];
}

/** Returns `held` with the fields of `added`, refusing a field both state with different values. */
function indexWith(where: string, held: TIndexView | undefined, added: TIndexView): TIndexView {
	if (held === undefined) return added;
	const differing = Object.entries(added).filter(([key, value]) => key in held && canonicalJson(held[key as keyof TIndexView]) !== canonicalJson(value));
	if (differing.length > 0) throw new Error(`${where} states the index ${differing.map(([key]) => key).join(", ")}, which the type states as another value`);
	return { ...held, ...added };
}

/** Throws where a tally of `definitions` resolves its actor through a resolver that `resolvers` doesn't name. */
export function assertActorResolvers(definitions: readonly TDomainDefinition[], resolvers: readonly string[]): void {
	for (const { topology } of definitions) {
		if (!isPersisted(topology)) continue;
		for (const tally of topology.incomingTallies === undefined ? [] : topology.incomingTallies) {
			if (tally.actorBy === undefined || tally.actorBy === ACTOR_BY_CALLER || resolvers.includes(tally.actorBy)) continue;
			throw new Error(
				`the tally ${tally.id} of ${topology.persistedAs} resolves its actor by ${tally.actorBy}, which the loaded steppers don't register. They register ${[ACTOR_BY_CALLER, ...resolvers].join(", ")}`,
			);
		}
	}
}

/** A stepper's actor resolvers, by name. */
export type TStepperResolvers = { stepperName: string; resolvers: Readonly<Record<string, TActorResolver>> };

/** Returns the steppers' actor resolvers by name, refusing a name two steppers register or the name of the caller's own key. */
export function actorResolversOf(registered: readonly TStepperResolvers[]): Record<string, TActorResolver> {
	const resolvers: Record<string, TActorResolver> = {};
	for (const { stepperName, resolvers: own } of registered) {
		for (const [name, resolver] of Object.entries(own)) {
			if (name in resolvers || name === ACTOR_BY_CALLER)
				throw new Error(`${stepperName} registers the actor resolver ${name}, which another stepper or the caller's own key names`);
			resolvers[name] = resolver;
		}
	}
	return resolvers;
}
