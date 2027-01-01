/**
 * Valid time through the polymorphic view's own data path: extractTimes is fed snapshot-shaped quads (one property quad per
 * field, exactly what getClusteredQuads delivers) and its output is what toGraphData maps to depth. These assert the
 * user-visible rule: an object places by its OWN time (an email's received time, a file's date) under the valid
 * basis, by generatedAtTime under the indexed basis, and by generatedAtTime as the fallback when a type doesn't declare
 * another field, and that the depth ordering the renderer derives from those times flips between the bases.
 */
import { timelineOf } from "../derivations/interval-model.js";
import { describe, expect, it } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { LinkRelations, Access } from "@haibun/core/lib/domains/resources.js";
import { timeZScale, timeZ } from "../derivations/time-axis.js";
import { DataPipeline, type DataPipelineDeps } from "./data-pipeline.js";

const GENERATED = LinkRelations.GENERATED_AT_TIME.rel;
const NOW = Date.parse("2026-07-06T00:00:00.000Z");
const YEAR_AGO = "2025-07-06T00:00:00.000Z";
const LAST_WEEK = "2026-06-29T00:00:00.000Z";
const TODAY = "2026-07-05T23:00:00.000Z";

/** The catalog rule as the polymorphic view wires it (the catalog controller's getValidTimeField): the declared defaultSort, else generatedAtTime. */
const validTimeFieldFor = (type: string): string => ({ Email: "dateReceived", File: "dateModified" })[type] ?? GENERATED;

const quad = (subject: string, namedGraph: string, predicate: string, object: string): TQuad => ({
	accessLevel: Access.confidential,
	subject,
	namedGraph,
	predicate,
	object,
	timestamp: 0,
});

/** Snapshot-shaped quads: an old email indexed today, a file modified last week indexed today, a note with only its record time. */
const snapshotQuads = (): TQuad[] => [
	quad("e1", "Email", "subject", "an old email, indexed today"),
	quad("e1", "Email", "dateReceived", YEAR_AGO),
	quad("e1", "Email", GENERATED, TODAY),
	quad("f1", "File", "dateModified", LAST_WEEK),
	quad("f1", "File", GENERATED, TODAY),
	quad("c1", "Note", GENERATED, TODAY),
];

const pipelineWith = (basis: "valid" | "indexed", quads: TQuad[] = snapshotQuads()): DataPipeline =>
	new DataPipeline({ quads: () => quads, zBasis: () => basis, validTimeFieldFor } as unknown as DataPipelineDeps);

describe("polymorphic valid-time placement from snapshot quads", () => {
	it("valid basis: each subject's time is its type's declared field (carried as the hover's unit label), with generatedAtTime only as the fallback", () => {
		const times = pipelineWith("valid").extractTimes();
		expect(times.get("e1")).toEqual({ ms: Date.parse(YEAR_AGO), field: "dateReceived" });
		expect(times.get("f1")).toEqual({ ms: Date.parse(LAST_WEEK), field: "dateModified" });
		expect(times.get("c1")).toEqual({ ms: Date.parse(TODAY), field: GENERATED });
	});

	it("indexed basis: every subject keys to generatedAtTime", () => {
		const times = pipelineWith("indexed").extractTimes();
		expect(times.get("e1")).toEqual({ ms: Date.parse(TODAY), field: GENERATED });
		expect(times.get("f1")).toEqual({ ms: Date.parse(TODAY), field: GENERATED });
		expect(times.get("c1")).toEqual({ ms: Date.parse(TODAY), field: GENERATED });
	});

	it("renders the difference: under the valid basis the year-old email is deepest, under the indexed basis everything indexed today is together at the front", () => {
		const depthOf = (basis: "valid" | "indexed"): { e1: number; f1: number; c1: number } => {
			const times = pipelineWith(basis).extractTimes();
			const scale = timeZScale(
				[...times.values()].map((t) => t.ms),
				NOW,
				320,
			);
			const depth = (subject: string): number => {
				const t = times.get(subject);
				if (!t) throw new Error(`${subject} doesn't have a time`);
				return timeZ(t.ms, NOW, scale);
			};
			return { e1: depth("e1"), f1: depth("f1"), c1: depth("c1") };
		};
		const valid = depthOf("valid");
		expect(valid.e1).toBeGreaterThan(valid.f1);
		expect(valid.f1).toBeGreaterThan(valid.c1);
		const indexed = depthOf("indexed");
		expect(indexed.e1).toBe(indexed.c1);
		expect(indexed.f1).toBe(indexed.c1);
	});

	it("a subject missing its declared field on the wire places by its indexed time rather than vanishing from the axis", () => {
		const times = pipelineWith("valid", [quad("e2", "Email", "subject", "no dateReceived arrived"), quad("e2", "Email", GENERATED, TODAY)]).extractTimes();
		expect(times.get("e2")).toEqual({ ms: Date.parse(TODAY), field: GENERATED });
	});
});

