/** The composition root of core's steppers: the store of another instance's records, which the Haibun stepper mounts, the
 *  host's speech and screen capture, which the narrator reads, the package that holds a file, which names a waypoint's
 *  library, and the source that declares each step, which a step's definition links. */
import { endpointFetch } from "../lib/transport/adapters/endpoint-fetch.js";
import { ORIGIN_IN } from "../lib/domains/declared-at.js";
import { RemoteQuadStore, type TRemoteQuadStoreConfig } from "../lib/transport/adapters/remote-quad-store.js";
import { packageNameOf } from "../lib/adapters/workspace-lib.js";
import { speech } from "./adapters/speech.js";
import type { TSpeech } from "./ports.js";
import { isSourceFile, lineLocation, originLocation, repositoryLocationOf, sourceText, stepLocation } from "../lib/adapters/source-files.js";
import { sourceAddress, sourceLink, type TDeclaredSource, type TSourceBases, type TSourceName } from "../lib/domains/source-link.js";
import type { TWorld } from "../lib/actuality/domains/world.js";
import { AStepper, stepsSource } from "../lib/steps/domains/stepper.js";
import { constructorName } from "../lib/domains/constructor-name.js";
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

/** The key a served source is held by. A package's name doesn't hold a space. */
const namedAs = ({ package: pkg, path }: TSourceName): string => `${pkg} ${path}`;

// C-DECISION: an instance serves a source file only where it linked it, or where a loaded stepper or domain declares it. A file that a
// line or a record names is linked only where it is of a kind a source has (`isSourceFile`), since a caller who may write a record could
// otherwise name any file of the host, such as an `.env`, and read it back.
/** The source that declares each step of `steppers`, by the module that declared the stepper's steps, and each domain a module
 *  declares, by its origin, each under the base `bases` states for its package, or at the address where the instance serves it. A step
 *  another host declares isn't one of `steppers`, so it doesn't link a source. A domain a feature or a call declares doesn't link a
 *  module's source. A line of a feature links its file where a package holds the file. */
export const declaredSources = (steppers: readonly AStepper[], bases: TSourceBases, world: Pick<TWorld, "domains" | "runtime">): TDeclaredSources => {
	/** The file of each source the instance links at its own address. */
	const served = new Map<string, string>();
	const linked = (declared: TDeclaredSource) =>
		sourceLink(declared, bases, (source) => {
			served.set(namedAs(source), declared.path);
			return sourceAddress(world.runtime.records, source);
		});
	const stepOf = (stepper: AStepper, stepName: string) => linked(stepLocation(stepsSource(stepper.steps).module, classesOf(stepper), stepName));
	const sources: TDeclaredSources = {
		step: ({ stepperName, stepName }) => {
			const stepper = steppers.find((each) => constructorName(each) === stepperName);
			return stepper === undefined ? undefined : stepOf(stepper, stepName);
		},
		domain: ({ origin }) => (origin.in === ORIGIN_IN.module ? linked(originLocation(origin)) : undefined),
		line: (line) => {
			const declared = lineLocation(line);
			return declared === undefined || !isSourceFile(declared.path) ? undefined : linked(declared);
		},
		path: (file) => lineLocation({ path: file, lineNumber: 1 })?.fromRepository,
		location: repositoryLocationOf,
		read: (source) => {
			const held = served.get(namedAs(source)) ?? declaredFile(source);
			return held === undefined ? undefined : { package: source.package, path: source.path, text: sourceText(held) };
		},
	};
	/** Links each declaration that is loaded, so a source is served to a reader that didn't read the definition that links it. */
	const declaredFile = (source: TSourceName): string | undefined => {
		for (const stepper of steppers) for (const stepName of Object.keys(stepper.steps)) stepOf(stepper, stepName);
		for (const domain of Object.values(world.domains)) sources.domain(domain);
		return served.get(namedAs(source));
	};
	return sources;
};
