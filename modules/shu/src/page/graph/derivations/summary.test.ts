/**
 * A graph states itself to a reader who is not looking at it. The scene orders the statements, since it holds the node
 * the reader is on; how many of them travel, and how many a window holds, follow from later steps, which keep what
 * arrives first.
 */
import { describe, expect, it } from "vitest";
import { latestStep, readsEveryStatement, statedAboutFirst, statedCountParts, statedCounts, statedDrawing, visibleGraphLd } from "./summary.js";
import { LACKS_WEBGL2, type TDrawing } from "../domains/drawing.js";
import { accessScope } from "../../derivations/access.js";
import { SEQ_PATH_LABEL, Access } from "@haibun/core/lib/domains/resources.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import { RPC_METHOD } from "../../../domains/elements.js";

const subjectAt = (at: number) => `note-${at}@bakery.test`;
const stated = (subject: string, object: string) => ({ subject, predicate: "inReplyTo", object, namedGraph: "Email" });
const drew = (count: number) => Array.from({ length: count }, (_, at) => stated(subjectAt(at), subjectAt(at + 1)));

describe("the order a graph states itself in", () => {
	it("states what the reader is on first, whether the graph names it as the subject or as the object", () => {
		const on = "read-me@bakery.test";
		const drawn = [stated(subjectAt(0), subjectAt(1)), stated(on, subjectAt(2)), stated(subjectAt(3), on)];
		expect(statedAboutFirst(drawn, on)).toEqual([drawn[1], drawn[2], drawn[0]]);
	});

	it("keeps the order the view drew, for a reader who isn't on a node, and every statement either way", () => {
		const drawn = drew(50);
		expect(statedAboutFirst(drawn, null)).toEqual(drawn);
		expect(statedAboutFirst(drawn, "read-me@bakery.test"), "a node the graph does not state leaves the order as it was").toEqual(drawn);
	});
});

describe("the call that reads every statement", () => {
	it("is a read of the graph as the view read it, so a reader carrying part of it asks for the rest", () => {
		expect(readsEveryStatement({ perTypeLimit: 100, accessLevel: "all", window: undefined })).toEqual({
			method: RPC_METHOD.CLUSTERED_QUADS,
			params: { perTypeLimit: 100 },
			summary: "every statement this graph draws",
			asks: "read",
		});
	});

	it("selects the records stored at the level the view states", () => {
		expect(readsEveryStatement({ perTypeLimit: 100, accessLevel: Access.unrestricted, window: undefined })).toEqual({
			method: RPC_METHOD.CLUSTERED_QUADS,
			params: { perTypeLimit: 100, selection: { accessLevel: Access.unrestricted } },
			summary: "every statement this graph draws",
			asks: "read",
		});
	});
});

describe("the visible graph as JSON-LD", () => {
	it("states the statements of each graph the view shows, the counts drawn, and each type's held and drawn records", () => {
		const cluster = (type: string, totalCount: number, sampledCount: number): TCluster => ({
			type,
			totalCount,
			sampledCount,
			omittedCount: totalCount - sampledCount,
			sampledSubjects: [],
			displayLabels: {},
		});
		const quad = (subject: string, namedGraph: string): TQuad => ({ accessLevel: Access.confidential, subject, predicate: "name", object: subject, namedGraph, timestamp: 0 });
		const ld = visibleGraphLd(
			{ nodes: 2, edges: 1 },
			{ visibleQuads: [quad("m-1", "Email"), quad("p-1", "Person")], hiddenGraphs: ["Person"], clusters: [cluster("Email", 5, 1), cluster("Person", 3, 1)] },
		);
		expect(ld).toMatchObject({ nodeCount: 2, edgeCount: 1, totalItems: 1, items: [{ subject: "m-1", namedGraph: "Email" }] });
		expect(ld.typesHeld, "a hidden type still holds its records").toEqual([
			{ type: "Email", held: 5, drawn: 1 },
			{ type: "Person", held: 3, drawn: 0 },
		]);
	});
});

