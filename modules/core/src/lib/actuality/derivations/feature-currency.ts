/**
 * Which of a config's features run again, from what each read and wrote when it last ran (its trace) and what holds now. A feature's
 * result is evidence about what it read, so it stands until its own source or something it read changes. The relations are PROV's: a
 * feature `used` what it read and `generated` what it wrote, and a feature that used what another generated was informed by it.
 *
 * A source a feature read, such as a stepper whose steps it ran, is checked by its digest. A store key a feature read states what each
 * earlier feature had written under it, by the digest of its content apart from the actuality (`RunContent`). The feature holds while each of them still
 * writes that, and no other feature listed before it writes the key: a read of a type returns what every writer of the type wrote. A key whose
 * writer isn't listed any longer is an input that changed. A trace's `used` leaves out what the feature wrote itself, which its
 * recorder ensures. A file that a step's argument names is a key by its path (`fileKeysOf`). What else a feature did outside the store that outlives it is a key too, which every feature reads (`OUTSIDE_STORE`).
 *
 * Whether a feature that runs again writes the same content is known once it ran, so a plan made before it runs holds each of its readers as running
 * again, and the actuality asks again after each feature. What a feature that runs for the first time writes is known then too, which adds each reader of it. A feature with a trace yet to be recorded, or one that failed partway, may read the output of
 * each feature listed before it.
 *
 * What a changed feature reads is known once it ran. Where it read what an earlier listed feature writes that hasn't run (`lackedBy`), it ends untested, and as such may read what each earlier feature
 * writes, so the next plan runs those before it.
 *
 * The store of an actuality starts empty, so a current feature that wrote what a feature that runs again reads runs again to provide it.
 */
import { CAUSE, type TEndedTrace, type TFeatureTrace, type TPlaced, type TPresent, type TRan, type TRerun, type TWritten } from "../domains/feature-trace.js";

/** A digest that may be absent, as a cause states it: null where it is. */
const heldOrNull = (digest: string | undefined): string | null => (digest === undefined ? null : digest);

/** The keys through which a reader that `used` them reads what the feature at `path` `generated`: each key it read after that feature wrote it, and each it read that the feature writes where that
 *  feature runs `before` it. A reader without a trace of a run that passed states no `used`, and may read every key that a feature before it writes. */
const keysRead = (path: string, generated: TWritten, used: readonly (readonly [string, TWritten])[] | undefined, before: boolean): string[] =>
	used === undefined ? (before ? Object.keys(generated) : []) : used.flatMap(([key, written]) => (path in written || (before && key in generated) ? [key] : []));

/** Whether `reader` may read what `generator` wrote, so a failure of the generator leaves the reader's verdict open (`keysRead`). A feature without a trace of a run that passed may read any of it, and
 *  one without a trace may write any of it. */
export const readsOutputOf = (generator: TEndedTrace | undefined, path: string, reader: TFeatureTrace | undefined): boolean =>
	generator === undefined || reader?.passed !== true || keysRead(path, generator.generated, Object.entries(reader.used), true).length > 0;

/** What the order of the features is read from: what each read and wrote as it last ran, and whether it passed. */
type TReadsAndWrites = Pick<TFeatureTrace, "path" | "passed" | "used" | "generated">;

/** What each of `listed` reads of what the others write, from their last traces. `ran` holds the features that already ran again, which wrote what they state there. A trace of a feature
 *  that isn't listed is left out, so what that feature generated is an input to its readers. */
class FeatureReads<T extends TReadsAndWrites> {
	readonly #traces: ReadonlyMap<string, T>;
	/** The keys each feature read as it last ran and passed, with what each writer had written under them. */
	readonly #used: ReadonlyMap<string, readonly (readonly [string, TWritten])[]>;
	readonly #ran: ReadonlyMap<string, TRan>;
	readonly #place: ReadonlyMap<string, number>;

	constructor(
		readonly listed: readonly string[],
		traces: readonly T[],
		ran: readonly TRan[] = [],
	) {
		this.#place = new Map(listed.map((path, at) => [path, at]));
		this.#traces = new Map(traces.filter(({ path }) => this.#place.has(path)).map((one) => [one.path, one]));
		this.#used = new Map([...this.#traces].flatMap(([path, { passed, used }]) => (passed ? [[path, Object.entries(used)]] : [])));
		this.#ran = new Map(ran.map((one) => [one.path, one]));
	}

	traceOf = (path: string): T | undefined => this.#traces.get(path);
	ranAgain = (path: string): boolean => this.#ran.has(path);
	#generatedBy = (path: string): TWritten => (this.#ran.get(path) ?? this.traceOf(path))?.generated ?? {};
	#before = (one: string, other: string): boolean => Number(this.#place.get(one)) < Number(this.#place.get(other));

