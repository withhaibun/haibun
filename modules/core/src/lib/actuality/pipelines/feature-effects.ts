/**
 * The trace of the feature in flight (L5, W3C PROV): what it read of the sources and the store, `prov:used`, and what it wrote,
 * `prov:generated`. The feature's store reports each read and write here, and its steps' dispatch each stepper whose steps ran. A type
 * that records the actuality itself, such as a step's own record, is left out, since every feature writes it and a feature reads its own
 * alone. A page reports each file it loaded by its name, and the trace states the sources of each bundle output a loaded file names; a
 * page whose loads no one observed, such as one a person's browser already held open, reads every bundle output. A store read states what each earlier feature of the actuality had written under the key it read, as the
 * digest of its content apart from the actuality (`RunContent`), so a later plan reads whether each still writes the same. A store that opens empty with each feature hands nothing on, so what a feature reads and writes of its
 * types states no key, and the trace names the type alone (`types`). What a step does outside the store that outlives the feature,
 * as `outlivesFeature` derives from its contract or the code that does it states (`outlivedFeature`), no trace holds, so each run of a feature that does so counts as leaving other content there. A file that a step's argument names
 * is stated by its path in place of that: the feature that writes it generates it, and each that names it, or a directory it is below, reads it.
 *
 * What an instance does as a feature starts is no act of that feature: each actuality starts itself, whichever feature runs first. So what a start cycle does outside the store isn't stated as the feature's,
 * and every feature from there on reads the sources of the stepper whose start cycle read, wrote or ran a step, so a change of it makes each of them stale.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { featureImportsKey, isBundleOutputKey, isFeatureImportsKey } from "../../domains/digest.js";
import { getPersistedDomains } from "../../domains/domains.js";
import type { TWorld } from "../domains/world.js";
import { fileKeysOf, writeKeysOf } from "../derivations/store-keys.js";
import { CAUSE, OUTSIDE_STORE, type TFeatureEffects, type TObservedWrite, type TReachedTypes, type TStoreTrace, type TWritten } from "../domains/feature-trace.js";
import type { TFileUse } from "../../steps/domains/host-files.js";
import { contentHash } from "../../domains/content-address.js";
import { RunContent } from "../derivations/run-content.js";
import { actualityFeatureOf } from "../domains/seq-path.js";

/** The label of a store key: its text before the first ":", or the whole key where it holds none. */
const labelOf = (key: string): string => (key.includes(":") ? key.slice(0, key.indexOf(":")) : key);

/** What each feature of an actuality has written under each store key, by the key and the feature's path. */
export type TWriters = Map<string, Map<string, string>>;

export class FeatureEffects implements TFeatureEffects {
	readonly #used = new Map<string, TWritten>();
	readonly #generated = new Set<string>();
	readonly #emptied = new Set<string>();
	readonly #content: RunContent;
	readonly #reached = new Set<string>();
	readonly #loaded = new Set<string>();
	#unseen = false;
	readonly #served: Readonly<Record<string, readonly string[]>>;
	readonly #instrumentation: ReadonlySet<string>;
	/** The persisted types whose records state no actuality, and those of them that the feature read and wrote. */
	readonly #concerns: ReadonlySet<string>;
	readonly #types = { used: new Set<string>(), generated: new Set<string>() };

	/** The stepper whose start cycle is in progress. */
	readonly #starting = new AsyncLocalStorage<string>();
	#started = false;

	/** The trace of the feature at `path` in `world`, whose actuality's `writers` hold what each feature wrote under each key, and `starters` the steppers whose start cycles acted. */
	constructor(
		private readonly world: TWorld,
		private readonly path: string,
		private readonly writers: TWriters,
		private readonly starters: Set<string> = new Set(),
	) {
		this.#served = world.runtime.servedBundles === undefined ? {} : world.runtime.servedBundles;
		const labels = (records: boolean): string[] =>
			getPersistedDomains(world.domains).flatMap(({ topology }) => ((topology.instrumentation === true) === records ? [topology.persistedAs] : []));
		this.#instrumentation = new Set(labels(true));
		this.#concerns = new Set(labels(false));
		// Every feature reads what earlier features left outside the store.
		this.read(OUTSIDE_STORE);
		this.#content = new RunContent(actualityFeatureOf(world.tag), world.clock.now(), (label) => this.#instrumentation.has(label));
	}

