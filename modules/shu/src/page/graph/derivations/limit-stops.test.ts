/** The limits the graph filter's control offers: a class of any size is drawn whole at one of them, and few steps lead from the least to the most. */
import { describe, expect, it } from "vitest";
import { GRAPH_RECORDS_MAX } from "@haibun/core/lib/domains/hypermedia.js";
import { DEFAULT_PER_TYPE_LIMIT } from "../domains/snapshot.js";
import { limitStops, raisedLimit } from "./limit-stops.js";

describe("limitStops", () => {
	it("offers each class's own count among round numbers, up to the largest class", () => {
		expect(limitStops([31, 640], DEFAULT_PER_TYPE_LIMIT)).toEqual([10, 20, 31, 50, 100, 200, 500, 640]);
	});
	it("reaches a class of tens of thousands in few steps, and a class past what a page draws at that bound", () => {
		const stops = limitStops([31_000, GRAPH_RECORDS_MAX + 1], DEFAULT_PER_TYPE_LIMIT);
		expect(stops.at(-1)).toBe(GRAPH_RECORDS_MAX);
		expect(stops).toContain(31_000);
		expect(stops.length).toBeLessThan(20);
	});
	it("offers the default and the limit in effect where every class is smaller", () => {
		expect(limitStops([3], 137)).toEqual([10, 20, 50, 100, 137]);
	});
});

describe("raisedLimit", () => {
	it("shows at least twice as many, or as many as the largest class holds", () => {
		expect(raisedLimit([10, 20, 31, 50, 100], 20)).toBe(50);
		expect(raisedLimit([10, 100, 140], 100)).toBe(140);
		expect(raisedLimit([10, 100], 100)).toBe(100);
	});
});
