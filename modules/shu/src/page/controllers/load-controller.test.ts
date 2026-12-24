import { describe, expect, it, vi } from "vitest";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { LoadController } from "./load-controller.js";
import type { TCallOutcome } from "../pipelines/call-step.js";

/** A view that holds its controllers, as a Lit element does, and connects and disconnects them. */
const aHost = () => {
	const controllers: ReactiveController[] = [];
	const host: ReactiveControllerHost = {
		addController: (controller) => void controllers.push(controller),
		removeController: () => undefined,
		requestUpdate: () => undefined,
		updateComplete: Promise.resolve(true),
	};
	return { host, connect: () => controllers.forEach((c) => c.hostConnected?.()), disconnect: () => controllers.forEach((c) => c.hostDisconnected?.()) };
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
		await Promise.resolve();
		expect(load.page).toBe("read again");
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
		ends[0]?.({ ok: false, refusal: { error: "the site refused" } });
		await expect(first).rejects.toThrow("the site refused");
		await expect(second).rejects.toThrow("the site refused");
		const again = load.settled();
		expect(signals, "a failed read is read again").toHaveLength(2);
		ends[1]?.({ ok: true, value: "read" });
		expect(await again).toBe("read");
	});

	it("returns the refusal of a refresh that fails, and keeps what it completed with", async () => {
		const { host } = aHost();
		const { ends, read } = heldReads();
		const load = new LoadController(host, read);
		load.hold("held");
		const refreshed = load.refresh();
		ends[0]?.({ ok: false, refusal: { error: "the site refused" } });
		expect(await refreshed).toEqual({ error: "the site refused" });
		expect(load.page).toBe("held");
	});

	it("keeps a refusal shown while a change reads again, until that read ends with a refusal of its own or with what it read", async () => {
		const { ends, read } = heldReads();
		const load = new LoadController(aHost().host, read);
		const shown = () => load.render({ pending: () => "pending", running: () => "running", completed: (page) => page, failed: ({ error }) => error });
		const first = load.run();
		ends[0]?.({ ok: false, refusal: { error: "the tasks form a cycle" } });
		await first;
		const second = load.reread();
		expect(shown(), "while the second read is under way").toBe("the tasks form a cycle");
		ends[1]?.({ ok: false, refusal: { error: "two other tasks form a cycle" } });
		expect(await second).toEqual({ error: "two other tasks form a cycle" });
		expect(shown()).toBe("two other tasks form a cycle");
		const third = load.reread();
		ends[2]?.({ ok: true, value: "the tasks in order" });
		expect(await third).toBeUndefined();
		expect(shown()).toBe("the tasks in order");
	});

	it("reads a change during a read under way once that read ends, without stopping it, however many changes it notes", async () => {
		const { host } = aHost();
		const { signals, ends, read } = heldReads();
		const load = new LoadController(host, read);
		load.hold("held");
		const first = load.reread();
		void load.reread();
		void load.reread();
		expect(signals, "the changes don't start a read beside the read under way").toHaveLength(1);
		expect(signals[0]?.aborted, "nor stop it").toBe(false);
		ends[0]?.({ ok: true, value: "first" });
		await Promise.resolve();
		await Promise.resolve();
		expect(load.page).toBe("first");
		expect(signals, "one read follows for the changes").toHaveLength(2);
		ends[1]?.({ ok: true, value: "second" });
		expect(await first).toBeUndefined();
		expect(load.page).toBe("second");
		expect(signals, "and no read after it without a change").toHaveLength(2);
	});

	it.each(["run", "refresh"] as const)("reads a change during a %s once that read ends", async (started) => {
		const { signals, ends, read } = heldReads();
		const load = new LoadController(aHost().host, read);
		if (started === "refresh") load.hold("held");
		const first = load[started]();
		void load.reread();
		expect(signals, "the read under way isn't stopped").toHaveLength(1);
		ends[0]?.({ ok: true, value: "before the change" });
		await vi.waitFor(() => expect(signals).toHaveLength(2));
		expect(load.page, "what the first read returned shows until the second ends").toBe("before the change");
		ends[1]?.({ ok: true, value: "after the change" });
		await first;
		expect(load.page).toBe("after the change");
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
		ends[3]?.({ ok: false, refusal: { error: "refused again" } });
		await load.settled().catch(() => undefined);
		expect(ended).toEqual(["current", "refused again"]);
	});
});
