/** The composition root of core's steppers: the store of another instance's records, which the Haibun stepper mounts, the
 *  host's speech and screen capture, which the narrator reads, the package that holds a file, which names a waypoint's
 *  library, and the source that declares each step, which a step's definition links. */
import { endpointFetch } from "../lib/transport/adapters/endpoint-fetch.js";
import { domainDeclaredAt } from "../lib/domains/declared-at.js";
import { RemoteQuadStore, type TRemoteQuadStoreConfig } from "../lib/transport/adapters/remote-quad-store.js";
import { packageNameOf } from "../lib/adapters/workspace-lib.js";
import { speech } from "./adapters/speech.js";
import type { TSpeech } from "./ports.js";
import { pathToFileURL } from "node:url";
import { callLocation, lineLocation, stepLocation } from "../lib/adapters/source-files.js";
import { sourceLink, type TDeclaredSource, type TSourceBases } from "../lib/domains/source-link.js";
import { AStepper, stepsDeclaredIn } from "../lib/steps/domains/stepper.js";
import { constructorName } from "../lib/domains/util.js";
import type { TDeclaredSources } from "../lib/steps/domains/step-discovery.js";

/** The store at another instance's address, for the types `config` names. */
/** A store of a remote instance's records, read through the exit for that instance's address. */
export const remoteQuadStore = (config: Omit<TRemoteQuadStoreConfig, "fetchImpl">): RemoteQuadStore =>
	new RemoteQuadStore({ ...config, fetchImpl: endpointFetch(config.url, "the instance a federate step states") });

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

/** The source that declares each step of `steppers`, by the module that declared the stepper's steps, and each domain, by where
 *  `declareDomain` declared it, each under the base `bases` states for its package, or its file's URL. A step another host declares
 *  isn't one of `steppers`, so it doesn't link a source. A domain that `declareDomain` didn't declare doesn't state where it was
 *  declared, so it doesn't link one either. A line of a feature links its file where a package holds the file. */
export const declaredSources = (steppers: readonly AStepper[], bases: TSourceBases): TDeclaredSources => {
	const linked = (declared: TDeclaredSource) => sourceLink(declared, bases, (file) => pathToFileURL(file).href);
	return {
		step: ({ stepperName, stepName }) => {
			const stepper = steppers.find((each) => constructorName(each) === stepperName);
			const module = stepper === undefined ? undefined : stepsDeclaredIn(stepper.steps);
			return module === undefined ? undefined : linked(stepLocation(module, classesOf(stepper), stepName));
		},
		domain: (domain) => {
			const declaredAt = domainDeclaredAt(domain);
			return declaredAt === undefined ? undefined : linked(callLocation(declaredAt));
		},
		line: (line) => {
			const declared = lineLocation(line);
			return declared === undefined ? undefined : linked(declared);
		},
	};
};
