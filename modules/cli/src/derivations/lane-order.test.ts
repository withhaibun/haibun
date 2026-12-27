import { describe, expect, it } from "vitest";
import type { TLane } from "../domains/suite.js";
import { lanesInOrder } from "./lane-order.js";

describe("the order of a suite's lanes", () => {
	const reading = (name: string, ...informedBy: string[]): TLane => ({ configs: [name], files: [name], informedBy, ports: [], writes: [], instances: 1 });
	const waits = (...lanes: TLane[]) => lanesInOrder(lanes).map(({ lane, waitsFor }) => [lane.configs[0], waitsFor.map(({ configs }) => configs[0])]);

	it("holds a lane until the ones that leave what it reads end, and keeps the listed order of the rest", () => {
		expect(waits(reading("reader", "writer"), reading("other"), reading("writer"))).toEqual([
			["other", []],
			["writer", []],
			["reader", ["writer"]],
		]);
	});

	it("runs lanes that leave what each other reads in the order the suite lists them", () => {
		expect(waits(reading("one", "two"), reading("two", "one"))).toEqual([
			["one", []],
			["two", ["one"]],
		]);
	});
});
