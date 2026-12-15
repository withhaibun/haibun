import { describe, expect, it } from "vitest";
import { scheduleTasks, type TScheduleTask } from "./task-schedule.js";

const HOUR = 3_600_000;
const task = (id: string, hours: number, requires: string[] = []): TScheduleTask => ({ id, requires, durationMs: hours * HOUR });

describe("the schedule of tasks after their prerequisites", () => {
	it("places a task after each prerequisite ends, also where the caller states the prerequisite later", () => {
		const { placements, unplaced } = scheduleTasks([task("b", 2, ["a"]), task("a", 3)], 0);
		expect(unplaced).toEqual([]);
		expect(placements).toEqual([
			{ id: "a", start: 0, end: 3 * HOUR },
			{ id: "b", start: 3 * HOUR, end: 5 * HOUR },
		]);
	});

	it("keeps a fixed task's span and starts its dependents at its end", () => {
		const fixed = { ...task("a", 1), fixed: { start: 10 * HOUR, end: 12 * HOUR } };
		expect(scheduleTasks([fixed, task("b", 1, ["a"])], 0).placements).toEqual([
			{ id: "a", start: 10 * HOUR, end: 12 * HOUR },
			{ id: "b", start: 12 * HOUR, end: 13 * HOUR },
		]);
	});

	it("places tasks on the first free worker, else the one free soonest, and refuses where there is no worker", () => {
		const workers = [
			{ id: "w1", freeAt: 0 },
			{ id: "w2", freeAt: 0 },
		];
		const { placements } = scheduleTasks([task("a", 3), task("b", 5), task("c", 2)], 0, workers);
		expect(placements).toEqual([
			{ id: "a", start: 0, end: 3 * HOUR, worker: "w1" },
			{ id: "b", start: 0, end: 5 * HOUR, worker: "w2" },
			{ id: "c", start: 3 * HOUR, end: 5 * HOUR, worker: "w1" },
		]);
		expect(scheduleTasks([task("a", 1)], 0, []).unplaced).toEqual([{ id: "a", reason: "no worker is free to take the task a" }]);
	});

	it("doesn't place a task on a cycle of prerequisites, and names the cycle", () => {
		const { placements, unplaced } = scheduleTasks([task("a", 1, ["b"]), task("b", 1, ["a"]), task("c", 1), task("d", 1, ["d"])], 0);
		expect(placements).toEqual([{ id: "c", start: 0, end: HOUR }]);
		expect(unplaced.map(({ id }) => id).sort()).toEqual(["a", "b", "d"]);
		expect(unplaced.find(({ id }) => id === "d")?.reason).toBe("the task d is on a cycle of prerequisites through d");
	});
});
