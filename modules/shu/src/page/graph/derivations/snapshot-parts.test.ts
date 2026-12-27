import { describe, expect, it } from "vitest";
import { GRAPH_RECORDS_MAX } from "@haibun/core/lib/domains/hypermedia.js";
import { sampledCluster } from "@haibun/core/lib/steps/derivations/quad-sample.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import type { TTaskStates, TTaskStatesRead } from "@haibun/core/lib/records/domains/task-state.js";
import { PART_RECORDS } from "../domains/snapshot.js";
import { followingPart, joinedTaskStates, readSoFar } from "./snapshot-parts.js";

/** The cluster of a type that holds `total` records, of which `sampled` are sampled. */
const cluster = (type: string, sampled: number, total: number) =>
	sampledCluster(
		type,
		total,
		Array.from({ length: sampled }, (_, n) => `${type}-${n}`),
		{ omittedUnder: {}, omittedEdges: {} },
		{},
	);
const FIRST = { perTypeLimit: 100, offset: 0, types: undefined };

describe("the part that follows a part of a snapshot", () => {
	it("holds the types the part filled, and divides its records among them", () => {
		const sampled = [cluster("A", 100, 900), cluster("B", 100, 5_000), cluster("C", 7, 7), cluster("D", 0, 40)];
		expect(followingPart(FIRST, sampled, sampled, 3_000)).toEqual({ perTypeLimit: PART_RECORDS / 2, offset: 100, types: ["A", "B"] });
	});

	it("ends at the limit of each type, at the records a page draws, and where a part filled no type", () => {
		const full = [cluster("A", 100, 90_000)];
		expect(followingPart(FIRST, full, full, 100), "the limit").toBeUndefined();
		expect(followingPart(FIRST, full, full, 150)).toMatchObject({ perTypeLimit: 50 });
		expect(followingPart(FIRST, [cluster("A", 40, 40)], [], 3_000), "every record").toBeUndefined();
		const near = [cluster("A", GRAPH_RECORDS_MAX - 30, 90_000)];
		expect(followingPart(FIRST, full, near, 90_000)).toMatchObject({ perTypeLimit: 30 });
		expect(followingPart(FIRST, full, [cluster("A", GRAPH_RECORDS_MAX, 90_000)], 90_000), "what a page draws").toBeUndefined();
	});
});

describe("what the parts of a snapshot state together", () => {
	const states = (id: string, named: TTaskStates["states"]) => ({ persistedAs: "Task", id, states: named }) as TTaskStates;
	const refused = { refused: { cause: REFUSAL_CAUSE.unheld } } as unknown as TTaskStatesRead;

	it("holds each record's latest task states, or the refusal of a part's", () => {
		const [a, again, b] = [states("a", []), states("a", ["ready"] as unknown as TTaskStates["states"]), states("b", [])];
		expect(joinedTaskStates({ tasks: [a, b] }, { tasks: [again] })).toEqual({ tasks: [again, b] });
		expect([joinedTaskStates(refused, { tasks: [a] }), joinedTaskStates({ tasks: [a] }, refused)]).toEqual([refused, refused]);
		expect([joinedTaskStates(undefined, { tasks: [a] }), joinedTaskStates({ tasks: [a] }, undefined)]).toEqual([{ tasks: [a] }, { tasks: [a] }]);
	});

	it("counts the records read of those the read is to read, without a type it doesn't read", () => {
		expect(readSoFar([cluster("A", 100, 900), cluster("B", 7, 7), cluster("Hidden", 0, 60)], 500)).toEqual({ read: 107, of: 507 });
	});
});
