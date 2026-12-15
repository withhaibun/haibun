import { describe, expect, it } from "vitest";
import { HYPERMEDIA_ROLE_REL_KEY } from "../../../domains/graph-model.js";
import type { TLaneSection } from "../domains/graph-scene.js";
import { linkKey } from "./model-hash.js";
import type { TGanttTask } from "./gantt-model.js";
import { ganttScale, timeToGanttX, GANTT_DAY_W, GANTT_FRAME_ROWS, GANTT_ROW_H, GANTT_RULER_LABEL_Y, GANTT_SECTION_GAP, GANTT_SECTION_REACH } from "./gantt-layout.js";
import {
	actorLabelOf,
	calendarExtentOf,
	intervalModel,
	intervalNodesOf,
	laneExtent,
	INTERVAL_LAYOUT,
	LIFELINE_ROW_GAP,
	LIFELINE_SPACING,
	type TIntervalEdge,
	type TIntervalInput,
	type TIntervalNode,
} from "./interval-model.js";

const DAY = 86_400_000;
const day = (d: string): number => Date.parse(`${d}T00:00:00.000Z`);
const task = (id: string, start: number, end: number, over: Partial<TGanttTask> = {}): TGanttTask => ({
	id,
	label: id,
	start,
	end,
	dated: true,
	effortMs: 0,
	prerequisites: [],
	states: [],
	...over,
});
const NO_ACTORS = { from: new Set<string>(), to: new Set<string>() };
/** The input of a calendar of `tasks`, which draws them and the records `others` name, each in the section `sections` gives it. */
const calendarInput = (tasks: TGanttTask[], others: string[] = [], sections: Record<string, TLaneSection> = {}, edges: TIntervalEdge[] = []): TIntervalInput => ({
	nodes: [...tasks.map(({ id }) => ({ id, type: "Action" })), ...others.map((id) => ({ id, type: "Note" }))],
	edges,
	tasks,
	sectionOf: (id) => sections[id],
	actorEdges: NO_ACTORS,
	labelOf: (id) => id,
});

describe("the extent a camera frames over lane-placed marks", () => {
	it("centres the lanes and the spans in time, each half padded, and states null for a set without a mark", () => {
		const spans = [
			{ y: 0, zFrom: -10, zTo: 0 },
			{ y: 20, zFrom: 5, zTo: 30 },
		];
		expect(laneExtent(spans, { lane: 2, time: 1 })).toEqual({ cy: 10, cz: 10, halfH: 12, halfW: 21 });
		expect(laneExtent([], { lane: 2, time: 1 })).toBeNull();
	});

	it("reads a calendar bar's span from its centre and length, with the ruler's dates above it and a row of room below", () => {
		const top = GANTT_RULER_LABEL_Y + GANTT_ROW_H / 2;
		expect(calendarExtentOf([{ y: 0, z: 10, zExtent: 20 }])).toEqual({ cy: (top - GANTT_ROW_H) / 2, cz: 10, halfH: (top + GANTT_ROW_H) / 2, halfW: 10 });
	});

	it("frames the ruler and the top rows of a calendar that holds more, as a window a reader pans down", () => {
		const rows = Array.from({ length: 100 }, (_, i) => ({ y: -i * GANTT_ROW_H, z: 0, zExtent: 20 }));
		const top = GANTT_RULER_LABEL_Y + GANTT_ROW_H / 2;
		const half = (GANTT_FRAME_ROWS * GANTT_ROW_H) / 2;
		expect(calendarExtentOf(rows)).toEqual({ cy: top - half, cz: 0, halfH: half, halfW: 10, window: true });
	});
});