/** A mode that leaves each node to the force, at the depth its time gives it. */
const FREE: ReturnType<DataPipelineDeps["mode"]> = {
	placesByRecord: false,
	onLanes: false,
	model: () => undefined,
	placeOf: () => undefined,
	depthOf: (_id, recorded) => recorded,
	pinOf: (place, dropped) => dropped ?? place,
	seedsGroups: true,
};

/** The deps toGraphData reads, with one node and without a layout of its own; each case states the pins under test. */
const placementDeps = (over: Partial<DataPipelineDeps>): DataPipelineDeps =>
	({
		mode: () => FREE,
		flatten: () => false,
		grouped: () => false,
		groupBy: () => "type",
		quads: () => [],
		visibleQuads: () => [],
		hiddenGraphs: () => [],
		visibleModel: () => ({ nodes: [{ id: "n1", type: "Note" }], edges: [] }) as unknown as ReturnType<DataPipelineDeps["visibleModel"]>,
		welcomes: () => true,
		timeCursor: () => null,
		zBasis: () => "valid",
		relationOf: (predicate) => predicate,
		validTimeFieldFor,
		groupAnchors: () => new Map(),
		groupSizes: () => new Map(),
		actorEdges: () => ({ from: new Set(), to: new Set() }),
		actorLabel: (id) => id,
		marksResized: () => undefined,
		userPinXY: () => undefined,
		startNewcomerPop: () => undefined,
		taskStates: () => new Map(),
		sectionAxis: () => undefined,
		groupNames: () => new Map(),
		containerRels: () => [],
		...over,
	}) as DataPipelineDeps;

describe("the depth a graph arriving in pieces places its nodes at", () => {
	const twoEmails = (): TQuad[] => [
		quad("e1", "Email", "dateReceived", YEAR_AGO),
		quad("e1", "Email", GENERATED, TODAY),
		quad("e2", "Email", "dateReceived", TODAY),
		quad("e2", "Email", GENERATED, TODAY),
	];

	/** A graph that grows between builds, the way a stream delivers one: the deps read what has arrived so far. */
	const growing = (): { pipeline: DataPipeline; arrive(quads: TQuad[], subjects: string[]): void } => {
		let held: TQuad[] = [];
		let subjects: string[] = [];
		const pipeline = new DataPipeline(
			placementDeps({
				quads: () => held,
				visibleModel: () => ({ nodes: subjects.map((id) => ({ id, type: "Email" })), edges: [] }) as unknown as ReturnType<DataPipelineDeps["visibleModel"]>,
			}),
		);
		return { pipeline, arrive: (quads, ids) => ((held = quads), (subjects = ids)) };
	};

	it("spreads them once the times spread, rather than holding the flat scale the first arrival gave it", () => {
		// The first build sees one email, so every age is that one age and the scale it derives places everything at one
		// depth. The rest arrives on the stream; a held flat scale would leave the whole reading on that plane.
		const { pipeline, arrive } = growing();
		arrive(twoEmails().slice(0, 2), ["e1"]);
		expect(
			pipeline.toGraphData(false).nodes.map((n) => n.z),
			"one node, one age: z isn't spread",
		).toEqual([0]);
		arrive(twoEmails(), ["e1", "e2"]);
		const z = pipeline.toGraphData(false).nodes.map((n) => n.z as number);
		expect(itemAt(z, 0) > itemAt(z, 1), `the older email is deeper than the newer one, at ${z.join(" and ")}`).toBe(true);
	});

	it("keeps a scale that already spreads them, so a node that has settled is not moved by what arrives next", () => {
		const { pipeline, arrive } = growing();
		arrive(twoEmails(), ["e1", "e2"]);
		const first = pipeline.toGraphData(false).nodes.map((n) => n.z as number);
		arrive([...twoEmails(), quad("e3", "Email", "dateReceived", LAST_WEEK), quad("e3", "Email", GENERATED, TODAY)], ["e1", "e2", "e3"]);
		const later = pipeline.toGraphData(false).nodes.map((n) => n.z as number);
		expect(later.slice(0, 2), "the two already placed stay where they were").toEqual(first);
	});
});

