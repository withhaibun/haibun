import { describe, expect, it } from "vitest";
import { HYPERMEDIA_ROLE_REL_KEY } from "../../../domains/graph-model.js";
import type { TLaneSection } from "../domains/graph-scene.js";
import { linkKey } from "./model-hash.js";
import { DAY_MS as DAY } from "@haibun/core/lib/actuality/domains/record-time.js";
import type { TScheduleFields } from "@haibun/core/lib/domains/schedule.js";
import type { TGanttTask } from "./gantt-model.js";
import { ganttScale, timeToGanttX, GANTT_DAY_W, FRAME_ROWS, GANTT_ROW_H, GANTT_RULER_LABEL_Y, GANTT_SECTION_GAP, GANTT_SECTION_REACH } from "./gantt-layout.js";
import {
	CALENDAR_MOST_REPEATS,
	CALENDAR_MOST_WEEKS,
	CALENDAR_OPEN_WEEKS,
	actorLabelOf,
	barsExtentOf,
	calendarOf,
	lifelinesOf,
	timelineOf,
	intervalNodesOf,
	laneExtent,
	LIFELINE_ROW_GAP,
	LIFELINE_SPACING,
	type TIntervalEdge,
	type TIntervalInput,
	type TIntervalNode,
} from "./interval-model.js";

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
/** The input of a timeline of `tasks`, which draws them and the records `others` name, each in the section `sections` gives it. */
const timelineInput = (tasks: TGanttTask[], others: string[] = [], sections: Record<string, TLaneSection> = {}, edges: TIntervalEdge[] = []): TIntervalInput => ({
	nodes: [...tasks.map(({ id }) => ({ id, type: "Action" })), ...others.map((id) => ({ id, type: "Note" }))],
	edges,
	tasks: () => tasks,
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
		expect(barsExtentOf([{ y: 0, z: 10, zExtent: 20 }])).toEqual({ cy: (top - GANTT_ROW_H) / 2, cz: 10, halfH: (top + GANTT_ROW_H) / 2, halfW: 10 });
	});

	it("frames the ruler and the top rows of a calendar that holds more, as a window a reader pans down", () => {
		const rows = Array.from({ length: 100 }, (_, i) => ({ y: -i * GANTT_ROW_H, z: 0, zExtent: 20 }));
		const top = GANTT_RULER_LABEL_Y + GANTT_ROW_H / 2;
		const half = (FRAME_ROWS * GANTT_ROW_H) / 2;
		expect(barsExtentOf(rows)).toEqual({ cy: top - half, cz: 0, halfH: half, halfW: 10, window: true });
	});
});

