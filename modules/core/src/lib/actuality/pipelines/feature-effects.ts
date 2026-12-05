/**
 * The trace of the feature in flight (L5, W3C PROV): what it read of the sources and the store, `prov:used`, and what it wrote,
 * `prov:generated`. The feature's store reports each read and write here, and its steps' dispatch each stepper whose steps ran. A type
 * that records the actuality itself, such as a step's own record, is left out, since every feature writes it and a feature reads its own
 * alone. A store read states the feature of the actuality that wrote what it read, which the actuality's writers hold, so a later
 * actuality reads it as that feature's output. A trace is recorded where each stepper whose steps acted declares that its effects stay in
 * the store; any other trace states its store reads as unrecorded, so a plan reruns the feature whenever anything listed before it ran,
 * which fails closed.
 */
import { curieOf } from "../../records/domains/unit.js";
import { getPersistedDomains } from "../../domains/domains.js";
import type { TWorld } from "../domains/world.js";
import { READ_AS_STARTED, STORE_WIDE, type TFeatureEffects, type TStoreTrace, type TTracedStepper } from "../domains/feature-trace.js";

/** The label of a store key: its text before the first ":", or the whole key where it holds none. */
const labelOf = (key: string): string => (key.includes(":") ? key.slice(0, key.indexOf(":")) : key);

export class FeatureEffects implements TFeatureEffects {
	readonly #used = new Map<string, string>();
	readonly #generated = new Set<string>();
	readonly #reached = new Set<string>();
	readonly #acted = new Set<string>();
	readonly #instrumentation: ReadonlySet<string>;

	/** The trace of the feature at `path` in `world`, whose actuality's `writers` hold the feature that last wrote each key. */
	constructor(
		world: TWorld,
		private readonly path: string,
		private readonly writers: Map<string, string>,
	) {
		this.#instrumentation = new Set(getPersistedDomains(world.domains).flatMap(({ topology }) => (topology.instrumentation === true ? [topology.persistedAs] : [])));
	}

	/** A read of `key`, which a trace states once, with the feature that wrote what its first read read. A feature that reads a key after it
	 *  wrote it reads its own write, which its trace leaves out. */
	read(key: string): void {
		if (this.#instrumentation.has(labelOf(key)) || this.#used.has(key) || this.#generated.has(key)) return;
		const writer = this.writers.get(key);
		// U-DECISION: a key that no feature of this actuality wrote holds what the store held as the actuality started.
		this.#used.set(key, writer === undefined ? READ_AS_STARTED : writer);
	}

	/** A write of a record, or of each record of a type: it generates the record, its type, which a read of the type reads, and the
	 *  store, which a read that doesn't name a type reads. */
	wrote(label: string, id: string | undefined): void {
		if (this.#instrumentation.has(label)) return;
		for (const key of [...(id === undefined ? [] : [curieOf({ label, id })]), label, STORE_WIDE]) {
			this.#generated.add(key);
			this.writers.set(key, this.path);
		}
	}

	/** A store that opened empty of the records of `labels`: no feature of the actuality wrote what it holds of them, so a later read of
	 *  one of their keys reads as actuality started. The store-wide key keeps its writer, since other stores hold records too. */
	// U-DECISION: a store whose records don't outlive a feature, such as a graph in memory that each feature opens from its image, states
	// that it opened empty, so a feature isn't read as informed by what an earlier feature wrote to a store that no longer holds it.
	openedEmpty(labels: readonly string[]): void {
		const emptied = new Set(labels);
		for (const key of [...this.writers.keys()]) if (emptied.has(labelOf(key))) this.writers.delete(key);
	}

	/** A step of the stepper `stepperName` that the feature ran, which reads its sources, and which `acted` where it isn't a read. */
	ran(stepperName: string, acted: boolean): void {
		this.#reached.add(stepperName);
		if (acted) this.#acted.add(stepperName);
	}

	/** The trace: each source of `digest` the feature read, which is each digest that doesn't name one of `steppers` and each that names a
	 *  stepper whose steps it ran, and its store reads and writes, recorded where each stepper whose steps acted declares that its effects
	 *  stay in the store. */
	trace(steppers: readonly TTracedStepper[], digest: Readonly<Record<string, string>>): TStoreTrace {
		const named = new Set(steppers.map(({ name }) => name));
		const sources = Object.entries(digest).filter(([key]) => !named.has(key) || this.#reached.has(key));
		const recorded = [...this.#acted].every((name) => steppers.some((stepper) => stepper.name === name && stepper.effectsStayInStore));
		return { sources: Object.fromEntries(sources), used: Object.fromEntries(this.#used), generated: [...this.#generated].sort(), recorded };
	}
}
