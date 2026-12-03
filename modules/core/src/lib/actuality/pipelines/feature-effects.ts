/**
 * The trace of the feature in flight (L5, W3C PROV): what its steps read of the store, `prov:used`, and what they wrote,
 * `prov:generated`. The feature's store reports each read and write here. A type that records the actuality itself, such as a step's
 * own record, is left out, since every feature writes it and a feature reads its own alone. A trace is recorded where each stepper the
 * feature ran declares that its effects stay in the store; any other trace states its reads as unrecorded, so a plan reruns the
 * feature whenever anything listed before it ran, which fails closed.
 */
import { curieOf } from "../../records/domains/unit.js";
import { getPersistedDomains } from "../../domains/domains.js";
import type { TWorld } from "../domains/world.js";
import { STORE_WIDE, type TFeatureEffects, type TStoreTrace } from "../domains/feature-trace.js";

export class FeatureEffects implements TFeatureEffects {
	readonly #used = new Map<string, string>();
	readonly #generated = new Set<string>();
	readonly #ran = new Set<string>();
	readonly #instrumentation: ReadonlySet<string>;

	constructor(world: TWorld) {
		this.#instrumentation = new Set(getPersistedDomains(world.domains).flatMap(({ topology }) => (topology.instrumentation === true ? [topology.persistedAs] : [])));
	}

	/** A read of `key`, which a trace states once, with the fingerprint of its first read: a feature that reads a key again after it
	 *  wrote it reads its own write. */
	read(key: string, fingerprint: string): void {
		if (this.#instrumentation.has(key.split(":")[0] ?? key)) return;
		if (!this.#used.has(key)) this.#used.set(key, fingerprint);
	}

	/** A write of a record, or of each record of a type: it generates the record, its type, which a read of the type reads, and the
	 *  store, which a read that doesn't name a type reads. */
	wrote(label: string, id: string | undefined): void {
		if (this.#instrumentation.has(label)) return;
		if (id !== undefined) this.#generated.add(curieOf({ label, id }));
		this.#generated.add(label);
		this.#generated.add(STORE_WIDE);
	}

	/** A step of the stepper `stepperName` that the feature ran. */
	ran(stepperName: string): void {
		this.#ran.add(stepperName);
	}

	/** The trace, recorded where each stepper the feature ran declares, by `staysInStore`, that its effects stay in the store. */
	trace(staysInStore: (stepperName: string) => boolean): TStoreTrace {
		return { used: Object.fromEntries(this.#used), generated: [...this.#generated].sort(), recorded: [...this.#ran].every(staysInStore) };
	}
}
