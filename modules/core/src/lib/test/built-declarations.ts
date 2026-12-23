/** The types and page targets that a repository's built steppers declare, beside core's own, as an instance that loads each of them registers them. A script
 *  that writes documents of the declarations reads them here, without starting an instance. */
import { addStepperConcerns } from "../actuality/pipelines/executor.js";
import type { AStepper } from "../steps/domains/stepper.js";
import type { TNamespaceSource } from "../records/domains/namespace.js";
import { declaredTargets } from "../steps/domains/stepper.js";
import { getDefaultWorld } from "./lib.js";
import { sourceDirectoryOf, workspacePackages } from "./repository-files.js";
import { builtSteppersUnder } from "./step-rules.js";

/** The source directories of each package under `modules` of the repository, sorted. */
export const packageSourcesOf = (repository: string, modules: string): string[] => Object.values(workspacePackages(repository, modules)).map(sourceDirectoryOf).sort();

/** The directories of a repository that hold its steppers. */
export type TStepperRoots = { repository: string; roots: readonly string[] };

/** Returns the built steppers under each repository's `roots`. */
export const builtSteppersOf = async (repositories: readonly TStepperRoots[]): Promise<AStepper[]> =>
	(await Promise.all(repositories.map(({ repository, roots }) => builtSteppersUnder(repository, roots)))).flat().map(({ stepper }) => stepper);

/** Returns what the steppers under each repository's `roots` declare. */
export const builtDeclarations = async (repositories: readonly TStepperRoots[]): Promise<TNamespaceSource> => declarationsOf(await builtSteppersOf(repositories));

/** Returns what `steppers` declare, beside core's own declarations. */
export function declarationsOf(steppers: AStepper[]): TNamespaceSource {
	const world = getDefaultWorld();
	addStepperConcerns(world, steppers);
	return { domains: world.domains, targets: steppers.flatMap(declaredTargets) };
}
