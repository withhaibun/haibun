/**
 * The step a name names among the steps of several steppers. A line, a page and a route that name a read by its step's name each call the
 * same step, so a deployment's own read of a record is the one every caller reaches.
 */
import type { TStepDescriptor } from "../domains/step-discovery.js";

/** What names a step, and whether it leaves the name to another step. */
type TNamedStep = { method: string } & Pick<TStepDescriptor, "stepperName" | "stepName"> & Partial<Pick<TStepDescriptor, "fallback">>;

/** Whether `step` takes the name `current` holds: where no step holds it, and where `current` alone is a fallback. */
const takesName = (current: TNamedStep | undefined, step: TNamedStep): boolean => current === undefined || (current.fallback === true && step.fallback !== true);

/** Returns `steps` by each step's name and by its method. Two steppers may offer one step name, and the name names the step a line of both
 *  resolves to: the one that isn't a fallback. Where both are alike, it names the first of `steps`. A method names its stepper, so it names one step. */
export function stepsByName<T extends TNamedStep>(steps: Iterable<T>): Map<string, T> {
	const byName = new Map<string, T>();
	for (const step of steps) {
		if (takesName(byName.get(step.stepName), step)) byName.set(step.stepName, step);
		if (!byName.has(step.method)) byName.set(step.method, step);
	}
	return byName;
}
