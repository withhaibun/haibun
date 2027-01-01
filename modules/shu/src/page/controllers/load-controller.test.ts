// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { refusalOf } from "../derivations/refusal.js";
import { newPage, movedPageClock, type TManualClock, arriveAt } from "../../test/setup.js";
import { LoadController } from "./load-controller.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { PAGE_AGAIN, READ_AGAIN_DO, readAgain, readAgainOf, type TPageRefusal } from "../domains/refusal.js";
import { appAccessLevel, selectAccessLevel } from "./view-query-controller.js";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import type { TCallOutcome } from "../pipelines/call-step.js";
import { routeCell } from "./route-controller.js";

let time: TManualClock;
beforeEach(() => {
	newPage();
	time = movedPageClock();
	arriveAt("");
});

/** A view that holds its controllers, as a Lit element does, and connects and disconnects them. */
const aHost = () => {
	const controllers: ReactiveController[] = [];
	const requestUpdate = vi.fn();
	const host: ReactiveControllerHost = {
		addController: (controller) => void controllers.push(controller),
		removeController: () => undefined,
		requestUpdate,
		updateComplete: Promise.resolve(true),
	};
	return { host, requestUpdate, connect: () => controllers.forEach((c) => c.hostConnected?.()), disconnect: () => controllers.forEach((c) => c.hostDisconnected?.()) };
};

/** A read that waits until the test ends it, and keeps the signal each run passed it. */
const heldReads = () => {
	const signals: AbortSignal[] = [];
	const ends: ((outcome: TCallOutcome<string>) => void)[] = [];
	const read = (signal: AbortSignal) => {
		signals.push(signal);
		return new Promise<TCallOutcome<string>>((resolve) => ends.push(resolve));
	};
	return { signals, ends, read };
};

/** Presses the read-again control of `refusal`, as its reader does. */
const performRemedy = (refusal: TPageRefusal | undefined): void => {
	const remedy = refusal?.remedy;
	if (remedy?.do !== READ_AGAIN_DO) throw new Error(`the refusal offers ${JSON.stringify(remedy)}, which isn't a read again`);
	readAgainOf(remedy)?.();
};

