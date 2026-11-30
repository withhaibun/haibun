/**
 * Records in thread order: each thread's records together, the threads by their latest time, newest first, and a thread's records
 * by their own time, oldest first. A closed cycle of replies is one thread headed by its oldest member. A record whose parent isn't
 * among the records heads its own thread. The order is the graph store's, which its integration test states over the same records.
 */
import { describe, expect, it } from "vitest";
import { threadOrdered, type TThreaded } from "./thread-order.js";

const record = (id: string, time: number, parents: string[] = []): TThreaded => ({ id, time, parents });
const ids = (records: readonly TThreaded[]): string[] => threadOrdered(records).map(({ id }) => id);

describe("records in thread order", () => {
	it("stands each thread together, the threads by their latest record, and a reply cycle as one thread headed by its oldest member", () => {
		const records = [record("a1", 1), record("a2", 5, ["a1"]), record("b1", 2), record("b2", 3, ["b1"]), record("c1", 4, ["c2"]), record("c2", 6, ["c1"]), record("d1", 7)];
		expect(ids(records)).toEqual(["d1", "c1", "c2", "a1", "a2", "b1", "b2"]);
	});

	it("heads a thread by a record whose parent isn't among the records", () => {
		expect(ids([record("r1", 2, ["gone"]), record("r2", 3, ["r1"]), record("s1", 1)])).toEqual(["r1", "r2", "s1"]);
	});

	it("threads a reply to a cycle under the cycle's head", () => {
		const records = [record("c1", 1, ["c2"]), record("c2", 2, ["c1"]), record("r", 9, ["c2"]), record("x", 5)];
		expect(ids(records)).toEqual(["c1", "c2", "r", "x"]);
	});

	it("orders a long thread without reading each record's ancestors, so a page of one long thread orders at once", () => {
		const length = 50_000;
		const chain = Array.from({ length }, (_, at) => record(`m${at}`, at, at === 0 ? [] : [`m${at - 1}`]));
		const ordered = ids(chain);
		expect(ordered[0]).toBe("m0");
		expect(ordered.at(-1)).toBe(`m${length - 1}`);
	});

	it("orders threads of one latest time by their head's id", () => {
		expect(ids([record("b", 1), record("a", 1)])).toEqual(["a", "b"]);
	});
});