describe("a calendar", () => {
	it("places nothing where it draws no task", () => {
		const model = intervalModel(INTERVAL_LAYOUT.calendar, calendarInput([], ["a"]));
		expect([model.places.size, model.ruler, model.scale, model.extent]).toEqual([0, null, undefined, null]);
	});

	it("lays its tasks on one shared scale: a lane each by start, from the top down, each bar centred on its span and as long as it", () => {
		const model = intervalModel(
			INTERVAL_LAYOUT.calendar,
			calendarInput([task("t2", day("2026-06-04"), day("2026-06-08")), task("t1", day("2026-06-01"), day("2026-06-03")), task("t3", day("2026-06-10"), day("2026-06-11"))]),
		);
		const scale = model.scale ?? ganttScale(0, 1);
		expect(scale).toEqual(ganttScale(day("2026-06-01"), day("2026-06-11")));
		expect(["t1", "t2", "t3"].map((id) => model.places.get(id)?.y)).toEqual([0, -GANTT_ROW_H, -2 * GANTT_ROW_H]);
		expect(model.places.get("t1")?.z).toBeCloseTo(timeToGanttX((day("2026-06-01") + day("2026-06-03")) / 2, scale));
		expect(["t1", "t2", "t3"].map((id) => model.places.get(id)?.zExtent)).toEqual([2 * GANTT_DAY_W, 4 * GANTT_DAY_W, GANTT_DAY_W]);
		expect(model.order).toEqual(["t1", "t2", "t3"]);
	});

	it("draws a ruler above the first lane, spanning the scale with its ticks", () => {
		const { ruler } = intervalModel(INTERVAL_LAYOUT.calendar, calendarInput([task("t1", day("2026-06-01"), day("2026-06-05")), task("t2", day("2026-06-05"), day("2026-06-09"))]));
		expect(ruler?.baseY).toBe(GANTT_ROW_H);
		expect(ruler?.zMin).toBeCloseTo(-4 * GANTT_DAY_W);
		expect(ruler?.zMax).toBeCloseTo(4 * GANTT_DAY_W);
		expect(ruler?.ticks.length ?? 0).toBeGreaterThan(0);
	});

	it("groups its lanes by section, in the order of each section's first start, under a heading titled by its record", () => {
		const of = (section: string): TLaneSection => ({ id: section, title: `the ${section}` });
		const sections = { b1: of("b"), a1: of("a"), b2: of("b"), a2: of("a") };
		const model = intervalModel(
			INTERVAL_LAYOUT.calendar,
			calendarInput(
				[
					task("b1", day("2026-06-02"), day("2026-06-03")),
					task("a1", day("2026-06-01"), day("2026-06-02")),
					task("b2", day("2026-06-01"), day("2026-06-02")),
					task("a2", day("2026-06-03"), day("2026-06-04")),
				],
				[],
				sections,
			),
		);
		const firstA = -GANTT_SECTION_GAP;
		const firstB = firstA - GANTT_ROW_H - GANTT_SECTION_GAP;
		expect(["a1", "a2", "b2", "b1"].map((id) => model.places.get(id)?.y)).toEqual([firstA, firstA - GANTT_ROW_H, firstB, firstB - GANTT_ROW_H]);
		expect(model.ruler?.sections).toEqual([
			{ y: firstA + GANTT_SECTION_REACH, title: "the a" },
			{ y: firstB + GANTT_SECTION_REACH, title: "the b" },
		]);
	});

	it("places a record without a span on a lane below the tasks of its section, at the axis start, as a chip", () => {
		const sections = { task: { id: "t", title: "Tasks" }, note: { id: "t", title: "Tasks" }, person: { id: "p", title: "People" } };
		const model = intervalModel(INTERVAL_LAYOUT.calendar, calendarInput([task("task", day("2026-06-01"), day("2026-06-02"))], ["person", "note"], sections));
		const tasks = -GANTT_SECTION_GAP;
		const people = tasks - GANTT_ROW_H - GANTT_SECTION_GAP;
		expect(["task", "note", "person"].map((id) => model.places.get(id)?.y)).toEqual([tasks, tasks - GANTT_ROW_H, people]);
		expect(model.places.get("person")).toEqual({ y: people, z: model.ruler?.zMin });
	});

	it("names the records that start its span, the ones that end it, and the ones no record dates", () => {
		const model = intervalModel(INTERVAL_LAYOUT.calendar, calendarInput([task("a", 0, DAY), task("b", 0, 3 * DAY, { dated: false }), task("c", 2 * DAY, 3 * DAY)]));
		// A record without a date is placed where the dated records start the calendar, so it isn't a record the first day is read from.
		expect({ first: model.first, last: model.last, undated: model.undated }).toEqual({ first: ["a"], last: ["b", "c"], undated: ["b"] });
		expect(intervalModel(INTERVAL_LAYOUT.calendar, calendarInput([task("b", 0, 3 * DAY, { dated: false })])).first).toEqual(["b"]);
	});

	it("draws an edge only for an order relation between two of its tasks", () => {
		const requires = { from: "mix", to: "mill", predicate: "requires" };
		const cites = { from: "mix", to: "mill", predicate: "cites" };
		const toNote = { from: "mix", to: "note", predicate: "requires" };
		const model = intervalModel(
			INTERVAL_LAYOUT.calendar,
			calendarInput([task("mill", 0, DAY), task("mix", DAY, 2 * DAY, { prerequisites: ["mill"] })], ["note"], {}, [requires, cites, toNote]),
		);
		expect([...model.edges]).toEqual([linkKey({ source: "mix", target: "mill", predicate: "requires" })]);
	});
});

