/**
 * Which of a config's features run again, from what each read and wrote when it last ran (its trace) and what holds now. A feature's
 * result is evidence about what it read, so it stands until its own source or something it read changes. The relations are PROV's: a
 * feature `used` what it read and `generated` what it wrote, and a feature that used what another generated was informed by it.
 *
 * A source a feature read, such as a stepper whose steps it ran, is checked by its digest. A store key a feature read states what each
 * earlier feature had written under it, by the digest of its content apart from the actuality (`RunContent`). The feature holds while each of them still
 * writes that, and no other feature listed before it writes the key: a read of a type returns what every writer of the type wrote. A key whose
 * writer isn't listed any longer is an input that changed. A trace's `used` holds only what the feature read before writing it, which its
 * recorder ensures. What a feature did outside the store that outlives it is a key too, which every feature reads (`OUTSIDE_STORE`).
 *
 * Whether a feature that runs again writes the same content is known once it ran, so a plan made before it runs holds each of its readers as running
 * again, and the actuality asks again after each feature. What a feature that runs for the first time writes is known then too, which adds each reader of it. A feature with a trace yet to be recorded, or one that failed partway, may read the output of
 * each feature listed before it.
 *
 * The store of an actuality starts empty, so a current feature that wrote what a feature that runs again reads runs again to provide it.
 */
import { CAUSE, type TEndedTrace, type TFeatureTrace, type TPresent, type TRan, type TRerun } from "../domains/feature-trace.js";

/** A digest that may be absent, as a cause states it: null where it is. */
const heldOrNull = (digest: string | undefined): string | null => (digest === undefined ? null : digest);

/** Whether `reader` may read what `generator` wrote, so a failure of the generator leaves the reader's verdict open: the reader read what it wrote before, or reads a key it wrote. A feature without a
 *  trace of a run that passed may read any of it, and one without a trace may write any of it. */
export const readsOutputOf = (generator: TEndedTrace | undefined, path: string, reader: TFeatureTrace | undefined): boolean =>
	generator === undefined || reader?.passed !== true || Object.entries(reader.used).some(([key, written]) => path in written || key in generator.generated);

/** The features of `listed` that run again, a generator before a feature that used its output and otherwise as listed, each with why.
 *  `age` is the instant the actuality that left `traces` was recorded. `ran` holds the features that already ran again: each feature that read
 *  what one of them wrote runs only where that differs now, and one that has yet to run may write other content, so its readers run. A trace of a feature that isn't listed is left out, so what that
 *  feature generated is an input to its readers. */
export function featuresToRun(listed: readonly string[], traces: readonly TFeatureTrace[], present: TPresent, age: number, ran: readonly TRan[] = []): TRerun[] {
	const traceOf = (path: string) => traces.find((one) => one.path === path && listed.includes(path));
	const ranAgain = new Map(ran.map((one) => [one.path, one]));
	const generatedBy = (path: string) => (ranAgain.get(path) ?? traceOf(path))?.generated ?? {};
	const before = (one: string, other: string) => listed.indexOf(one) < listed.indexOf(other);
	/** The keys through which `reader` reads what `generator` writes: each key it read after the generator wrote it, and each it read that the generator writes and is listed before it. A
	 *  reader without a trace of a run that passed may read every key that a generator listed before it writes. */
	const readOf = (generator: string, reader: string): readonly string[] => {
		if (generator === reader) return [];
		const [generated, trace] = [generatedBy(generator), traceOf(reader)];
		if (trace?.passed !== true) return before(generator, reader) ? Object.keys(generated) : [];
		return Object.entries(trace.used).flatMap(([key, written]) => (generator in written || (key in generated && before(generator, reader)) ? [key] : []));
	};
	const informs = (generator: string, reader: string) => readOf(generator, reader).length > 0;
	const differsFor = (generator: string, reader: string) => readOf(generator, reader).some((key) => traceOf(reader)?.used[key]?.[generator] !== generatedBy(generator)[key]);

	const reruns = new Map<string, TRerun>();
	for (const path of listed.filter((each) => !ranAgain.has(each))) {
		const trace = traceOf(path);
		if (trace === undefined) reruns.set(path, { path, cause: { kind: CAUSE.untraced, age } });
		else if (trace.untested !== undefined) reruns.set(path, { path, cause: { kind: CAUSE.untested, ...trace.untested, age } });
		else if (!trace.passed) reruns.set(path, { path, cause: { kind: CAUSE.failed, age } });
		else if (present.sources[path] !== trace.source)
			reruns.set(path, { path, cause: { kind: CAUSE.source, of: path, was: heldOrNull(trace.source), now: heldOrNull(present.sources[path]), age } });
		else {
			const source = Object.entries(trace.sources).find(([key, read]) => present.fingerprints[key] !== read);
			const unlisted = Object.entries(trace.used).find(([, written]) => Object.keys(written).some((writer) => !listed.includes(writer)));
			if (source !== undefined) reruns.set(path, { path, cause: { kind: CAUSE.input, of: source[0], was: source[1], now: heldOrNull(present.fingerprints[source[0]]), age } });
			else if (unlisted !== undefined) reruns.set(path, { path, cause: { kind: CAUSE.read, of: unlisted[0], age } });
		}
	}

	// A feature runs again where it reads what a feature that has yet to run again writes, or where what an earlier one wrote differs from what it read, and so on along each chain; then a current feature whose output a rerunning
	// feature reads runs again to provide it, and so on up each chain.
	const grow = (next: () => TRerun[]) => {
		for (let found = next(); found.length > 0; found = next()) for (const rerun of found) reruns.set(rerun.path, rerun);
	};
	const waiting = () => listed.filter((path) => !reruns.has(path) && !ranAgain.has(path));
	grow(() =>
		waiting().flatMap((path): TRerun[] => {
			const by = listed.find((other) => (reruns.has(other) ? informs(other, path) : differsFor(other, path)));
			return by === undefined ? [] : [{ path, cause: { kind: CAUSE.informed, of: by, age } }];
		}),
	);
	grow(() =>
		waiting().flatMap((path): TRerun[] => {
			const reader = listed.find((other) => reruns.has(other) && informs(path, other));
			return reader === undefined ? [] : [{ path, cause: { kind: CAUSE.provides, of: reader, age } }];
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
