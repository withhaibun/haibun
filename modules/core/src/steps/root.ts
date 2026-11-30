/** The composition root of core's steppers: the store of another instance's records, which the Haibun stepper mounts, the
 *  host's speech and screen capture, which the narrator reads, the package that holds a file, which names a waypoint's
 *  library, and the source that declares each step, which a step's definition links. */
import { RemoteQuadStore, type TRemoteQuadStoreConfig } from "../lib/transport/adapters/remote-quad-store.js";
import { packageNameOf } from "../lib/adapters/workspace-lib.js";
import { speech } from "./adapters/speech.js";
import type { TSpeech } from "./ports.js";
import { pathToFileURL } from "node:url";
import { stepLocation } from "../lib/adapters/source-files.js";
import { sourceLink, type TSourceBases } from "../lib/domains/source-link.js";
import { AStepper, stepsDeclaredIn } from "../lib/steps/domains/stepper.js";
import { constructorName } from "../lib/domains/util.js";
import type { TStepSource } from "../lib/steps/domains/step-discovery.js";

/** The store at another instance's address, for the types `config` names. */
export const remoteQuadStore = (config: TRemoteQuadStoreConfig): RemoteQuadStore => new RemoteQuadStore(config);

/** The host's speech and screen capture. */
export const hostSpeech = (): TSpeech => speech;

/** The name of the package that holds the file at `path`, or undefined where a package doesn't hold it. */
export const packageOf = (path: string): string | undefined => packageNameOf(path);

/** The names of a stepper's class and of each class it extends below AStepper. */
function classesOf(stepper: AStepper | undefined): string[] {
	const names: string[] = [];
	for (let at = stepper === undefined ? null : Object.getPrototypeOf(stepper); at !== null && at !== AStepper.prototype; at = Object.getPrototypeOf(at))
		names.push(at.constructor.name);
	return names;
}

/** The source that declares each step of `steppers`, by the module that declared the stepper's steps, each under the base `bases`
 *  states for its package, or its file's URL. A step another host declares isn't one of `steppers`, and doesn't link a source. */
export const declaredStepSources =
	(steppers: readonly AStepper[], bases: TSourceBases): TStepSource =>
	({ stepperName, stepName }) => {
		const stepper = steppers.find((each) => constructorName(each) === stepperName);
		const module = stepper === undefined ? undefined : stepsDeclaredIn(stepper.steps);
		return module === undefined ? undefined : sourceLink(stepLocation(module, classesOf(stepper), stepName), bases, (file) => pathToFileURL(file).href);
	};
