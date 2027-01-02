// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SHOW_STEP_DEFINITIONS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { findStep, getAvailableSteps, onStepsChanged } from "../controllers/registry-controller.js";
import { setupShuTest, stepsChanged, stepsShown, type TShuTestHandle } from "../../test/setup.js";
import { installMemoryDeviceStore } from "../client-cache/root.js";
import { endPage } from "../adapters/page-held.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const PASSES = stepMethodName("RunSteps", "passes");
const FAILS = stepMethodName("RunSteps", "fails");

const aStep = (stepName: string) => ({ method: `RunSteps-${stepName}`, stepperName: "RunSteps", stepName, pattern: stepName });
const methodsOf = async () => (await getAvailableSteps()).map((step): string => step.method);
/** Resolves with the methods the page holds once it holds the method given. */
const heldOnceItHolds = (method: string) =>
	new Promise<string[]>((resolve) => {
		onStepsChanged(async () => {
			const methods = await methodsOf();
			if (methods.includes(method)) resolve(methods);
		});
	});

describe("the steps a page holds", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		endPage();
		installMemoryDeviceStore();
	});
	afterEach(() => {
		handle.teardown();
	});

	it("are read again when actuality signals its steps changed, and a view's listener is called once the page reads them", async () => {
		let declared = [aStep("passes")];
		handle = setupShuTest({ dispatch: (method) => (method === SHOW_STEP_DEFINITIONS_METHOD ? stepsShown(declared) : undefined) });
		expect(await methodsOf()).toEqual([PASSES]);
		declared = [aStep("passes"), aStep("fails")];
		const held = heldOnceItHolds(FAILS);
		stepsChanged(handle, 1);
		expect(await held).toEqual([PASSES, FAILS]);
	});

	it("are read again when the stream opens after the page began reading them, as it does after a break", async () => {
		let declared = [aStep("passes")];
		handle = setupShuTest({ dispatch: (method) => (method === SHOW_STEP_DEFINITIONS_METHOD ? stepsShown(declared) : undefined) });
		expect(await methodsOf()).toEqual([PASSES]);
		const held = heldOnceItHolds(FAILS);
		handle.eventStream.disconnect();
		declared = [aStep("passes"), aStep("fails")];
		handle.eventStream.reconnect();
		expect(await held).toEqual([PASSES, FAILS]);
	});

	it("aren't read again when the stream opens and the site states the version the page holds", async () => {
		const declared = [aStep("passes")];
		handle = setupShuTest({ dispatch: (method) => (method === SHOW_STEP_DEFINITIONS_METHOD ? stepsShown(declared) : undefined) });
		await methodsOf();
		let reread = 0;
		onStepsChanged(() => void reread++);
		handle.eventStream.disconnect();
		handle.eventStream.reconnect();
		// The change actuality signals next is read after the opening, so the page holding it has settled both.
		const settled = new Promise<void>((resolve) => onStepsChanged(() => resolve()));
		stepsChanged(handle, 1);
		await settled;
		expect(reread, "the signal's read alone").toBe(1);
	});

	it("are read again after a read under way when actuality signals a change during that read", async () => {
		let declared = [aStep("passes")];
		let release = (): void => undefined;
		let reads = 0;
		handle = setupShuTest({
			dispatch: (method) => {
				if (method !== SHOW_STEP_DEFINITIONS_METHOD) return undefined;
				const answer = stepsShown(declared);
				// The second read is held until the test releases it, so actuality changes its steps while it is under way.
				if (++reads !== 2) return answer;
				return new Promise((resolve) => (release = () => resolve(answer)));
			},
		});
		expect(await methodsOf()).toEqual([PASSES]);
		const held = heldOnceItHolds(FAILS);
		stepsChanged(handle, 1);
		await expect.poll(() => reads).toBe(2);
		expect(findStep(PASSES), "the page finds the steps it holds while it reads them again").toBeDefined();
		declared = [aStep("passes"), aStep("fails")];
		stepsChanged(handle, 2);
		release();
		expect(await held).toEqual([PASSES, FAILS]);
	});

	it("are read once when the stream is open before the page first reads them, and again only when actuality signals they changed", async () => {
		let reads = 0;
		handle = setupShuTest({
			dispatch: (method) => {
				if (method !== SHOW_STEP_DEFINITIONS_METHOD) return undefined;
				reads++;
				return stepsShown([aStep("passes")]);
			},
		});
		const toldAtRead: number[] = [];
		const toldOfTheChange = new Promise<void>((resolve) =>
			onStepsChanged(() => {
				toldAtRead.push(reads);
				if (reads === 2) resolve();
			}),
		);
		await methodsOf();
		handle.emit({ id: "pause-1", timestamp: Date.now(), kind: "control", level: "debug", signal: "pause" });
		stepsChanged(handle, 1);
		await toldOfTheChange;
		expect(toldAtRead, "a view's listener is called once, at the read the change caused").toEqual([2]);
	});
});
