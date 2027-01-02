/**
 * What the page loads, as each load starts and ends: the calls of actuality's steps that its conduit makes, and the parts of its code that a view waits for. A view that waits states its
 * own loads and what they waited for (`<shu-waiting>`), so a wait names what it waits for. A call is a view's where it carries the signal of the view's read, and the signal holds
 * the view's loads, which go with it.
 */
import type { ICell } from "@haibun/core/lib/machines/cell.js";
import { DELEGATIONS_READ_METHOD } from "@haibun/core/lib/domains/authority-types.js";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { STATUS } from "@haibun/core/lib/domains/protocol.js";
import { LOAD_SAID, STAGE_STATUS, type TStage } from "../domains/stage.js";
import type { TClock, TConduit } from "../ports.js";

/** A load the page made: its stage, when it started and when it ended, on the page's clock. */
type TPageLoad = Omit<TStage, "lasted"> & { readonly at: number; readonly ended?: number };

/** The loads that the page makes once and every later call waits for, each with its words and the loads it waits for: a call is signed with the delegations the page holds, and is built from the
 *  declaration of its step. */
const AWAITED_BY_ALL: ReadonlyMap<string, Pick<TStage, "after" | "said">> = new Map([
	[DELEGATIONS_READ_METHOD, { said: LOAD_SAID.permissions, after: [] }],
	[SHOW_STEP_DEFINITIONS_METHOD, { said: LOAD_SAID.steps, after: [DELEGATIONS_READ_METHOD] }],
]);

export class PageLoads {
	/** The latest of each load that every later call waits for. */
	readonly #awaited = new Map<string, TPageLoad>();
	readonly #ofSignal = new WeakMap<AbortSignal, TPageLoad[]>();
	readonly #typesOf = new WeakMap<AbortSignal, readonly string[]>();

	constructor(
		private readonly clock: () => TClock,
		/** How many times a load started or ended, which a wait follows. */
		readonly changed: ICell<number>,
	) {}

	/** Returns what `load` returns, and states it as the load `what`, made for the reason `why`, while it is under way and as it ends: a call of a step, or a part of the page's code. */
	async noted<T>({ what, why, params }: Pick<TStage, "what" | "why" | "params">, signal: AbortSignal | undefined, load: () => Promise<T>): Promise<T> {
		const held = this.#heldFor(what, signal);
		const started: TPageLoad = { what, why, params, after: [], ...AWAITED_BY_ALL.get(what), status: STATUS.running, at: this.clock().elapsed() };
		const place = held.push(started) - 1;
		const states = (load: TPageLoad): void => {
			held[place] = load;
			if (AWAITED_BY_ALL.has(what)) this.#awaited.set(what, load);
			this.changed.set(this.changed.get() + 1);
		};
		const ends = (status: TPageLoad["status"]): void => states({ ...started, status, ended: this.clock().elapsed() });
		states(started);
		try {
			const loaded = await load();
			ends(STATUS.completed);
			return loaded;
		} catch (err) {
			ends(STATUS.failed);
			throw err;
		}
	}

	/** Returns the loads that every call waits for, in turn, from the first that the page made: one that follows it and hasn't started waits. */
	needed(): readonly TStage[] {
		const all = [...AWAITED_BY_ALL];
		const first = all.findIndex(([what]) => this.#awaited.has(what));
		if (first === -1) return [];
		return all.slice(first).map(([what, stated]) => {
			const load = this.#awaited.get(what);
			return load === undefined ? { what, ...stated, status: STAGE_STATUS.pending } : this.#stageOf(load);
		});
	}

	/** Returns the loads of the read that `signal` stops, in the order they started. */
	of(signal: AbortSignal): readonly TStage[] {
		return (this.#ofSignal.get(signal) ?? []).map((load) => this.#stageOf(load));
	}

	/** States that the read that `signal` stops reads records of `types`, where its calls don't name them. */
	reads(signal: AbortSignal, types: Iterable<string>): void {
		this.#typesOf.set(signal, [...types]);
	}

	/** Returns the types that the read `signal` stops states it reads. */
	typesOf(signal: AbortSignal): readonly string[] {
		return this.#typesOf.get(signal) ?? [];
	}

	#stageOf({ at, ended, ...stage }: TPageLoad): TStage {
		return { ...stage, lasted: (ended ?? this.clock().elapsed()) - at };
	}

	/** The list that holds the load `what`: its view's, or one of its own, where every call waits for it or it states no view. */
	#heldFor(what: string, signal: AbortSignal | undefined): TPageLoad[] {
		if (signal === undefined || AWAITED_BY_ALL.has(what)) return [];
		const held = this.#ofSignal.get(signal) ?? [];
		this.#ofSignal.set(signal, held);
		return held;
	}
}

/** Returns `conduit`, which states each call it makes as a load of `loads`. */
export const notingLoads = (conduit: TConduit, loads: PageLoads): TConduit => ({
	follow: (link, why, schema, signal) => loads.noted({ what: link.method, why, params: link.params }, signal, () => conduit.follow(link, why, schema, signal)),
	followStream: (link, onChunk, opts) => loads.noted({ what: link.method, why: opts.why, params: link.params }, opts.signal, () => conduit.followStream(link, onChunk, opts)),
	group: (why, fn) => conduit.group(why, (g) => fn(notingLoads(g, loads))),
	sign: (link) => conduit.sign(link),
});
