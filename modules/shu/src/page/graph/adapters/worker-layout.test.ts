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

	it("ends an earlier job as a newer one is sent to the same worker, and takes a result by its request alone", async () => {
		const { layout, worker } = started();
		const first = layout.place(SAMPLE_INPUT);
		const second = layout.place(SAMPLE_INPUT);
		await expect(first).rejects.toSatisfy(isSupersededLayout);
		worker().answer(0, 1);
		worker().answer(1, 2);
		await expect(second).resolves.toEqual({ places: new Float64Array([2, 0]) });
		expect([FakeWorker.instances.length, worker().terminated]).toEqual([1, false]);
		layout.dispose();
		expect(worker().terminated).toBe(true);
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
