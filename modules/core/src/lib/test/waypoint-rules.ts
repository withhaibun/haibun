/**
 * The rules over the library waypoints of a repository: each waypoint a `waypoints/backgrounds` file of a package states, resolved by the steppers a repository declares as a
 * feature's load resolves it. A line of a proof or a wayfare that no step resolves is a finding, as is each finding of what a proof reads (`proofFindings`).
 */
import { dirname, join, relative } from "node:path";
import { addStepperConcerns } from "../actuality/pipelines/executor.js";
import { holdModuleOptions } from "../actuality/domains/held-module-options.js";
import { nodeFeatureFiles } from "../actuality/adapters/feature-files.js";
import { proofFindings } from "../actuality/derivations/chain-lint.js";
import { Resolver } from "../actuality/pipelines/resolver.js";
import { lintFindingLine, providesWaypoints } from "../domains/goal-resolution.js";
import { setStepperWorldsAndDomains } from "../domains/util.js";
import { AStepper, isUnresolved } from "../steps/domains/stepper.js";
import type { TFound } from "./baseline.js";
import { getDefaultWorld } from "./lib.js";
import { asExpandedFeatures } from "./resolver-features.js";
import { repositoryFiles } from "./step-rules.js";

/** A file of a library's waypoints, by its path from the repository root: its base is the directory that holds its `backgrounds`. */
const LIBRARY_FILE = /(^|\/)waypoints\/backgrounds\/[^/]+\.feature(\.ts)?$/;
const UNRESOLVED_LINE = "is a line of a library waypoint that no step resolves";

/** The steppers of `steppers` that a config can load together, the first of each that states a pattern: a stepper whose step states the pattern of a step of one before it, as each storage does, is left out. */
function loadedTogether(steppers: readonly AStepper[]): AStepper[] {
	const stated = new Set<string>();
	return steppers.filter((stepper) => {
		const patterns = Object.values(stepper.steps).flatMap(({ gwta, exact }) => gwta ?? exact ?? []);
		if (patterns.some((pattern) => stated.has(pattern))) return false;
		for (const pattern of patterns) stated.add(pattern);
		return true;
	});
}

/** Each finding of the library waypoints under `repository`, resolved by those of `declared` that load together: a line of a proof or a wayfare that no step resolves, and what `proofFindings` finds. */
export async function libraryWaypointFindings(repository: string, declared: readonly AStepper[]): Promise<TFound[]> {
	const steppers = loadedTogether(declared);
	const bases = [...new Set(repositoryFiles(repository).flatMap((file) => (LIBRARY_FILE.test(file) ? [join(repository, dirname(dirname(file)))] : [])))];
	const world = getDefaultWorld();
	world.runtime.backgrounds = [];
	addStepperConcerns(world, steppers);
	// Each stepper holds the world, and only those that state waypoints read their options, so the rules open nothing a stepper serves.
	for (const stepper of steppers) await AStepper.prototype.setWorld.call(stepper, world, steppers);
	const waypointers = steppers.filter(providesWaypoints);
	await setStepperWorldsAndDomains(waypointers, world);
	// A library's file reads its group's options as it loads, and a process of the rules states none.
	holdModuleOptions(world.moduleOptions);
	const backgrounds = await nodeFeatureFiles.backgrounds(bases, undefined);
	new Resolver(steppers, []).resolveStepsFromFeatures(asExpandedFeatures(backgrounds));
	return waypointers
		.flatMap((stepper) => stepper.waypointRules())
		.flatMap((rule) => {
			const unresolved = [...rule.proof, ...rule.wayfare].filter(isUnresolved).map((line) => `${UNRESOLVED_LINE}: ${line.in} (${line.action.step.description})`);
			return [...unresolved, ...proofFindings([rule], () => undefined).map(lintFindingLine)].map((finding) => ({ file: relative(repository, rule.source.path), finding }));
		});
}
