/**
 * A read a view shows, held in the load machine (`page/machines/load.ts`): a run starts the read, and its outcome completes
 * the machine with what it read, or fails it with the refusal. The view draws again at each move, and renders each status
 * through `render`. The controller is the view's: a view that leaves the page stops the read under way, and a view that returns
 * to it reads again where that read hadn't ended. What the stream reports as changed is read again in the page's live turns
 * (`page/adapters/live-reads.ts`), and what was read at one access level, or in one window of time, is read again at once where a reader chooses another.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { machine, type Machine } from "@haibun/core/lib/machines/machine.js";
import { INITIAL_LOAD, LOAD_EVENT, LOAD_STATUS, type TLoadEvent, type TLoadState } from "../domains/load.js";
import { loadTransition } from "../machines/load.js";
import { PageRefused, refusedRead, type TPageRefusal } from "../domains/refusal.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { refusalOf } from "../derivations/refusal.js";
import type { TLiveRead } from "../ports.js";
import { pageLiveReads } from "../root.js";
import { LEVEL_ALONE, SelectionController, type TTakesWindow } from "./selection-controller.js";

/** What a view renders for each status of a read. */
type TLoadRenders<T, R> = { pending: () => R; running: () => R; completed: (page: T) => R; failed: (refusal: TPageRefusal) => R };

/** A read of what a view shows. `signal` stops it once the view no longer shows what it reads. */
export type TLoadRead<T> = (signal: AbortSignal) => Promise<TCallOutcome<T>>;

export class LoadController<T> implements ReactiveController {
	readonly #host: ReactiveControllerHost;
	readonly #read: TLoadRead<T>;
	/** What the view does with each read that ends as the current read, where it acts on a read's outcome beyond rendering it. */
	readonly #ended: ((outcome: TCallOutcome<T>) => void) | undefined;
	readonly #machine: Machine<TLoadState<T>, TLoadEvent<T>> = machine<TLoadState<T>, TLoadEvent<T>>(INITIAL_LOAD, loadTransition);
	/** The count of reads started, so a read that a later read replaced doesn't end the later read. */
	#started = 0;
	/** What stops the read under way, undefined between reads. */
	#reading: AbortController | undefined;
	/** Whether the view left the page while a read was under way or waited for its turn, so the read starts again as the view returns. */
	#interrupted = false;
	/** The read under way or last started, which `settled` awaits. */
	#underWay: Promise<void> | undefined;
	/** Whether what the read reads changed while a read was under way, so a live read follows that read. */
	#changed = false;
	/** The refusal of the last read that ended, where it failed. */
	#refused: TPageRefusal | undefined;
	/** The read again that waits for its turn among the page's live reads once what the read reads changed. */
	readonly #live: TLiveRead = () => this.refresh();
	/** The read again where a reader chooses another access level, or another window for a read that takes one. */
	readonly #selection: SelectionController;

	/** `ended`, where the view states it, receives the outcome of each read that ends as the current read: a run, a refresh, and the
	 *  read again as the view returns to the page, so a view applies a read in one place whichever started it.
	 *  `takesWindow` returns whether the read selects its records by the page's window of time (`pageSelection`). */
	constructor(host: ReactiveControllerHost, read: TLoadRead<T>, ended?: (outcome: TCallOutcome<T>) => void, takesWindow: TTakesWindow = LEVEL_ALONE) {
		this.#host = host;
		this.#read = read;
		this.#ended = ended;
		this.#selection = new SelectionController(() => void this.refresh(), takesWindow);
		this.#machine.follow(() => host.requestUpdate());
		host.addController(this);
	}

	hostConnected(): void {
		if (this.#interrupted) {
			this.#interrupted = false;
			void this.refresh();
		}
		this.#selection.connect();
	}

	/** Stops the read under way, whose outcome the view no longer shows, and withdraws the one that waits for its turn. */
	hostDisconnected(): void {
		this.#selection.disconnect();
		const waited = pageLiveReads().withdraw(this.#live);
		if (this.#reading === undefined && !waited) return;
		this.#interrupted = true;
		this.#stop();
	}

	/** Stops the read under way, and returns the count and the signal of a read that replaces it, which reads every change noted before it. */
	#begin(): { started: number; signal: AbortSignal } {
		this.stop();
		this.#selection.began();
		this.#reading = new AbortController();
		return { started: this.#started, signal: this.#reading.signal };
	}

	/** Stops the read under way, so its outcome doesn't move the machine. */
	#stop(): void {
		this.#started++;
		this.#reading?.abort();
		this.#reading = undefined;
	}

	/** Ends the read `started` counts where it is still the current read, and returns whether it is: a later read replaces it. */
	#endedRead(started: number): boolean {
		if (started !== this.#started) return false;
		this.#reading = undefined;
		return true;
	}

	/** The read's state. */
	get state(): TLoadState<T> {
		return this.#machine.state.get();
	}

	/** Makes the read, and returns what `ended` returns of its outcome. A read that throws fails with the refusal its error states, so a view
	 *  doesn't wait for a read that ended. `ended` runs as the read resolves, so a view doesn't draw a read that ends without a request as under way. */
	#made<R>(signal: AbortSignal, ended: (outcome: TCallOutcome<T>) => R): Promise<R> {
		const failed = (err: unknown): R => ended({ ok: false, refusal: refusalOf(err) });
		try {
			return this.#read(signal).then(ended, failed);
		} catch (err) {
			return Promise.resolve(failed(err));
		}
	}

