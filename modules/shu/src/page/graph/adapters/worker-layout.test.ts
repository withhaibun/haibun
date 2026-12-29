import { afterEach, describe, expect, it, vi } from "vitest";
import { isSupersededLayout, workerLayoutFailedRefusal, WorkerLayout } from "./worker-layout.js";
import type { TElkLayoutInput, TLayoutWorkerResponse } from "../domains/layout.js";

vi.mock("./layout.worker-source.js", () => ({ workerSource: () => "" }));

const SAMPLE_INPUT: TElkLayoutInput = { kind: "elk", algorithm: "layered", direction: "RIGHT", nodes: [{ id: "a", w: 20, h: 10 }], edges: [] };

type TListener = (ev: { data?: TLayoutWorkerResponse; message?: string }) => void;

class FakeWorker {
	static instances: FakeWorker[] = [];
	terminated = false;
	readonly listeners = new Map<string, TListener[]>();

	constructor() {
		FakeWorker.instances.push(this);
	}

	addEventListener(type: string, fn: TListener): void {
		const list = this.listeners.get(type) ?? [];
		list.push(fn);
		this.listeners.set(type, list);
	}

	postMessage(_msg: unknown, _transfer?: unknown): void {
		// Controlled directly by the test via emitMessage / emitError.
	}

	terminate(): void {
		this.terminated = true;
	}

	emitMessage(data: TLayoutWorkerResponse): void {
		for (const fn of this.listeners.get("message") ?? []) fn({ data });
	}
}

describe("WorkerLayout", () => {
	afterEach(() => {
		FakeWorker.instances = [];
		vi.unstubAllGlobals();
	});

	it("terminates and rejects superseded jobs when a newer layout request arrives", async () => {
		vi.stubGlobal("Worker", FakeWorker);
		vi.stubGlobal("URL", { createObjectURL: () => "blob:fake", revokeObjectURL: () => undefined });
		vi.stubGlobal("Blob", class {});
		const layout = new WorkerLayout();

		const first = layout.place(SAMPLE_INPUT);
		const firstWorker = FakeWorker.instances[0];
		const second = layout.place(SAMPLE_INPUT);
		const secondWorker = FakeWorker.instances[1];

		await expect(first).rejects.toSatisfy(isSupersededLayout);
		expect(firstWorker?.terminated).toBe(true);

		const places = new Float64Array([10, 20]);
		secondWorker?.emitMessage({ ok: true, result: { places } });
		await expect(second).resolves.toEqual({ places });
		layout.dispose();
	});

	it("rejects with the worker error message when the worker returns an error response", async () => {
		vi.stubGlobal("Worker", FakeWorker);
		vi.stubGlobal("URL", { createObjectURL: () => "blob:fake", revokeObjectURL: () => undefined });
		vi.stubGlobal("Blob", class {});
		const layout = new WorkerLayout();

		const req = layout.place(SAMPLE_INPUT);
		FakeWorker.instances[0]?.emitMessage({ ok: false, error: "not a tree" });
		await expect(req).rejects.toThrow(workerLayoutFailedRefusal("not a tree"));
		layout.dispose();
	});
});
