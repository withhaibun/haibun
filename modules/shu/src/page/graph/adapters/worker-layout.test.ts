import { afterEach, describe, expect, it, vi } from "vitest";
import { isSupersededLayout, LAYOUT_FAILED, WorkerLayout } from "./worker-layout.js";
import type { TElkLayoutInput, TLayoutWorkerRequest, TLayoutWorkerResponse } from "../domains/layout.js";

vi.mock("./layout.worker-source.js", () => ({ workerSource: () => "" }));

const SAMPLE_INPUT: TElkLayoutInput = { kind: "elk", algorithm: "layered", direction: "RIGHT", spacing: 1, options: {}, nodes: [{ id: "a", w: 20, h: 10 }], edges: [] };

type TListener = (ev: { data?: TLayoutWorkerResponse; message?: string }) => void;

class FakeWorker {
	static instances: FakeWorker[] = [];
	terminated = false;
	readonly sent: TLayoutWorkerRequest[] = [];
	readonly listeners = new Map<string, TListener[]>();

	constructor() {
		FakeWorker.instances.push(this);
	}

	addEventListener(type: string, fn: TListener): void {
		this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
	}

	postMessage(request: TLayoutWorkerRequest): void {
		this.sent.push(request);
	}

	terminate(): void {
		this.terminated = true;
	}

	/** Answers the `n`th request sent to the worker. */
	answer(n: number, x: number): void {
		const request = this.sent[n];
		if (request === undefined) throw new Error(`no request ${n} was sent`);
		for (const fn of this.listeners.get("message") ?? []) fn({ data: { id: request.id, ok: true, result: { places: new Float64Array([x, 0]) } } });
	}

	fail(error: string): void {
		const [request] = this.sent;
		for (const fn of this.listeners.get("message") ?? []) fn({ data: { id: request?.id ?? -1, ok: false, error } });
	}
}

function started(): { layout: WorkerLayout; worker: () => FakeWorker } {
	vi.stubGlobal("Worker", FakeWorker);
	vi.stubGlobal("URL", { createObjectURL: () => "blob:fake", revokeObjectURL: () => undefined });
	vi.stubGlobal("Blob", class {});
	return { layout: new WorkerLayout(), worker: () => FakeWorker.instances[0] as FakeWorker };
}

describe("WorkerLayout", () => {
	afterEach(() => {
		FakeWorker.instances = [];
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it("ends the worker of a job that a newer one replaces, so the newer one doesn't wait for it, and keeps a worker whose job has ended", async () => {
		const { layout } = started();
		const first = layout.place(SAMPLE_INPUT);
		const second = layout.place(SAMPLE_INPUT);
		await expect(first).rejects.toSatisfy(isSupersededLayout);
		const [replaced, current] = FakeWorker.instances as [FakeWorker, FakeWorker];
		expect([replaced.terminated, current.terminated, current.sent.length]).toEqual([true, false, 1]);
		current.answer(0, 2);
		await expect(second).resolves.toEqual({ places: new Float64Array([2, 0]) });
		const third = layout.place(SAMPLE_INPUT);
		current.answer(1, 3);
		await expect(third).resolves.toEqual({ places: new Float64Array([3, 0]) });
		expect([FakeWorker.instances.length, current.terminated]).toEqual([2, false]);
		layout.dispose();
		expect(current.terminated).toBe(true);
	});

	it("gives a job no time limit", async () => {
		vi.useFakeTimers();
		const { layout, worker } = started();
		let settled = false;
		const placing = layout.place(SAMPLE_INPUT).finally(() => (settled = true));
		await vi.advanceTimersByTimeAsync(3_600_000);
		expect([settled, worker().terminated]).toEqual([false, false]);
		layout.dispose();
		await expect(placing).rejects.toSatisfy(isSupersededLayout);
	});

	it("refuses a layout that fails in the worker, with its cause", async () => {
		const { layout, worker } = started();
		const request = layout.place(SAMPLE_INPUT);
		worker().fail("not a tree");
		await expect(request).rejects.toMatchObject({ refused: { field: "viewType", issue: LAYOUT_FAILED } });
		layout.dispose();
	});
});