	// U-DECISION: a refusal of a read names the read its remedy re-calls, and this load makes that read, so a failed read notes its
	// refusal with the read that starts it over, rather than each view wiring its control to a read of its own.
	/** Starts the read, and resolves once it ends. A read that a later run replaced doesn't move the machine. */
	run(): Promise<void> {
		const { started, signal } = this.#begin();
		this.#machine.dispatch({ type: LOAD_EVENT.START });
		this.#underWay = this.#made(signal, (outcome) => {
			if (this.#endedRead(started)) this.#end(outcome);
		});
		return this.#underWay;
	}

	/** Reads again and keeps what the view shows, what the read completed with or its refusal, until the new read ends. A read that
	 *  hasn't ended runs as `run` runs it. Returns the refusal of a read that failed, for a view that
	 *  reports it, and undefined otherwise. */
	async refresh(): Promise<TPageRefusal | undefined> {
		if (this.pending || this.running) {
			await this.run();
			const state = this.state;
			return state.status === LOAD_STATUS.FAILED ? state.refusal : undefined;
		}
		const { started, signal } = this.#begin();
		return await this.#made(signal, (outcome) => (this.#endedRead(started) ? this.#end(outcome) : undefined));
	}

	/** Shows what the read that ended completed with, or its refusal, except that a refresh that fails keeps what an earlier read completed
	 *  with. A live read follows it where a change was noted during it (`reread`). Returns the refusal of the read where it failed. */
	#end(outcome: TCallOutcome<T>): TPageRefusal | undefined {
		const refusal = outcome.ok ? undefined : refusedRead(outcome.refusal, () => void (this.completed ? this.refresh() : this.run()));
		if (outcome.ok) this.#complete(outcome.value);
		this.#refused = refusal;
		if (refusal !== undefined) {
			if (this.completed) this.#host.requestUpdate();
			else this.#move({ type: LOAD_EVENT.FAIL, refusal });
		}
		this.#ended?.(refusal === undefined ? outcome : { ok: false, refusal });
		if (this.#changed) this.reread();
		return refusal;
	}

	/** Ends the machine's read by `event`, starting it where the view shows an earlier read's end. */
	#move(event: TLoadEvent<T>): void {
		this.#machine.dispatch({ type: LOAD_EVENT.START });
		this.#machine.dispatch(event);
	}

	/** Reads again in its turn among the page's live reads, because what the read reads changed, as the stream reports it, with the read's question
	 *  unchanged. A change during a read under way is noted, and its live read follows that read, so a stream of changes doesn't stop each
	 *  read before it ends. `run` and `refresh` start a read of another question, stop the read under way, and read every change before them. */
	reread(): void {
		if (this.#reading === undefined) pageLiveReads().again(this.#live);
		else this.#changed = true;
	}

	/** Returns what the read completed with, for a view that acts on it: it reads where the read hasn't started or failed, and
	 *  waits on a read under way, the latest where a later run replaced it. Throws the refusal of a read that fails, and where
	 *  the view left the page before the read ended. */
	async settled(): Promise<T> {
		if (this.pending || this.state.status === LOAD_STATUS.FAILED) await this.run();
		for (let awaited: Promise<void> | undefined; this.running && this.#underWay !== awaited; ) {
			awaited = this.#underWay;
			await awaited;
		}
		const state = this.state;
		if (state.status === LOAD_STATUS.COMPLETED) return state.page;
		if (state.status === LOAD_STATUS.FAILED) throw new PageRefused(state.refusal);
		throw new Error("the read stopped, since its view left the page before it ended");
	}

	/** Stops the read under way, whose outcome doesn't reach the view, and withdraws the read of each change noted, for a view that no longer
	 *  shows what it reads, or that reads it anew. */
	stop(): void {
		this.#stop();
		this.#selection.forget();
		this.#changed = false;
		pageLiveReads().withdraw(this.#live);
	}

	/** Ends the read as it leaves the view that made it, for a view whose reads change with what it shows. */
	end(): void {
		this.stop();
		this.#selection.disconnect();
		this.#host.removeController(this);
	}

	/** Holds `page` as a completed read's, for a view given what it shows without a read. It stops a read under way. */
	hold(page: T): void {
		this.#stop();
		this.#selection.forget();
		this.#complete(page);
	}

	#complete(page: T): void {
		this.#refused = undefined;
		this.#move({ type: LOAD_EVENT.COMPLETE, page });
	}

	/** What stops the read under way, by which the page knows the loads of it (`PageLoads.of`), undefined between reads. */
	get signal(): AbortSignal | undefined {
		return this.#reading?.signal;
	}

	/** Whether the read hasn't started. */
	get pending(): boolean {
		return this.state.status === LOAD_STATUS.PENDING;
	}

	/** Whether the read is under way. */
	get running(): boolean {
		return this.state.status === LOAD_STATUS.RUNNING;
	}

	/** Whether the read completed. */
	get completed(): boolean {
		return this.state.status === LOAD_STATUS.COMPLETED;
	}

	/** Returns what the read completed with, or undefined before it completes and after it fails. */
	get page(): T | undefined {
		const state = this.state;
		return state.status === LOAD_STATUS.COMPLETED ? state.page : undefined;
	}

	/** Returns the refusal of the last read, where it failed and the view keeps what an earlier read completed with, which is then older than
	 *  what the site holds. */
	get missed(): TPageRefusal | undefined {
		return this.completed ? this.#refused : undefined;
	}

	/** Renders the read's status. */
	render<R>(renders: TLoadRenders<T, R>): R {
		const state = this.state;
		if (state.status === LOAD_STATUS.PENDING) return renders.pending();
		if (state.status === LOAD_STATUS.RUNNING) return renders.running();
		return state.status === LOAD_STATUS.COMPLETED ? renders.completed(state.page) : renders.failed(state.refusal);
	}
}