describe("a view's read (item C12)", () => {
	it("stops the read under way as its view leaves the page, and reads again as the view returns", async () => {
		const { host, connect, disconnect } = aHost();
		const { signals, ends, read } = heldReads();
		const load = new LoadController(host, read);
		const first = load.run();
		disconnect();
		expect(signals[0]?.aborted).toBe(true);
		ends[0]?.({ ok: true, value: "what the view no longer shows" });
		await first;
		expect(load.running, "a stopped read doesn't complete the view's read").toBe(true);
		connect();
		expect(signals).toHaveLength(2);
		ends[1]?.({ ok: true, value: "read again" });
		await vi.waitFor(() => expect(load.page).toBe("read again"));
	});

	it("stops a read that a later run replaces, and completes with the later read", async () => {
		const { host } = aHost();
		const { signals, ends, read } = heldReads();
		const load = new LoadController(host, read);
		const replaced = load.run();
		const later = load.run();
		expect(signals[0]?.aborted).toBe(true);
		ends[1]?.({ ok: true, value: "the later read" });
		ends[0]?.({ ok: true, value: "the replaced read" });
		await Promise.all([replaced, later]);
		expect(load.page).toBe("the later read");
	});

	it("settles on the read under way rather than a second, reads again after a failure, and throws the refusal of one that fails", async () => {
		const { host } = aHost();
		const { signals, ends, read } = heldReads();
		const load = new LoadController(host, read);
		const first = load.settled();
		const second = load.settled();
		expect(signals, "one read for both").toHaveLength(1);
		const refusal = { error: "the site refused", remedy: { do: "sign-in", at: "https://example.org/sign-in" } } as const;
		ends[0]?.({ ok: false, refusal });
		await expect(first).rejects.toMatchObject({ refusal });
		expect(refusalOf(await second.catch((err: unknown) => err)), "with its remedy, which the view that awaits it draws").toEqual(refusal);
		const again = load.settled();
		expect(signals, "a failed read is read again").toHaveLength(2);
		ends[1]?.({ ok: true, value: "read" });
		expect(await again).toBe("read");
	});

	it("reads again where a reader presses the remedy of a read that failed", async () => {
		const { host } = aHost();
		const { signals, ends, read } = heldReads();
		const load = new LoadController(host, read);
		const first = load.run();
		const remedy = readAgain({ method: stepMethodName("GraphSourceStepper", "graphQuery"), params: {} });
		ends[0]?.({ ok: false, refusal: { error: "the site didn't respond", remedy } });
		await first;
		readAgainOf(remedy)?.();
		expect(signals).toHaveLength(2);
		ends[1]?.({ ok: true, value: "what the read again returned" });
		expect(await load.settled()).toBe("what the read again returned");
	});

	it("returns the refusal of a refresh that fails, and keeps what it completed with", async () => {
		const { host } = aHost();
		const { ends, read } = heldReads();
		const load = new LoadController(host, read);
		load.hold("held");
		const refreshed = load.refresh();
		ends[0]?.({ ok: false, refusal: { error: "the site refused", remedy: PAGE_AGAIN } });
		expect(await refreshed).toMatchObject({ error: "the site refused" });
		expect(load.page).toBe("held");
	});

	it("keeps a refusal shown while a change reads again, until that read ends with a refusal of its own or with what it read", async () => {
		const { ends, read } = heldReads();
		const load = new LoadController(aHost().host, read);
		const shown = () => load.render({ pending: () => "pending", running: () => "running", completed: (page) => page, failed: ({ error }) => error });
		const first = load.run();
		ends[0]?.({ ok: false, refusal: { error: "the tasks form a cycle", remedy: PAGE_AGAIN } });
		await first;
		load.reread();
		await time.turn();
		expect(shown(), "while the second read is under way").toBe("the tasks form a cycle");
		ends[1]?.({ ok: false, refusal: { error: "two other tasks form a cycle", remedy: PAGE_AGAIN } });
		await vi.waitFor(() => expect(shown()).toBe("two other tasks form a cycle"));
		load.reread();
		await time.turn();
		ends[2]?.({ ok: true, value: "the tasks in order" });
		await vi.waitFor(() => expect(shown()).toBe("the tasks in order"));
	});

	it("states the refusal of a later read beside what an earlier read completed with, until a read completes", async () => {
		const { ends, read } = heldReads();
		const { host, requestUpdate } = aHost();
		const load = new LoadController(host, read);
		load.hold("held");
		requestUpdate.mockClear();
		load.reread();
		await time.turn();
		ends[0]?.({ ok: false, refusal: { error: "the site refused", remedy: PAGE_AGAIN } });
		await vi.waitFor(() => expect(load.missed).toMatchObject({ error: "the site refused" }));
		expect(load.page).toBe("held");
		expect(requestUpdate, "the view draws again, so its reader is told").toHaveBeenCalled();
		load.reread();
		await time.turn();
		expect(load.missed, "while the next read is under way").toMatchObject({ error: "the site refused" });
		ends[1]?.({ ok: true, value: "read again" });
		await vi.waitFor(() => expect(load.page).toBe("read again"));
		expect(load.missed).toBeUndefined();
	});

	it("reads a change in its turn, and a change during that read once the read ends, without stopping it, however many changes it notes", async () => {
		const { signals, ends, read } = heldReads();
		const load = new LoadController(aHost().host, read);
		load.hold("held");
		load.reread();
		load.reread();
		expect(signals, "a change waits for its turn among the page's live reads").toHaveLength(0);
		await time.turn();
		expect(signals, "and the changes of one burst are one read").toHaveLength(1);
		load.reread();
		load.reread();
		await time.turn();
		expect(signals, "the changes during the read don't start a read beside it").toHaveLength(1);
		expect(signals[0]?.aborted, "nor stop it").toBe(false);
		ends[0]?.({ ok: true, value: "first" });
		await vi.waitFor(() => expect(load.page).toBe("first"));
		await time.turn();
		expect(signals, "one read follows for the changes").toHaveLength(2);
		ends[1]?.({ ok: true, value: "second" });
		await vi.waitFor(() => expect(load.page).toBe("second"));
		await time.turn();
		expect(signals, "and no read after it without a change").toHaveLength(2);
	});

	it.each(["run", "refresh"] as const)("reads a change during a %s in its turn once that read ends", async (started) => {
		const { signals, ends, read } = heldReads();
		const load = new LoadController(aHost().host, read);
		if (started === "refresh") load.hold("held");
		const first = load[started]();
		load.reread();
		await time.turn();
		expect(signals, "the read under way isn't stopped").toHaveLength(1);
		ends[0]?.({ ok: true, value: "before the change" });
		await first;
		await time.turn();
		expect(signals).toHaveLength(2);
		expect(load.page, "what the first read returned shows until the second ends").toBe("before the change");
		ends[1]?.({ ok: true, value: "after the change" });
		await vi.waitFor(() => expect(load.page).toBe("after the change"));
	});

	it.each(["run", "refresh"] as const)("reads a change that waits for its turn through a %s, which starts at once", async (started) => {
		const { signals, read } = heldReads();
		const load = new LoadController(aHost().host, read);
		load.hold("held");
		load.reread();
		void load[started]();
		expect(signals).toHaveLength(1);
		await time.turn();
		expect(signals, "the change isn't read a second time").toHaveLength(1);
	});

	it("reads no change that waits for its turn once the view stops the read, and reads it as the view returns to the page", async () => {
		const { host, connect, disconnect } = aHost();
		const { signals, read } = heldReads();
		const load = new LoadController(host, read);
		load.hold("held");
		load.reread();
		load.stop();
		await time.turn();
		expect(signals, "a view that no longer shows the read").toHaveLength(0);
		load.reread();
		disconnect();
		await time.turn();
		expect(signals, "a view that left the page").toHaveLength(0);
		connect();
		expect(signals, "and returned to it").toHaveLength(1);
	});

	it("reads again as the view returns where a refresh was under way as it left, and keeps what it shows", async () => {
		const { host, connect, disconnect } = aHost();
		const { signals, ends, read } = heldReads();
		const load = new LoadController(host, read);
		load.hold("held");
		const left = load.refresh();
		disconnect();
		connect();
		expect(signals).toHaveLength(2);
		expect(load.page).toBe("held");
		ends[0]?.({ ok: true, value: "what the view no longer waits for" });
		await left;
		expect(load.page).toBe("held");
		ends[1]?.({ ok: true, value: "read again" });
		await vi.waitFor(() => expect(load.page).toBe("read again"));
	});

	it("gives the view each read that ends as the current one, the read again as it returns among them, and never a replaced one", async () => {
		const { host, connect, disconnect } = aHost();
		const { ends, read } = heldReads();
		const ended: unknown[] = [];
		const load = new LoadController(host, read, (outcome) => ended.push(outcome.ok ? outcome.value : outcome.refusal.error));
		const replaced = load.run();
		const current = load.run();
		ends[0]?.({ ok: true, value: "replaced" });
		ends[1]?.({ ok: true, value: "current" });
		await Promise.all([replaced, current]);
		const interrupted = load.run();
		disconnect();
		ends[2]?.({ ok: true, value: "stopped" });
		await interrupted;
		connect();
		ends[3]?.({ ok: false, refusal: { error: "refused again", remedy: PAGE_AGAIN } });
		await load.settled().catch(() => undefined);
		expect(ended).toEqual(["current", "refused again"]);
	});

	it("completes a read that ends without a request before its view next draws, so the view doesn't show it as under way", async () => {
		const load = new LoadController(aHost().host, () => Promise.resolve({ ok: true, value: null }));
		void load.run();
		await Promise.resolve();
		expect(load.running).toBe(false);
	});

	it("fails a read that throws with the cause it threw and a remedy that makes the read again, so no view waits for a read that ended", async () => {
		const { host } = aHost();
		let thrown: Error | undefined = new Error("the page holds no declaration of Memo");
		const ended: boolean[] = [];
		const read = (): Promise<TCallOutcome<string>> => {
			if (thrown !== undefined) throw thrown;
			return Promise.resolve({ ok: true, value: "read" });
		};
		const load = new LoadController(host, read, ({ ok }) => ended.push(ok));
		await load.run();
		const refusal = load.render({ pending: () => undefined, running: () => undefined, completed: () => undefined, failed: (refused) => refused });
		expect(refusal?.error).toBe("the page holds no declaration of Memo");
		await expect(load.settled(), "a view that awaits the read").rejects.toThrow("the page holds no declaration of Memo");
		thrown = undefined;
		performRemedy(refusal);
		await vi.waitFor(() => expect(load.page).toBe("read"));
		thrown = new Error("the held copy was deleted");
		expect((await load.refresh())?.error).toBe("the held copy was deleted");
		expect(load.page, "a refresh that throws keeps what was read").toBe("read");
		thrown = undefined;
		performRemedy(load.missed);
		await vi.waitFor(() => expect(load.missed).toBeUndefined());
		expect(ended).toEqual([false, false, true, false, true]);
	});
});

