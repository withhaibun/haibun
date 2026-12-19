import { describe, expect, it } from "vitest";
import { eachTogether, limitBelowOneRefusal } from "./together.js";

/** An operation that records how many run at once, in all and for each key, and resolves once `release` is called for it. */
function counted() {
	const running = new Map<string, number>();
	let inAll = 0;
	const most = { inAll: 0, perKey: new Map<string, number>() };
	const releases: (() => void)[] = [];
	const act = (item: string) =>
		new Promise<string>((resolve) => {
			const key = item.split(":")[0] as string;
			inAll++;
			running.set(key, (running.get(key) ?? 0) + 1);
			most.inAll = Math.max(most.inAll, inAll);
			most.perKey.set(key, Math.max(most.perKey.get(key) ?? 0, running.get(key) ?? 0));
			releases.push(() => {
				inAll--;
				running.set(key, (running.get(key) ?? 1) - 1);
				resolve(item.toUpperCase());
			});
		});
	const releaseAll = async () => {
		for (;;) {
			await new Promise((resolve) => setImmediate(resolve));
			const release = releases.shift();
			if (release === undefined) return;
			release();
		}
	};
	return { act, most, releaseAll };
}

describe("an operation run on each item, a bounded count at once", () => {
	it("runs at most the bound in all and for one key, and returns each result in the order of the items", async () => {
		const items = ["a:1", "a:2", "a:3", "b:1", "b:2", "c:1"];
		const { act, most, releaseAll } = counted();
		const results = eachTogether(items, act, { most: 3, perKey: { of: (item) => item.split(":")[0] as string, most: 1 } });
		await releaseAll();
		expect(await results).toEqual(items.map((item) => item.toUpperCase()));
		expect(most.inAll).toBe(3);
		expect([...most.perKey.values()]).toEqual([1, 1, 1]);
	});

	it("throws the first error once the items begun have settled, and doesn't begin a further item", async () => {
		const begun: number[] = [];
		const failing = eachTogether(
			[1, 2, 3, 4],
			async (item) => {
				begun.push(item);
				if (item === 1) throw new Error("the first item failed");
				return await Promise.resolve(item);
			},
			{ most: 2 },
		);
		await expect(failing).rejects.toThrow("the first item failed");
		expect(begun).toEqual([1, 2]);
	});

	it("refuses a bound that runs zero items", async () => {
		await expect(eachTogether([1], (item) => Promise.resolve(item), { most: 0 })).rejects.toThrow(limitBelowOneRefusal(0));
	});
});
