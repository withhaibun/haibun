/** The composition root of core's steppers: the store of another instance's records, which the Haibun stepper mounts, the
 *  host's speech and screen capture, which the narrator reads, the package that holds a file, which names a waypoint's
 *  library, and the source that declares each step, which a step's definition links. */
import { statedFetch } from "../lib/transport/adapters/endpoint-fetch.js";
import { ORIGIN_IN } from "../lib/domains/declared-at.js";
import { RemoteQuadStore, type TRemoteQuadStoreConfig } from "../lib/transport/adapters/remote-quad-store.js";
import { dirname } from "node:path";
import { checkoutOf } from "../lib/adapters/listed-files.js";
import { packageNameOf } from "../lib/adapters/workspace-lib.js";
import { speech } from "./adapters/speech.js";
import type { TSpeech } from "./ports.js";
import { checkoutsOf, fileOfSource, isServableSource, lineLocation, originLocation, sourcePathOfFile, sourceText, stepLocation } from "../lib/adapters/source-files.js";
import {
	sourceAddress,
	sourceBase,
	sourceFileLink,
	sourceLink,
	sourceNamed,
	sourcePathOf,
	type TDeclaredSource,
	type TSourceBases,
	type TSourceName,
} from "../lib/domains/source-link.js";
import type { TWorld } from "../lib/actuality/domains/world.js";
import { AStepper, stepsSource } from "../lib/steps/domains/stepper.js";
import { constructorName } from "../lib/domains/constructor-name.js";
import type { TDeclaredSources } from "../lib/steps/domains/step-discovery.js";

/** The store at another instance's address, for the types `config` names. */
/** A store of a remote instance's records, read through the exit for that instance's address. */
export const remoteQuadStore = (config: Omit<TRemoteQuadStoreConfig, "fetchImpl">): RemoteQuadStore =>
	new RemoteQuadStore({ ...config, fetchImpl: statedFetch(config.url, "the instance a federate step states") });

/** The host's speech and screen capture, whose speech model is in `speechDir`. */
export const hostSpeech = (speechDir: string | undefined): TSpeech => speech(speechDir);

/** The name of the package that holds the file at `path`, or undefined where a package doesn't hold it. */
export const packageOf = (path: string): string | undefined => packageNameOf(path);

/** The names of a stepper's class and of each class it extends below AStepper. */
function classesOf(stepper: AStepper | undefined): string[] {
	const names: string[] = [];
	for (let at = stepper === undefined ? null : Object.getPrototypeOf(stepper); at !== null && at !== AStepper.prototype; at = Object.getPrototypeOf(at))
		names.push(constructorName(at));
	return names;
}

// C-DECISION: an instance serves a source file of a checkout where a loaded stepper or domain declares it, and any other file only where it is of a kind a
// source has and git lists it in the checkout of the working directory or of a loaded stepper (`isServableSource`), whichever record or line names
// it. A record's source address therefore resolves in each later process as it does in the one that wrote it, and a caller who writes a record that
// names another file of the host can't read that file back. A config isn't served, since its options can hold secrets.
// Outside a checkout git lists no file, so a declaration states its link and the instance serves the text of none.
/** The source that declares each step of `steppers`, by the module that declared the stepper's steps, and each domain a module
 *  declares, by its origin, each under the base `bases` states for its package, or at the address where the instance serves it. A step
 *  another host declares isn't one of `steppers`, so it doesn't link a source. A domain a feature or a call declares doesn't link a
 *  module's source. A line of a feature links its file where a package holds the file and a base names it or the instance may serve it. */
export const declaredSources = (steppers: readonly AStepper[], bases: TSourceBases, world: Pick<TWorld, "domains" | "runtime">): TDeclaredSources => {
	/** The file of each source the instance links at its own address, by its source path. */
	const served = new Map<string, string>();
	/** The checkouts of the loaded steppers and the working directory, read once a line or a record names a file. */
	let held: ReadonlySet<string> | undefined;
	const checkouts = () => (held ??= checkoutsOf(steppers.map(({ steps }) => stepsSource(steps).module)));
	const addressOf = (source: TSourceName) => sourceAddress(world.runtime.records, source);
	const linked = (declared: TDeclaredSource) =>
		sourceLink(declared, bases, (source) => {
			if (checkoutOf(dirname(declared.path)) !== undefined) served.set(sourcePathOf(source), declared.path);
			return addressOf(source);
		});
	/** The file of `source`, where a declaration read before linked it, or where git lists it in one of the checkouts. */
	const servedFile = (source: TSourceName): string | undefined => {
		const file = served.get(sourcePathOf(source)) ?? fileOfSource(source, checkouts());
		return file !== undefined && (served.has(sourcePathOf(source)) || isServableSource(file, checkouts())) ? file : undefined;
	};
	const stepOf = (stepper: AStepper, stepName: string) => linked(stepLocation(stepsSource(stepper.steps).module, classesOf(stepper), stepName));
	const sources: TDeclaredSources = {
		step: ({ stepperName, stepName }) => {
			const stepper = steppers.find((each) => constructorName(each) === stepperName);
			return stepper === undefined ? undefined : stepOf(stepper, stepName);
		},
		domain: ({ origin }) => (origin.in === ORIGIN_IN.module ? linked(originLocation(origin)) : undefined),
		line: (line) => {
			const declared = lineLocation(line);
			if (declared === undefined || (sourceBase(declared.package, bases) === undefined && !isServableSource(declared.path, checkouts()))) return undefined;
			return linked(declared);
		},
		path: sourcePathOfFile,
		linkOf: (sourcePath) => {
			const source = sourceNamed(sourcePath);
			if (source === undefined || (sourceBase(source.package, bases) === undefined && servedFile(source) === undefined)) return undefined;
			return sourceFileLink(source, bases, addressOf);
		},
		read: (source) => {
			const held = servedFile(source) ?? declaredFile(source);
			return held === undefined ? undefined : { package: source.package, path: source.path, text: sourceText(held) };
		},
	};
	/** Links each declaration that is loaded, so a source is served to a reader that didn't read the definition that links it. */
	const declaredFile = (source: TSourceName): string | undefined => {
		for (const stepper of steppers) for (const stepName of Object.keys(stepper.steps)) stepOf(stepper, stepName);
		for (const domain of Object.values(world.domains)) sources.domain(domain);
		return served.get(sourcePathOf(source));
	};
	return sources;
};