describe("where a node the user dropped is placed", () => {
	it("keeps the dropped position, so a drag is accepted rather than undone by the next repaint", () => {
		const pipeline = new DataPipeline(placementDeps({ userPinXY: () => ({ x: 40, y: -25 }) }));
		const { nodes } = pipeline.toGraphData(false);
		expect({ x: itemAt(nodes, 0).x, y: itemAt(nodes, 0).y, fx: itemAt(nodes, 0).fx }).toEqual({ x: 40, y: -25, fx: 40 });
	});

	it("keeps it in a view that has its own layout too: a placement by hand outranks the lane the view would give it", () => {
		const pipeline = new DataPipeline(placementDeps({ mode: () => ({ ...FREE, placeOf: () => ({ x: 300, y: 300 }) }), userPinXY: () => ({ x: 40, y: -25 }) }));
		const { nodes } = pipeline.toGraphData(false);
		expect({ x: itemAt(nodes, 0).x, y: itemAt(nodes, 0).y }).toEqual({ x: 40, y: -25 });
	});

	it("leaves every other node to the view's own layout", () => {
		const pipeline = new DataPipeline(placementDeps({ mode: () => ({ ...FREE, placeOf: () => ({ x: 300, y: 300 }) }) }));
		const { nodes } = pipeline.toGraphData(false);
		expect({ x: itemAt(nodes, 0).x, y: itemAt(nodes, 0).y }).toEqual({ x: 300, y: 300 });
	});
});

describe("what counts as a change of the model where a mode places each node by its record", () => {
	const hashAt = (mode: Partial<ReturnType<DataPipelineDeps["mode"]>>): number => {
		const pipeline = new DataPipeline(placementDeps({ mode: () => ({ ...FREE, ...mode }) }));
		const { nodes, links } = pipeline.toGraphData(false);
		return pipeline.hashCurrentModel(nodes, links);
	};
	const placed = (x: number, y: number) => ({ placeOf: () => ({ x, y, z: 0 }) });

	it("is a record's move along any axis, as to another lane at the same time, and never a move the layout makes", () => {
		expect(hashAt({ placesByRecord: true, ...placed(0, 40) })).not.toBe(hashAt({ placesByRecord: true, ...placed(0, 0) }));
		expect(hashAt(placed(0, 40))).toBe(hashAt(placed(0, 0)));
	});
});

describe("a calendar's lanes grouped by an edge to a record the view doesn't draw", () => {
	it("heads the lane with the name read of that record", () => {
		const WORKER = "did:key:zWorker";
		const pipeline = new DataPipeline(
			placementDeps({
				mode: () => ({ ...FREE, placesByRecord: true, model: timelineOf }),
				sectionAxis: () => "agent",
				groupNames: () => new Map([[WORKER, "local/1"]]),
				visibleModel: () => ({ nodes: [{ id: "n1", type: "Action", properties: { agent: WORKER } }], edges: [] }) as unknown as ReturnType<DataPipelineDeps["visibleModel"]>,
				quads: () => [quad("n1", "Action", LinkRelations.STARTED_AT_TIME.rel, TODAY)],
				visibleQuads: () => [quad("n1", "Action", LinkRelations.STARTED_AT_TIME.rel, TODAY)],
			}),
		);
		pipeline.toGraphData(false);
		expect(pipeline.intervals?.ruler?.sections.map(({ title }) => title)).toEqual(["local/1"]);
	});
});
