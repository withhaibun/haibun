/**
 * Which of a config's features run again, from what each read and wrote when it last ran (its trace) and what holds now. A feature's
 * result is evidence about what it read, so it stands until its own source or something it read changes. The relations are PROV's: a
 * feature `used` what it read and `generated` what it wrote, and a feature that used what another generated was informed by it.
 *
 * A source a feature read, such as a stepper whose steps it ran, is checked by its digest. A store key a feature read states the feature
 * that wrote what it read. A key that a listed feature generated carries its generator's currency: it is as that feature left it where that
 * feature is current. A key the store held as actuality started is as the sources derive it, so it holds while they hold. A key whose writer
 * isn't listed any longer is an input that changed. A trace's `used` holds only what the feature read before writing it, which its
 * recorder ensures.
 *
 * A trace whose reads and writes are recorded states them whole. Any other feature may have read the output of each feature listed before
 * it: one with a trace yet to be recorded, one that failed partway, and one whose actuality recorded its inputs alone. A feature whose
 * writes aren't recorded may have written what any feature listed after it read, and the store may have lost all of it.
 *
 * A feature that runs again reads its generators' output from the store, so a current generator whose output the store has lost runs
 * again to provide it. That feature read what it read before, so its other readers stay current.
 */
import { CAUSE, READ_AS_STARTED, type TFeatureTrace, type TPresent, type TRerun, type TStoreTrace } from "../domains/feature-trace.js";

/** A digest that may be absent, as a cause states it: null where it is. */
const heldOrNull = (digest: string | undefined): string | null => (digest === undefined ? null : digest);

/** Where either trace leaves open what one feature read of another's output, which may be any of it. */
const ANY_OUTPUT = "any";

/** The keys of what `generator` wrote that `reader` read after a feature of its actuality wrote them, or `ANY_OUTPUT` where the
 *  generator's writes or the reader's whole reads aren't recorded, as for a reader without a trace or one that failed partway. A key the
 *  reader read as actuality started isn't the output of a feature, since an actuality's store starts empty. */
export function outputRead(generator: TStoreTrace | undefined, reader: TFeatureTrace | undefined): readonly string[] | typeof ANY_OUTPUT {
	if (generator?.recorded !== true || reader?.recorded !== true || !reader.passed) return ANY_OUTPUT;
	return generator.generated.filter((key) => key in reader.used && reader.used[key] !== READ_AS_STARTED);
}

/** Whether `reader` may read what `generator` wrote, so a failure of the generator leaves the reader's verdict open. */
export const readsOutputOf = (generator: TStoreTrace | undefined, reader: TFeatureTrace | undefined): boolean => outputRead(generator, reader).length > 0;

/** The features of `listed` that run again, a generator before a feature that used its output and otherwise as listed, each with why.
 *  `age` is the instant the actuality that left `traces` was recorded. A trace of a feature that isn't listed is left out, so what that
 *  feature generated is an input to its readers. */
export function featuresToRun(listed: readonly string[], traces: readonly TFeatureTrace[], present: TPresent, age: number): TRerun[] {
	const traceOf = (path: string) => traces.find((one) => one.path === path && listed.includes(path));
	const before = (one: string, other: string) => listed.indexOf(one) < listed.indexOf(other);
	/** The keys of what `generator` wrote that `reader` may have read, or each key where either trace leaves that open and the generator ran
	 *  before. A key counts where the generator is listed before the reader, or where the reader's trace names the generator as its writer. */
	// U-DECISION: a read of a label or of the whole store states only its last writer, and its result holds every earlier writer's records,
	// so each generator listed before the reader counts, not the named writer alone; a generator listed after the reader counts where the
	// reader's trace names it, as where the features' order changed since that trace.
	const readOf = (generator: string, reader: string): readonly string[] | typeof ANY_OUTPUT => {
		const read = outputRead(traceOf(generator), traceOf(reader));
		if (read === ANY_OUTPUT) return before(generator, reader) ? read : [];
		const used = traceOf(reader)?.used;
		return before(generator, reader) ? read : read.filter((key) => used?.[key] === generator);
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
		if (trace === undefined) reruns.set(path, { path, cause: { kind: CAUSE.untraced, age } });
		else if (trace.untested !== undefined) reruns.set(path, { path, cause: { kind: CAUSE.untested, ...trace.untested, age } });
		else if (!trace.passed) reruns.set(path, { path, cause: { kind: CAUSE.failed, age } });
		else if (present.sources[path] !== trace.source)
			reruns.set(path, { path, cause: { kind: CAUSE.source, of: path, was: heldOrNull(trace.source), now: heldOrNull(present.sources[path]), age } });
		else {
			const source = Object.entries(trace.sources).find(([key, read]) => present.fingerprints[key] !== read);
			const unlisted = Object.entries(trace.used).find(([, writer]) => writer !== READ_AS_STARTED && !listed.includes(writer));
			if (source !== undefined) reruns.set(path, { path, cause: { kind: CAUSE.input, of: source[0], was: source[1], now: heldOrNull(present.fingerprints[source[0]]), age } });
			else if (unlisted !== undefined) reruns.set(path, { path, cause: { kind: CAUSE.read, of: unlisted[0], age } });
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
			return by === undefined ? [] : [{ path, cause: { kind: CAUSE.informed, of: by, age } }];
		}),
	);
	grow(() =>
		waiting().flatMap((path): TRerun[] => {
			const reader = listed.find((other) => reruns.has(other) && informs(path, other) && lostFor(path, other));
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
