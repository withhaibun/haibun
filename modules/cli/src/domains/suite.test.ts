import { describe, expect, it } from "vitest";
import { laneStartCost, PROCESSORS_PER_INSTANCE, startOrder, type TLane } from "./suite.js";

/** The lane of a suite that starts `instances` instances and listens on one port, `port`, which no other lane's port lies within. */
const lane = (name: string, instances: number, port: number): TLane => ({ configs: [name], files: [name], informedBy: [], ports: [port], writes: [], instances });

describe("the processors a lane's instances hold", () => {
	it("holds those of every instance its configs declare, and none for a lane that starts none", () => {
		expect(laneStartCost(lane("tests-federation", 3, 8400))).toBe(3 * PROCESSORS_PER_INSTANCE);
		expect(laneStartCost(lane("tests", 1, 8100))).toBe(PROCESSORS_PER_INSTANCE);
		expect(laneStartCost(lane("a rehearsal", 0, 8100))).toBe(0);
	});
});

describe("the lanes a suite may start now", () => {
	it("starts the lane that declares most instances first, then each that fits what its instances leave", () => {
		const light = lane("tests-basic-auth", 1, 8100);
		const heavy = lane("tests-federation", 3, 8400);
		expect(startOrder([light, heavy], 0, 4 * PROCESSORS_PER_INSTANCE)).toEqual([heavy, light]);
	});

	it("defers a lane whose instances don't fit the processors the lanes already running hold", () => {
		const first = lane("tests-federation", 3, 8400);
		const next = lane("tests-spaces", 2, 8700);
		const light = lane("tests-index", 1, 8900);
		// The host holds 8 processors: the federation's 6 leave 2, which the light lane's instance fits and the spaces' two don't.
		expect(startOrder([first, next, light], 3 * PROCESSORS_PER_INSTANCE, 4 * PROCESSORS_PER_INSTANCE)).toEqual([light]);
	});

	it("holds a lane's start until the host's processors are spent, taking the lighter lane a heavier one leaves room for", () => {
		const heavy = lane("tests-credentials", 3, 8500);
		const light = lane("tests", 1, 8100);
		const lighter = lane("tests-staleness", 1, 8200);
		expect(startOrder([heavy, light, lighter], 0, 4 * PROCESSORS_PER_INSTANCE)).toEqual([heavy, light]);
	});

	it("returns none while a lane still holds every processor the host has", () => {
		expect(startOrder([lane("tests-index", 1, 8900)], 3 * PROCESSORS_PER_INSTANCE, 3 * PROCESSORS_PER_INSTANCE)).toEqual([]);
	});

	it("starts a lane whose own instances need more than the host holds, alone, where nothing else holds a processor", () => {
		const vast = lane("a group that launches an instance for every scenario", 8, 8600);
		expect(startOrder([vast, lane("tests", 1, 8100)], 0, 3 * PROCESSORS_PER_INSTANCE)).toEqual([vast]);
	});

	it("keeps the order the suite lists lanes of equal instances in", () => {
		const listed = [lane("tests", 1, 8100), lane("tests-agent", 1, 8200), lane("tests-ask", 1, 8300)];
		expect(startOrder(listed, 0, 100)).toEqual(listed);
	});
});