	/** Runs a cycle of the stepper `stepperName` that starts the feature. */
	starting = <T>(stepperName: string, cycle: () => T): T => this.#starting.run(stepperName, cycle);

	/** Ends the start: each act from here on is the feature's, also one of a process that a start cycle left. */
	started(): void {
		this.#started = true;
	}

	/** The stepper whose start cycle acts now, or undefined where the feature acts. */
	#starter = (): string | undefined => (this.#started ? undefined : this.#starting.getStore());

	/** Adds the type `label` to those that the feature itself `did` read or write. */
	#reach(did: keyof TReachedTypes, label: string): void {
		if (this.#concerns.has(label) && this.#starter() === undefined) this.#types[did].add(label);
	}

	/** Whether a start cycle acts now, whose stepper's sources each feature then reads. */
	#byStart(): boolean {
		const starter = this.#starter();
		if (starter !== undefined) this.starters.add(starter);
		return starter !== undefined;
	}

	/** Whether no feature reads another's records of the type `key` names: the type records the actuality, or its store opened empty for this feature, as it does for each. */
	#endsWithFeature = (key: string): boolean => this.#instrumentation.has(labelOf(key)) || this.#emptied.has(labelOf(key));

	// C-DECISION: a read of a record that no feature had written states the record's type, which each later write of the type reaches. A feature that reads a store of thousands of
	// earlier records then states a read for each type, not for each record.
	/** A read of `key`, which a trace states once, with what each other feature before its first read had written under it. A read after the feature's own write is stated too, since a type or a
	 *  record that several features write holds what each of them wrote. What the feature wrote itself is left out. */
	read(key: string): void {
		this.#reach("used", labelOf(key));
		if (this.#endsWithFeature(key)) return;
		this.#byStart();
		if (this.#used.has(key)) return;
		const read = this.writers.has(key) ? key : labelOf(key);
		if (!this.#used.has(read)) this.#used.set(read, Object.fromEntries([...(this.writers.get(read) ?? [])].filter(([writer]) => writer !== this.path)));
	}

	/** A write: each record it writes generates the record, its type, which a read of the type reads, and the store, which a read that doesn't name a
	 *  type reads. Under each key the feature's digest is of each write it made there, in order. A write of every record of a type ends what a read of one of them by its id states, so that read states the type. */
	wrote(write: TObservedWrite): void {
		for (const { label } of write.parts) this.#reach("generated", label);
		const parts = write.parts.filter(({ label }) => !this.#endsWithFeature(label));
		if (parts.length > 0) this.#byStart();
		for (const [at, stated] of this.#content.textsOf({ ...write, parts }, this.world.clock.now()).entries()) {
			const part = parts[at];
			if (part === undefined) continue;
			if (part.id === undefined) for (const key of [...this.writers.keys()]) if (key !== part.label && labelOf(key) === part.label) this.writers.delete(key);
			for (const key of writeKeysOf(part.label, part.id)) this.#write(key, stated);
		}
	}

	/** Adds `stated` to what the feature wrote under `key`. */
	#write(key: string, stated: string): void {
		this.#generated.add(key);
		const written = this.writers.get(key) ?? new Map<string, string>();
		this.writers.set(key, written.set(this.path, contentHash(`${written.get(this.path) ?? ""}${stated}`)));
	}

	/** A store that opened empty of the records of `labels`, as it does for each feature: this feature reads nothing that an earlier one wrote to it and leaves a later one nothing. */
	openedEmpty(labels: readonly string[]): void {
		const emptied = new Set(labels);
		for (const label of emptied) this.#emptied.add(label);
		for (const key of [...this.writers.keys()]) if (emptied.has(labelOf(key))) this.writers.delete(key);
		for (const held of [this.#used, this.#generated]) for (const key of [...held.keys()]) if (emptied.has(labelOf(key))) held.delete(key);
	}

	#outlived = false;

	/** A step of the stepper `stepperName` that the feature ran, which reads its sources, and whose effects `outlives` the feature outside
	 *  the store. */
	ran(stepperName: string, outlives: boolean): void {
		(this.#byStart() ? this.starters : this.#reached).add(stepperName);
		if (outlives) this.outlived();
	}

	/** An act outside the store that outlives the feature: the feature's own, unless a start cycle does it. */
	outlived(): void {
		if (!this.#byStart()) this.#outlived = true;
	}

	// C-DECISION: a file is read by the path a step's argument names. What a process that a step starts reads for itself isn't stated, since a browser is one, and every feature that opens a page would then
	// read each file.
	/** A use of the host's file or directory at `path` by a step of the feature. Each states a read, with which run of an earlier feature wrote the file last, and a write states which run of this one did. */
	file(use: TFileUse, path: string): void {
		const [key, ...above] = fileKeysOf(path);
		if (!this.#used.has(key)) this.#used.set(key, Object.fromEntries([...(this.writers.get(key) ?? [])].filter(([writer]) => writer !== this.path)));
		if (use === "write" && !this.#byStart()) for (const each of [key, ...above]) this.#leftBy(each);
	}

	/** States under `key` which run of the feature left what is there. */
	#leftBy(key: string): void {
		this.#generated.add(key);
		this.writers.set(key, new Map(this.writers.get(key)).set(this.path, this.#outsideContent(key)));
	}

	/** A file a page of the feature loaded, by its name, which may name the output of a browser bundle. */
	loaded(file: string): void {
		this.#loaded.add(file);
	}

	/** A page of the feature loaded what no one observed, so the feature reads every bundle output. */
	loadedUnseen(): void {
		this.#unseen = true;
	}

	/** Which run of the feature did what it left outside the store under `key`: this one, or, where the feature runs only to provide what the store lost, the one whose trace it repeats. */
	#outsideContent(key: string): string {
		const { featureCauses, featureTraces } = this.world.runtime;
		const last = featureCauses?.[this.path]?.kind === CAUSE.provides ? featureTraces?.find(({ path }) => path === this.path)?.generated[key] : undefined;
		return last ?? actualityFeatureOf(this.world.tag);
	}

	/** The trace: each source of `digest` the feature read, and its store reads and writes, with which run of it left something outside the store. The feature read each digest that names neither one of `stepperNames`, a feature's imports nor a bundle output, each that names a stepper whose steps it ran or whose start cycle acted, the imports of its own file, and each bundle output a file its pages loaded names. */
	trace(stepperNames: readonly string[], digest: Readonly<Record<string, string>>): TStoreTrace {
		const named = new Set(stepperNames);
		const own = featureImportsKey(this.path);
		const outputs = new Set([...this.#loaded].flatMap((file) => this.#served[file] ?? []));
		const reads = (key: string): boolean => {
			if (isFeatureImportsKey(key)) return key === own;
			if (isBundleOutputKey(key)) return this.#unseen || outputs.has(key);
			return !named.has(key) || this.#reached.has(key) || this.starters.has(key);
		};
		const sources = Object.fromEntries(Object.entries(digest).filter(([key]) => reads(key)));
		const used = Object.fromEntries(this.#used);
		if (this.#outlived) this.#leftBy(OUTSIDE_STORE);
		const generated = Object.fromEntries([...this.#generated].sort().map((key) => [key, this.writers.get(key)?.get(this.path) ?? ""]));
		return { sources, used, generated, types: { used: [...this.#types.used].sort(), generated: [...this.#types.generated].sort() } };
	}
}
