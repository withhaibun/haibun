import { describe, expect, it, vi } from "vitest";
import { heldPromise } from "./held-promise.js";

describe("heldPromise", () => {
	it("starts the work of a key once, for callers at the same time and after it", async () => {
		const held = new Map<string, Promise<number>>();
		const start = vi.fn(() => Promise.resolve(1));
		expect(await Promise.all([heldPromise(held, "a", start), heldPromise(held, "a", start)])).toEqual([1, 1]);
		expect(await heldPromise(held, "a", start)).toBe(1);
		expect(start).toHaveBeenCalledTimes(1);
	});

	it("starts work that failed again, and keeps what replaced it while it failed", async () => {
		const held = new Map<string, Promise<number>>();
		const failing = Promise.withResolvers<number>();
		const first = heldPromise(held, "a", () => failing.promise);
		const replacement = Promise.resolve(2);
		held.set("a", replacement);
		failing.reject(new Error("ended"));
		await expect(first).rejects.toThrow("ended");
		expect(held.get("a")).toBe(replacement);
		await expect(heldPromise(held, "b", () => Promise.reject(new Error("ended")))).rejects.toThrow("ended");
		expect(await heldPromise(held, "b", () => Promise.resolve(3))).toBe(3);
	});
});
