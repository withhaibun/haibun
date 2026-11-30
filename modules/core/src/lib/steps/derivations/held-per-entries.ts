/**
 * A derivation held for the entries of its source. A source such as the registered domains or the loaded steppers
 * changes in place: a feature declares a domain, and a waypoint adds a step. The held value is derived again where the
 * source holds an entry other than the one it held at the last derivation, so a change never reads a value derived from
 * an earlier set of entries, and an unchanged source reads the held value.
 */
import type { AStepper } from "../domains/stepper.js";

/** Whether two lists hold the same entries in the same order, each compared by identity. */
export const sameEntries = (held: readonly unknown[], now: readonly unknown[]): boolean => held.length === now.length && held.every((entry, at) => entry === now[at]);

/**
 * Returns `derive` held per source. `entriesOf` lists the entries of a source that the derivation reads, each compared by
 * identity, so the derivation runs again only where an entry is added, removed or replaced.
 */
export function heldPerEntries<S extends object, T>(entriesOf: (source: S) => readonly unknown[], derive: (source: S) => T): (source: S) => T {
	const held = new WeakMap<S, { entries: readonly unknown[]; value: T }>();
	return (source: S): T => {
		// A copy, since a source such as a list of steppers can return itself as its entries and then change in place.
		const entries = [...entriesOf(source)];
		const last = held.get(source);
		if (last !== undefined && sameEntries(last.entries, entries)) return last.value;
		const value = derive(source);
		held.set(source, { entries, value });
		return value;
	};
}

/** The keys and values of a record, as the entries a derivation over the record reads. */
export const recordEntries = (record: Readonly<Record<string, unknown>>): readonly unknown[] => Object.entries(record).flat();

/** Each stepper followed by the key and the step of each of its steps, as a derivation over the steppers' steps reads them. */
export const stepperEntries = (steppers: readonly AStepper[]): unknown[] => steppers.flatMap((stepper) => [stepper, ...Object.entries(stepper.steps).flat()]);

/** Whether `held` lists `stepperEntries` of the steppers now, compared in place, so a read of an unchanged set doesn't copy its steps. */
function holdsSteps(held: readonly unknown[], steppers: readonly AStepper[]): boolean {
	let at = 0;
	for (const stepper of steppers) {
		if (held[at++] !== stepper) return false;
		const { steps } = stepper;
		for (const key of Object.keys(steps)) if (held[at++] !== key || held[at++] !== steps[key]) return false;
	}
	return at === held.length;
}

/**
 * Returns `derive` held per list of steppers. The derivation runs again where a stepper or a step is added, removed or replaced,
 * as `heldPerEntries` over `stepperEntries` does. A read of an unchanged list compares each entry in place, so resolving each line
 * against the steps doesn't allocate a copy of every step.
 */
export function heldPerSteps<T>(derive: (steppers: readonly AStepper[]) => T): (steppers: readonly AStepper[]) => T {
	const held = new WeakMap<readonly AStepper[], { entries: readonly unknown[]; value: T }>();
	return (steppers: readonly AStepper[]): T => {
		const last = held.get(steppers);
		if (last !== undefined && holdsSteps(last.entries, steppers)) return last.value;
		const value = derive(steppers);
		held.set(steppers, { entries: stepperEntries(steppers), value });
		return value;
	};
}
