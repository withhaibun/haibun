// @vitest-environment jsdom
/**
 * The stored fields of each tag's instances: kept for the page's origin, sent with no request, holding at most 24 instances, and held by the page
 * itself where the browser refuses it storage.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { STORAGE_REFUSED_SAID, storedFieldsKey, storedPreferences } from "./stored-preferences.js";

const PROBE = "shu-probe";
/** A page that keeps its fields, so a report that it can't fails the test. */
const kept = (said: string): void => {
	throw new Error(said);
};
/** What a later page of the same browser reads. */
const read = (key: string) => storedPreferences(window, kept).read(PROBE, key);

describe("a tag's stored fields", () => {
	afterEach(() => {
		vi.restoreAllMocks();
		window.localStorage.clear();
	});

	it("are read by a later page, and add nothing to a request, which carries the host's cookies to each of its ports", () => {
		const preferences = storedPreferences(window, kept);
		preferences.write(PROBE, "", () => ({ mode: "ask" }));
		preferences.flush();
		expect(read("")).toEqual({ mode: "ask" });
		expect(document.cookie).toBe("");
	});

	it("hold the 24 instances written last, and none once each is forgotten", () => {
		const preferences = storedPreferences(window, kept);
		for (let i = 0; i < 30; i++) {
			preferences.write(PROBE, `k${i}`, () => ({ size: i }));
			preferences.flush();
		}
		expect(read("k0")).toBeUndefined();
		expect(read("k6")).toEqual({ size: 6 });
		expect(read("k29")).toEqual({ size: 29 });
		for (let i = 6; i < 30; i++) preferences.forget(PROBE, `k${i}`);
		expect(window.localStorage.getItem(storedFieldsKey(PROBE))).toBeNull();
	});

	it("reach each watcher of the instance at once and a read of it, and are stored after the pause as they are then", () => {
		const preferences = storedPreferences(window, kept);
		const seen: unknown[] = [];
		const stop = preferences.watch(PROBE, "", (fields) => seen.push(fields));
		let size = 1;
		preferences.write(PROBE, "", () => ({ size }));
		size = 2;
		expect(preferences.read(PROBE, ""), "a read returns the held write's latest fields").toEqual({ size: 2 });
		expect(read(""), "the storage holds the write after the pause").toBeUndefined();
		preferences.flush();
		expect(read("")).toEqual({ size: 2 });
		preferences.forget(PROBE, "");
		stop();
		expect(seen).toEqual([{ size: 1 }, undefined]);
	});

	it("are removed, with a report, where the stored item doesn't hold each instance's fields, so the page opens and stores them anew", () => {
		for (const item of ["not JSON", JSON.stringify(["a list"]), JSON.stringify({ "": "no fields" })]) {
			window.localStorage.setItem(storedFieldsKey(PROBE), item);
			const report = vi.fn();
			const preferences = storedPreferences(window, report);
			expect(preferences.read(PROBE, ""), item).toBeUndefined();
			expect(report.mock.calls).toEqual([[expect.stringContaining(storedFieldsKey(PROBE))]]);
			preferences.write(PROBE, "", () => ({ mode: "ask" }));
			preferences.flush();
			expect(read("")).toEqual({ mode: "ask" });
		}
	});

	it("are held by the page where the browser refuses it storage, which it states", () => {
		vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
			throw new DOMException("the site's storage is refused", "SecurityError");
		});
		const report = vi.fn();
		const preferences = storedPreferences(window, report);
		preferences.write(PROBE, "", () => ({ mode: "ask" }));
		preferences.flush();
		expect(preferences.read(PROBE, "")).toEqual({ mode: "ask" });
		expect(report.mock.calls).toEqual([[STORAGE_REFUSED_SAID]]);
	});
});
