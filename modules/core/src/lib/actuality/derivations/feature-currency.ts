/**
 * Which of a config's features run again, from what each read and wrote when it last ran (its trace) and what holds now. A feature's
 * result is evidence about what it read, so it stands until its own source or something it read changes. The relations are PROV's: a
 * feature `used` what it read and `generated` what it wrote, and a feature that used what another generated was informed by it.
 *
 * A thing a feature read is checked in one of two ways. A thing that a listed feature generated carries its generator's currency: it is
 * as that feature left it where that feature is current. Any other thing is an input, checked by its fingerprint: a file's digest, a
 * record's version or a proof's verdict. A trace's `used` holds only what the feature read before writing it, which its recorder ensures.
 *
 * A trace whose reads and writes are recorded states them whole. Any other feature may have read the output of each feature listed before
 * it: one with a trace yet to be recorded, one that failed partway, and one whose actuality recorded its inputs alone. A feature whose
 * writes aren't recorded may have written what any feature listed after it read, and the store may have lost all of it.
 *
 * A feature that runs again reads its generators' output from the store, so a current generator whose output the store has lost runs
 * again to provide it. That feature read what it read before, so its other readers stay current.
 */
import { RERUN, type TFeatureTrace, type TPresent, type TRerun } from "../domains/feature-trace.js";

/** Where either trace leaves open what one feature read of another's output, which may be any of it. */
const ANY_OUTPUT = "any";

/** The features of `listed` that run again, a generator before a feature that used its output and otherwise as listed, each with why.
 *  A trace of a feature that isn't listed is left out, so what that feature generated is an input to its readers. */
export function featuresToRun(listed: readonly string[], traces: readonly TFeatureTrace[], present: TPresent): TRerun[] {
	const traceOf = (path: string) => traces.find((one) => one.path === path && listed.includes(path));
	const whole = (path: string) => traceOf(path)?.recorded === true && traceOf(path)?.passed === true;
	const before = (one: string, other: string) => listed.indexOf(one) < listed.indexOf(other);
	const recordedGenerators = (reader: string, key: string) =>
		listed.filter((path) => path !== reader && traceOf(path)?.recorded === true && traceOf(path)?.generated.includes(key));
	/** The keys of what `generator` wrote that `reader` may have read, or each key where either trace leaves that open. */
	const readOf = (generator: string, reader: string): readonly string[] | typeof ANY_OUTPUT => {
		const [made, read] = [traceOf(generator), traceOf(reader)];
		if (made?.recorded !== true || !whole(reader)) return before(generator, reader) ? ANY_OUTPUT : [];
		return made.generated.filter((key) => read !== undefined && key in read.used);
	};
	const informs = (generator: string, reader: string) => generator !== reader && readOf(generator, reader).length > 0;
	const lostFor = (generator: string, reader: string) => {
		const keys = readOf(generator, reader);
		const made = traceOf(generator);
		if (made?.recorded !== true) return keys.length > 0;
		return (keys === ANY_OUTPUT ? made.generated : keys).some((key) => !present.held.has(key));
	};

	const reruns = new Map<string, TRerun>();
	for (const path of listed) {
		const trace = traceOf(path);
		if (trace === undefined) reruns.set(path, { path, why: RERUN.untraced });
		else if (!trace.passed) reruns.set(path, { path, why: RERUN.failed });
		else if (present.sources[path] !== trace.source) reruns.set(path, { path, why: RERUN.source });
		else {
			const changed = Object.entries(trace.used).find(([key, read]) => recordedGenerators(path, key).length === 0 && present.fingerprints[key] !== read);
			if (changed !== undefined) reruns.set(path, { path, why: RERUN.input, of: changed[0] });
		}
	}

	// A feature informed by a rerunning feature runs again, and so on along each chain; then a current feature whose output a rerunning
	// feature reads, and the store has lost, runs again to provide it, and so on up each chain.
	const grow = (next: () => TRerun[]) => {
		for (let found = next(); found.length > 0; found = next()) for (const rerun of found) reruns.set(rerun.path, rerun);
	};
	const waiting = () => listed.filter((path) => !reruns.has(path));
	grow(() =>
		waiting().flatMap((path): TRerun[] => {
			const by = listed.find((other) => reruns.has(other) && informs(other, path));
			return by === undefined ? [] : [{ path, why: RERUN.informed, of: by }];
		}),
	);
	grow(() =>
		waiting().flatMap((path): TRerun[] => {
			const reader = listed.find((other) => reruns.has(other) && informs(path, other) && lostFor(path, other));
			return reader === undefined ? [] : [{ path, why: RERUN.provides, of: reader }];
		}),
	);

	return orderFeatures(
		listed.filter((path) => reruns.has(path)),
		informs,
	).flatMap((path) => {
		const rerun = reruns.get(path);
		return rerun === undefined ? [] : [rerun];
	});
}

/** `paths` in order: each after every other path that `informs` it, and otherwise as listed. Paths that inform each other keep their
 *  listed order after the paths the relation orders. */
export function orderFeatures(paths: readonly string[], informs: (generator: string, reader: string) => boolean): string[] {
	const placed = new Set<string>();
	const ready = () => paths.find((path) => !placed.has(path) && paths.every((other) => other === path || placed.has(other) || !informs(other, path)));
	for (let found = ready(); found !== undefined; found = ready()) placed.add(found);
	return [...placed, ...paths.filter((path) => !placed.has(path))];
}