	/** The keys through which `reader` reads what `generator` writes (`keysRead`), where the generator runs before it where it is listed before it. */
	readOf = (generator: string, reader: string): readonly string[] =>
		generator === reader ? [] : keysRead(generator, this.#generatedBy(generator), this.#used.get(reader), this.#before(generator, reader));
	informs = (generator: string, reader: string): boolean => this.readOf(generator, reader).length > 0;
	differsFor = (generator: string, reader: string): boolean =>
		this.readOf(generator, reader).some((key) => this.traceOf(reader)?.used[key]?.[generator] !== this.#generatedBy(generator)[key]);
	/** Returns the first feature listed before `path` that hasn't run again and writes under a key of `used`, which `path` read as it ran, with that key, or undefined where none does. */
	lackedBy = ({ path, used }: Pick<TFeatureTrace, "path" | "used">): { writer: string; key: string } | undefined => {
		const unrun = this.listed.filter((writer) => this.#before(writer, path) && !this.ranAgain(writer));
		return unrun.flatMap((writer) => Object.keys(used).flatMap((key) => (key in this.#generatedBy(writer) ? [{ writer, key }] : [])))[0];
	};
	order = (): TPlaced[] => orderByReads(this.listed, this.readOf);
}

/** The order of the features `listed` that what each read and wrote as it left `traces` gives, with why each stands where it does (`orderByReads`). `ran` is that of `featuresToRun`. */
export const featureOrder = (...of: ConstructorParameters<typeof FeatureReads<TReadsAndWrites>>): TPlaced[] => new FeatureReads(...of).order();

/** Returns the first feature whose writes the feature `ended` read before that one ran, with the key it read them by, where `ran` holds those that ran: what it read isn't what the actuality gives it, so its
 *  result isn't a verdict. Undefined where it lacked none. */
export const lackedBy = (listed: readonly string[], traces: readonly TFeatureTrace[], ran: readonly TRan[], ended: Pick<TFeatureTrace, "path" | "used">) =>
	new FeatureReads(listed, traces, ran).lackedBy(ended);

/** What a failure holds back of a run's features, or of a suite's lanes: each that may read what one that failed leaves, and each that may read what one held back so would leave, all for that one failure. */
export class HeldReaders<T, F> {
	/** The failure of each that failed, and of each that it holds back. */
	readonly #failures = new Map<T, F>();

	constructor(private readonly mayRead: (writer: T, reader: T) => boolean) {}

	failed(one: T, failure: F): void {
		this.#failures.set(one, failure);
	}

	/** Returns the failure that holds `reader` back, or undefined where none does. */
	heldBy(reader: T): F | undefined {
		const failure = this.#failures.get(reader) ?? [...this.#failures].find(([writer]) => this.mayRead(writer, reader))?.[1];
		if (failure !== undefined) this.#failures.set(reader, failure);
		return failure;
	}
}

/** The features of `listed` that run again, in the order `orderByReads` gives, each with why.
 *  `age` is the instant the actuality that left `traces` was recorded. `ran` holds the features that already ran again: each feature that read
 *  what one of them wrote runs only where that differs now, and one that has yet to run may write other content, so its readers run. */
export function featuresToRun(listed: readonly string[], traces: readonly TFeatureTrace[], present: TPresent, age: number, ran: readonly TRan[] = []): TRerun[] {
	const reads = new FeatureReads(listed, traces, ran);
	const { traceOf, ranAgain, informs, differsFor } = reads;

	const reruns = new Map<string, TRerun>();
	for (const path of listed.filter((each) => !ranAgain(each))) {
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
	const waiting = () => listed.filter((path) => !reruns.has(path) && !ranAgain(path));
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

	return reads.order().flatMap(({ path }) => {
		const rerun = reruns.get(path);
		return rerun === undefined ? [] : [rerun];
	});
}

/** `paths` in the order that their reads give, each with why it stands where it does: one follows every other whose writes reach it, through `readOf` or a chain of such reads, and otherwise keeps
 *  its listed place. Those that read each other's writes in a cycle stand together, in their listed order, where the first of them may stand. The order depends on the reads and the listed order alone. */
export function orderByReads(paths: readonly string[], readOf: (writer: string, reader: string) => readonly string[]): TPlaced[] {
	const read = new Map(
		paths.map((reader) => [reader, new Map(paths.map((writer) => [writer, writer === reader ? [] : readOf(writer, reader)] as const).filter(([, keys]) => keys.length > 0))]),
	);
	const reaching = new Map(
		paths.map((path) => {
			const found = new Set<string>();
			const reached = (at: string) => {
				for (const writer of read.get(at)?.keys() ?? []) found.add(writer);
			};
			reached(path);
			// A set's iteration reaches what is added to it as it goes, so each writer adds its own.
			found.forEach(reached);
			return [path, found];
		}),
	);
	const reaches = (writer: string, reader: string) => reaching.get(reader)?.has(writer) === true;
	const placed: TPlaced[] = [];
	for (let left = paths; left.length > 0; ) {
		const [first] = left.filter((path) => left.every((other) => !reaches(other, path) || reaches(path, other)));
		const together = left.filter((path) => path === first || (first !== undefined && reaches(path, first) && reaches(first, path)));
		for (const path of together) placed.push({ path, after: Object.fromEntries(read.get(path) ?? []), among: together.filter((other) => other !== path) });
		left = left.filter((path) => !together.includes(path));
	}
	return placed;
}