describe("a timeline", () => {
	it("places nothing where it draws no task", () => {
		const model = timelineOf(timelineInput([], ["a"]));
		expect([model.places.size, model.ruler, model.scale, model.extent]).toEqual([0, null, undefined, null]);
	});

	it("lays its tasks on one shared scale: a lane each by start, from the top down, each bar centred on its span and as long as it", () => {
		const model = timelineOf(
			timelineInput([task("t2", day("2026-06-04"), day("2026-06-08")), task("t1", day("2026-06-01"), day("2026-06-03")), task("t3", day("2026-06-10"), day("2026-06-11"))]),
		);
		const scale = model.scale ?? ganttScale(0, 1);
		expect(scale).toEqual(ganttScale(day("2026-06-01"), day("2026-06-11")));
		expect(["t1", "t2", "t3"].map((id) => model.places.get(id)?.y)).toEqual([0, -GANTT_ROW_H, -2 * GANTT_ROW_H]);
		expect(model.places.get("t1")?.z).toBeCloseTo(timeToGanttX((day("2026-06-01") + day("2026-06-03")) / 2, scale));
		expect(["t1", "t2", "t3"].map((id) => model.places.get(id)?.zExtent)).toEqual([2 * GANTT_DAY_W, 4 * GANTT_DAY_W, GANTT_DAY_W]);
		expect(model.order).toEqual(["t1", "t2", "t3"]);
	});

	it("draws a ruler above the first lane, spanning the scale with its ticks", () => {
		const { ruler } = timelineOf(timelineInput([task("t1", day("2026-06-01"), day("2026-06-05")), task("t2", day("2026-06-05"), day("2026-06-09"))]));
		expect(ruler?.baseY).toBe(GANTT_ROW_H);
		expect(ruler?.zMin).toBeCloseTo(-4 * GANTT_DAY_W);
		expect(ruler?.zMax).toBeCloseTo(4 * GANTT_DAY_W);
		expect(ruler?.ticks.length ?? 0).toBeGreaterThan(0);
	});

	it("groups its lanes by section, in the order of each section's first start, under a heading titled by its record", () => {
		const of = (section: string): TLaneSection => ({ id: section, title: `the ${section}` });
		const sections = { b1: of("b"), a1: of("a"), b2: of("b"), a2: of("a") };
		const model = timelineOf(
			timelineInput(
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
		const model = timelineOf(timelineInput([task("task", day("2026-06-01"), day("2026-06-02"))], ["person", "note"], sections));
		const tasks = -GANTT_SECTION_GAP;
		const people = tasks - GANTT_ROW_H - GANTT_SECTION_GAP;
		expect(["task", "note", "person"].map((id) => model.places.get(id)?.y)).toEqual([tasks, tasks - GANTT_ROW_H, people]);
		expect(model.places.get("person")).toEqual({ y: people, z: model.ruler?.zMin });
	});

	it("names the records that start its span, the ones that end it, and the ones no record dates", () => {
		const model = timelineOf(timelineInput([task("a", 0, DAY), task("b", 0, 3 * DAY, { dated: false }), task("c", 2 * DAY, 3 * DAY)]));
		// A record without a date is placed where the dated records start the calendar, so it isn't a record the first day is read from.
		expect({ first: model.first, last: model.last, undated: model.undated }).toEqual({ first: ["a"], last: ["b", "c"], undated: ["b"] });
		expect(timelineOf(timelineInput([task("b", 0, 3 * DAY, { dated: false })])).first).toEqual(["b"]);
	});

	it("draws an edge only for an order relation between two of its tasks", () => {
		const requires = { from: "mix", to: "mill", predicate: "requires" };
		const cites = { from: "mix", to: "mill", predicate: "cites" };
		const toNote = { from: "mix", to: "note", predicate: "requires" };
		const model = timelineOf(timelineInput([task("mill", 0, DAY), task("mix", DAY, 2 * DAY, { prerequisites: ["mill"] })], ["note"], {}, [requires, cites, toNote]));
		expect([...model.edges]).toEqual([linkKey({ source: "mix", target: "mill", predicate: "requires" })]);
	});
});

describe("a calendar of events that repeat", () => {
	const HOUR = 3_600_000;
	const WEEK = 7 * DAY;
	const weekly = (id: string, start: string, schedule: Partial<TScheduleFields> = {}): TGanttTask =>
		task(id, Date.parse(start), Date.parse(start) + HOUR, { repeats: { startDate: start, schedule: { repeatFrequency: "P1W", ...schedule } } });
	const drawn = (tasks: TGanttTask[]) => calendarOf(timelineInput(tasks));
	const START = "2026-12-16T09:00:00Z";
	const weeksFrom = (first: string, count: number) => Array.from({ length: count }, (_, at) => new Date(day(first) + at * WEEK).toISOString().slice(0, 10));

	it("draws an event on each day it repeats until its count, in the row of its week, as one record", () => {
		const { places, ruler, order } = drawn([weekly("standup", START, { repeatCount: 3 })]);
		expect(ruler?.rows.map(({ label }) => label)).toEqual(weeksFrom("2026-12-14", 3));
		expect([order, places.size]).toEqual([["standup"], 1]);
		const { y, zExtent, repeats } = places.get("standup") ?? {};
		expect(repeats, "each week's bar stands on its own row, at the same time of its week").toEqual(
			ruler?.rows.slice(1).map((row) => ({ dy: row.y - (y ?? Number.NaN), dz: 0, zExtent })),
		);
	});

	it("draws an event without an end through the last week another record reaches, and for the open weeks at least", () => {
		expect(drawn([weekly("standup", START)]).ruler?.rows).toHaveLength(CALENDAR_OPEN_WEEKS);
		const later = task("review", day("2027-02-10"), day("2027-02-11"));
		expect(drawn([weekly("standup", START), later]).ruler?.rows.map(({ label }) => label)).toEqual(weeksFrom("2026-12-14", 9));
	});

	it("draws a year of an event's repeats at most, and stands a repeat beside another record of its time", () => {
		const { ruler } = drawn([weekly("standup", START, { endDate: "2036-12-16" })]);
		expect(ruler?.rows).toHaveLength(CALENDAR_MOST_WEEKS);
		const { places } = drawn([weekly("standup", START, { repeatCount: 2 }), task("review", Date.parse("2026-12-23T09:00:00Z"), Date.parse("2026-12-23T10:00:00Z"))]);
		const standup = places.get("standup");
		const again = (standup?.y ?? Number.NaN) + (standup?.repeats?.[0]?.dy ?? Number.NaN);
		expect(Math.abs(again - (places.get("review")?.y ?? Number.NaN))).toBe(GANTT_ROW_H);
	});

	it("draws a bounded number of repeats whatever the number of events, every one before the time it states and none from then on", () => {
		const daily = (id: string, hour: number): TGanttTask => {
			const start = new Date(Date.parse(START) + hour * HOUR).toISOString().replace(".000", "");
			return task(id, Date.parse(start), Date.parse(start) + HOUR, { repeats: { startDate: start, schedule: { repeatFrequency: "P1D", endDate: "2036-12-16" } } });
		};
		const events = Array.from({ length: 100 }, (_, at) => daily(`event-${at}`, at % 10));
		const { places, repeatsUntil } = drawn(events);
		const repeats = [...places.values()].flatMap((place) => place.repeats ?? []);
		expect(repeats.length).toBeLessThanOrEqual(CALENDAR_MOST_REPEATS);
		// Ten events start at each of ten hours of a day, so each day holds a hundred repeats.
		const days = CALENDAR_MOST_REPEATS / events.length;
		expect([repeats.length, places.size]).toEqual([CALENDAR_MOST_REPEATS, events.length]);
		expect(repeatsUntil?.time).toBe(Date.parse(START) + (days + 1) * DAY);
		expect(new Set(repeatsUntil?.ids)).toEqual(new Set(events.map(({ id }) => id)));
		expect(drawn([weekly("standup", START, { repeatCount: 3 })]).repeatsUntil, "a calendar that draws every repeat states nothing").toBeUndefined();
	});

	it("bounds the repeats of one event that repeats each minute", () => {
		const start = Date.parse(START);
		const { places, repeatsUntil } = drawn([weekly("beat", START, { repeatFrequency: "PT1M" })]);
		expect([places.get("beat")?.repeats?.length, repeatsUntil]).toEqual([CALENDAR_MOST_REPEATS, { time: start + (CALENDAR_MOST_REPEATS + 1) * 60_000, ids: ["beat"] }]);
	});
});

describe("a calendar", () => {
	const drawn = (tasks: TGanttTask[], others: string[] = []) => calendarOf(timelineInput(tasks, others));
	/** The z of `ms` on the week that starts on Monday 2026-12-14, a day `GANTT_DAY_W` wide and the week centred on the origin. */
	const zOn = (ms: number): number => ((ms - day("2026-12-14")) / DAY - 3.5) * GANTT_DAY_W;

	it("places nothing where it draws no task", () => {
		const model = drawn([], ["a"]);
		expect([model.places.size, model.ruler, model.extent]).toEqual([0, null, null]);
	});

	it("draws a row for each week that holds a start, dated by its Monday, under a column for each day of the week", () => {
		const model = drawn([task("standup", day("2026-12-16") + 9 * 3_600_000, day("2026-12-16") + 10 * 3_600_000), task("review", day("2026-12-29"), day("2026-12-30"))]);
		expect(model.ruler?.rows).toEqual([
			{ y: 0, label: "2026-12-14" },
			{ y: -2 * GANTT_ROW_H, label: "2026-12-28" },
		]);
		expect(model.ruler?.ticks.map(({ label, z }) => [label, z])).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((label, i) => [label, (i - 3.5) * GANTT_DAY_W]));
		expect([model.ruler?.zMin, model.ruler?.zMax]).toEqual([-3.5 * GANTT_DAY_W, 3.5 * GANTT_DAY_W]);
		const standup = model.places.get("standup");
		expect(standup?.y).toBe(0);
		expect(standup?.z).toBeCloseTo(zOn(day("2026-12-16") + 9.5 * 3_600_000));
		expect(standup?.zExtent).toBeCloseTo(GANTT_DAY_W / 24);
		expect(model.places.get("review")).toEqual({ y: -2 * GANTT_ROW_H, z: -2 * GANTT_DAY_W, zExtent: GANTT_DAY_W });
		expect([model.order, model.edges.size, model.spans.get("review")]).toEqual([["standup", "review"], 0, { start: day("2026-12-29"), end: day("2026-12-30"), dated: true }]);
	});

	it("stands the tasks whose bars overlap on lanes of their own in their week's row, each on the first lane free at its start", () => {
		const model = drawn([task("a", day("2026-12-14"), day("2026-12-16")), task("b", day("2026-12-15"), day("2026-12-16")), task("c", day("2026-12-16"), day("2026-12-17"))]);
		expect(["a", "b", "c"].map((id) => model.places.get(id)?.y)).toEqual([0, -GANTT_ROW_H, 0]);
		expect(model.ruler?.rows).toEqual([{ y: 0, label: "2026-12-14" }]);
	});

	it("stands a task on a lane of its own where its start falls under the label of the bar before it", () => {
		const hour = 3_600_000;
		const model = drawn([task("a long name for a short task", day("2026-12-14"), day("2026-12-14") + hour), task("b", day("2026-12-14") + 2 * hour, day("2026-12-14") + 3 * hour)]);
		expect(["a long name for a short task", "b"].map((id) => model.places.get(id)?.y)).toEqual([0, -GANTT_ROW_H]);
	});

	it("frames each row's whole week and the label before it", () => {
		const { extent } = drawn([task("a", day("2026-12-16"), day("2026-12-17"))]);
		expect([extent?.cz, extent?.halfW]).toEqual([-GANTT_DAY_W / 2, 4 * GANTT_DAY_W]);
	});

	it("draws a task that runs past its week's end to the week's end, and its span states the whole", () => {
		const model = drawn([task("trip", day("2026-12-19"), day("2026-12-23"))]);
		expect(model.places.get("trip")).toEqual({ y: 0, z: zOn(day("2026-12-20")), zExtent: 2 * GANTT_DAY_W });
		expect(model.spans.get("trip")).toEqual({ start: day("2026-12-19"), end: day("2026-12-23"), dated: true });
	});

	it("places a record without a span on a lane of its own after the last week, at the week's start", () => {
		const model = drawn([task("a", day("2026-12-14"), day("2026-12-15"))], ["note", "person"]);
		expect(["note", "person"].map((id) => model.places.get(id))).toEqual([
			{ y: -2 * GANTT_ROW_H, z: -3.5 * GANTT_DAY_W },
			{ y: -3 * GANTT_ROW_H, z: -3.5 * GANTT_DAY_W },
		]);
		expect(model.order).toEqual(["a", "note", "person"]);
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
	const model = lifelinesOf({ nodes, edges, tasks: () => [], sectionOf: () => undefined, actorEdges: ACTOR_EDGES, labelOf: (id) => id.toUpperCase() });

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

	it("opens on its first rows, and on the first of the lanes they read, a window a reader pans where it holds more", () => {
		const extentOf = (count: number, actors: number) => {
			const people = Array.from({ length: actors }, (_, i): TIntervalNode => ({ id: `person-${i}`, type: "Principal", __t: i - actors }));
			const mails = Array.from({ length: count }, (_, i) => ({ id: `mail-${i}`, from: `person-${i % actors}`, to: `person-${(i + 1) % actors}` }));
			return lifelinesOf({
				nodes: [...people, ...mails.map(({ id }, i) => ({ id, type: "Email", __t: i + 1 }))],
				edges: mails.flatMap(({ id, from, to }) => [
					{ from: id, to: from, predicate: "sentBy" },
					{ from: id, to, predicate: "sentTo" },
				]),
				tasks: () => [],
				sectionOf: () => undefined,
				actorEdges: ACTOR_EDGES,
				labelOf: () => "",
			}).extent;
		};
		const whole = extentOf(FRAME_ROWS + 1, 3);
		expect(whole?.window).toBeUndefined();
		expect(extentOf(30_000, 3)).toEqual({ ...whole, window: true });
		const wide = extentOf(30_000, 500);
		expect([wide?.window, wide?.halfW, (wide?.halfH ?? 0) <= (FRAME_ROWS * LIFELINE_SPACING) / 2 + LIFELINE_SPACING]).toEqual([true, whole?.halfW, true]);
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
