import { describe, expect, it } from "vitest";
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
});