describe("a view's read and the page's access level", () => {
	/** A view of one read that ends at once with the level it was read at, on the page. */
	const levelsRead = () => {
		const view = aHost();
		const levels: string[] = [];
		const load = new LoadController<string>(view.host, () => {
			levels.push(appAccessLevel());
			return Promise.resolve({ ok: true, value: appAccessLevel() });
		});
		view.connect();
		return { ...view, levels, load };
	};

	it("reads again once a reader chooses another level, and shows what it read at the earlier level until then", async () => {
		const { levels, load } = levelsRead();
		selectAccessLevel(Access.confidential);
		await time.idle();
		expect(levels, "a read that hasn't started isn't made for a change of the level").toEqual([]);
		await load.run();
		selectAccessLevel(Access.unrestricted);
		expect(load.page).toBe(Access.confidential);
		await time.idle();
		expect([levels, load.page]).toEqual([[Access.confidential, Access.unrestricted], Access.unrestricted]);
		arriveAt("#?access=unrestricted&col=shu-monitor-column");
		await time.idle();
		expect(levels, "a change of the panes doesn't read").toHaveLength(2);
	});

	it("doesn't read twice where the view starts its own read as the level changes", async () => {
		const { levels, load } = levelsRead();
		await load.run();
		const stop = routeCell().subscribe(() => void load.run());
		selectAccessLevel(Access.confidential);
		await time.idle();
		stop();
		expect(levels).toEqual([AccessQuery.all, Access.confidential]);
	});

	it("reads at the level chosen while its view was off the page, as the view returns", async () => {
		const { levels, load, connect, disconnect } = levelsRead();
		await load.run();
		disconnect();
		selectAccessLevel(Access.confidential);
		await time.idle();
		expect(levels).toHaveLength(1);
		connect();
		await time.idle();
		expect(levels).toEqual([AccessQuery.all, Access.confidential]);
	});

	it("leaves what the view was given, and what a view stopped or ended, as it is", async () => {
		const [given, stopped, ended] = [levelsRead(), levelsRead(), levelsRead()];
		for (const { load } of [given, stopped, ended]) await load.run();
		given.load.hold("what a pane was opened with");
		stopped.load.stop();
		ended.load.end();
		selectAccessLevel(Access.confidential);
		await time.idle();
		expect([given.levels, stopped.levels, ended.levels].map(({ length }) => length)).toEqual([1, 1, 1]);
	});
});
