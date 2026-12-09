// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { RELOAD } from "@haibun/core/lib/domains/refusal.js";
import { endPage } from "./page-held.js";
import { loadedOnFirstUse, scriptLoaded, unloadedPart, UnloadedPartError } from "./loaded-on-first-use.js";

const FAILED = "Failed to fetch dynamically imported module: /chunks/shu-type-column-H5L2UTCE.js";

afterEach(() => endPage());

describe("a module loaded at its first use", () => {
	it("loads at the first call, and each call after it reads the same load", async () => {
		let loads = 0;
		const loaded = loadedOnFirstUse(() => {
			loads += 1;
			return Promise.resolve({ signer: "loaded" });
		});
		expect(loads).toBe(0);
		const [first, second] = await Promise.all([loaded(), loaded()]);
		expect(first).toBe(second);
		expect(loads).toBe(1);
		expect(unloadedPart().get()).toBeUndefined();
	});

	it("holds one refusal that states the cause, with the reload remedy, where its load fails", async () => {
		const loaded = loadedOnFirstUse(() => Promise.reject(new Error(FAILED)));
		const failures = await Promise.all([loaded().catch((e: unknown) => e), loaded().catch((e: unknown) => e)]);
		expect(failures.every((failure) => failure instanceof UnloadedPartError)).toBe(true);
		expect(unloadedPart().get()).toEqual({ error: `A part of this page didn't load: ${FAILED}`, remedy: RELOAD.client });
	});

	it("notifies a view that follows the refusal once the load fails", async () => {
		const told = new Promise<unknown>((resolve) => unloadedPart().subscribe(() => resolve(unloadedPart().get())));
		void loadedOnFirstUse(() => Promise.reject(new Error(FAILED)))();
		expect(await told).toEqual({ error: `A part of this page didn't load: ${FAILED}`, remedy: RELOAD.client });
	});

	it("holds the refusal for a script that fails to load", async () => {
		await expect(scriptLoaded("data:text/javascript,throw new Error('gone')")).rejects.toBeInstanceOf(UnloadedPartError);
		expect(unloadedPart().get()?.remedy).toEqual(RELOAD.client);
	});
});