describe("the latest step the graph shows", () => {
	const step = (subject: string, timestamp: number) => ({
		accessLevel: Access.confidential,
		subject,
		predicate: "stepText",
		object: subject,
		namedGraph: SEQ_PATH_LABEL,
		timestamp,
	});
	const steps = (sampledSubjects: string[], displayLabels: Record<string, string>): TCluster => ({
		type: SEQ_PATH_LABEL,
		totalCount: sampledSubjects.length,
		sampledCount: sampledSubjects.length,
		omittedCount: 0,
		sampledSubjects,
		displayLabels,
	});
	it("states the label of the latest step the sample holds", () => {
		expect(latestStep([steps(["s1", "s2"], { s1: "first", s2: "second" })], [step("s1", 1), step("s2", 2)])).toEqual({ label: "second" });
	});
	it("reads only the step type's quads, so another type's quad about a step's subject doesn't make it the latest", () => {
		const later = { accessLevel: Access.confidential, subject: "s1", predicate: "result", object: "passed", namedGraph: "Assertion", timestamp: 9 };
		expect(latestStep([steps(["s1", "s2"], { s1: "first", s2: "second" })], [step("s1", 1), step("s2", 2), later])).toEqual({ label: "second" });
	});
	it("refuses a sampled step whose label the read doesn't hold, naming the step, so the view offers to read the sample again", () => {
		expect(latestStep([steps(["s1"], {})], [step("s1", 1)])).toEqual({
			refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: SEQ_PATH_LABEL, id: "s1" }, holder: "the labelled sample" },
		});
	});
	it("states no step where the sample holds none", () => {
		expect(latestStep([], [])).toEqual({ label: null });
	});
});

describe("what the status line states of what the graph shows", () => {
	const counts = { nodes: 4, references: 0, edges: 3, relTypes: 2, asGroups: 0, omitted: { total: 0, saturated: false }, pruned: 0 };

	it("states the nodes without the references among them, so the count is the records the store holds", () => {
		expect(statedCounts(counts, false, accessScope([]))).toBe("4 nodes · 3 edges (2 types)");
		expect(statedCounts({ ...counts, references: 1 }, false, accessScope([]))).toBe("4 nodes · 1 reference · 3 edges (2 types)");
		expect(statedCounts({ ...counts, references: 2 }, false, accessScope([]))).toContain("2 references");
	});

	it("states how many edges the group boxes draw, after the edges they are among", () => {
		expect(statedCounts({ ...counts, asGroups: 2 }, false, accessScope([]))).toBe("4 nodes · 3 edges (2 types) · 2 drawn as groups");
	});

	it("states what the graph omits before its nodes", () => {
		expect(statedCountParts({ ...counts, omitted: { total: 3, saturated: false } }, false, accessScope([]))).toEqual({
			omitted: "3 records omitted",
			lead: "4 nodes",
			rest: ["3 edges (2 types)"],
		});
		expect(statedCountParts(counts, false, accessScope([]))).toEqual({ lead: "4 nodes", rest: ["3 edges (2 types)"] });
	});

	it("states the pruned nodes only where prune is set", () => {
		expect(statedCounts({ ...counts, pruned: 5 }, true, accessScope([]))).toContain("5 pruned");
		expect(statedCounts({ ...counts, pruned: 5 }, false, accessScope([]))).not.toContain("pruned");
	});
});

describe("what the status line states of the graph's drawing", () => {
	const empty = { nodes: 0, references: 0, edges: 0, relTypes: 0, asGroups: 0, omitted: { total: 0, saturated: false }, pruned: 0 };
	const undrawn: TDrawing = { draws: false, lacks: LACKS_WEBGL2 };

	it("states the counts of an empty graph, which is what a graph the browser never drew must not read as", () => {
		expect(statedDrawing({ draws: true }, empty, false, accessScope([]))).toBe("0 nodes · 0 edges (0 types)");
		expect(statedDrawing({ draws: true }, { ...empty, nodes: 7 }, false, accessScope([]))).toContain("7 nodes");
	});

	it("states what the browser lacks where it hands the renderer no adapter, and counts no nodes", () => {
		expect(statedDrawing(undrawn, empty, false, accessScope([]))).toBe("the browser gives this graph no WebGL2 adapter, so the graph can't be shown");
		expect(statedDrawing(undrawn, null, false, accessScope([])), "the reading holds no count of a drawing the view never got").not.toMatch(/\d+ nodes/);
	});

	it("states nothing of a drawing the scene hasn't counted yet", () => {
		expect(statedDrawing({ draws: true }, null, false, accessScope([]))).toBe("");
	});
});