describe("lifelines", () => {
	const ACTOR_EDGES = { from: new Set(["sentBy"]), to: new Set(["sentTo"]) };
	/** A document's lifecycle: the issuer issues it to the holder, the holder presents it to the verifier, and the verifier resolves the issuer's key. */
	const steps = [
		{ id: "permit", type: "Document", from: "issuer", to: "holder", t: 1 },
		{ id: "shown", type: "Presentation", from: "holder", to: "verifier", t: 2 },
		{ id: "lookup", type: "KeyResolution", from: "verifier", to: "issuer", t: 3 },
	];
	const parties: TIntervalNode[] = ["issuer", "holder", "verifier"].map((id) => ({ id, type: "Principal", __t: 0 }));
	const nodes: TIntervalNode[] = [...parties, ...steps.map(({ id, type, t }) => ({ id, type, __t: t })), { id: "loose", type: "Note", __t: 4 }];
	const edges = steps.flatMap(({ id, from, to }) => [
		{ from: id, to: from, predicate: "sentBy" },
		{ from: id, to, predicate: "sentTo" },
	]);
	const model = intervalModel(INTERVAL_LAYOUT.lifelines, { nodes, edges, tasks: [], sectionOf: () => undefined, actorEdges: ACTOR_EDGES, labelOf: (id) => id.toUpperCase() });

	it("gives each actor a lane, in the order of its first involvement, ties by id, headed by its label", () => {
		expect(model.lanes.map(({ id, label }) => [id, label])).toEqual([
			["holder", "HOLDER"],
			["issuer", "ISSUER"],
			["verifier", "VERIFIER"],
		]);
	});

	it("stands each record on the lane of the actor it came from, one row each in the order records were made, and a record without an actor outside the lanes", () => {
		expect(model.lanes.map(({ nodeIds }) => nodeIds)).toEqual([["shown"], ["permit"], ["lookup"]]);
		const lane = (id: string): number | undefined => model.places.get(id)?.y;
		expect(["permit", "shown", "lookup", "loose"].map((id) => model.places.get(id)?.z)).toEqual([0, 1, 2, 3].map((row) => row * LIFELINE_ROW_GAP));
		expect(lane("permit")).toBe(lane("issuer"));
		expect(lane("loose")).toBeLessThan(lane("holder") ?? 0);
	});

	it("draws each actor as a mark spanning the rows of its own records", () => {
		expect(model.places.get("issuer")).toEqual({ y: model.places.get("permit")?.y, z: 0, zExtent: 0 });
	});

	it("draws each message as an arrow from its sender's lane to its recipient's, and not the edge to its own lane", () => {
		expect([...model.edges].sort()).toEqual(steps.map(({ id, to }) => linkKey({ source: id, target: to, predicate: "sentTo" })).sort());
	});

	it("reads the actors, then the records in the order they were made", () => {
		expect(model.order).toEqual(["holder", "issuer", "verifier", "permit", "shown", "lookup", "loose"]);
	});

	it("frames its records with a lane of room on the actor axis and a row on the time axis", () => {
		const ys = [...model.places.values()].map(({ y }) => y);
		expect(model.extent?.halfH).toBe((Math.max(...ys) - Math.min(...ys)) / 2 + LIFELINE_SPACING);
		expect(model.extent?.halfW).toBe((3 * LIFELINE_ROW_GAP) / 2 + GANTT_ROW_H);
	});
});

describe("the records a lane view reads", () => {
	it("carries each node's identity, type and label, and its recorded time where the times hold one", () => {
		const nodes = [
			{ id: "a", type: "Email", displayLabel: "Invoice", properties: { x: 1 } },
			{ id: "b", type: "Principal", properties: {} },
		];
		expect(intervalNodesOf(nodes, new Map([["a", { ms: 5 }]]))).toEqual([
			{ id: "a", type: "Email", displayLabel: "Invoice", __t: 5 },
			{ id: "b", type: "Principal", displayLabel: undefined, __t: undefined },
		]);
	});

	it("names an actor by the noun of its role and its name, by its type where the role lacks a noun, and by its id where the graph lacks it", () => {
		const party = { name: "Coastal Fisheries", type: "Principal", properties: { [HYPERMEDIA_ROLE_REL_KEY]: "issuer" } };
		expect(actorLabelOf("did:a", party, (rel) => (rel === "issuer" ? "Issuer" : undefined))).toBe("Issuer, Coastal Fisheries");
		expect(actorLabelOf("did:a", party, () => undefined)).toBe("Principal, Coastal Fisheries");
		expect(actorLabelOf("did:a", { name: "", type: "Principal" }, () => undefined)).toBe("Principal, did:a");
		expect(actorLabelOf("did:a", undefined, () => undefined)).toBe("did:a");
	});
});
