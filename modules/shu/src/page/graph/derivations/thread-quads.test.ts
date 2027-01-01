import { describe, expect, it } from "vitest";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { Access, NOTE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { REFERENCE_MARK } from "@haibun/core/lib/records/domains/unit.js";
import { buildGraphModelFromQuads } from "../../../derivations/graph-model.js";
import { isReference } from "./node-presenters.js";
import { subjectValidTimes } from "./time-axis.js";
import { threadQuads } from "./thread-quads.js";

const GENERATED = LinkRelations.GENERATED_AT_TIME.rel;
const PUBLISHED = "published";
const idOf = (v: Record<string, unknown>): string => String(v.id);
const [FIRST, REPLY, UNHELD] = [
	{ id: "n1", name: "a note", accessLevel: Access.unrestricted, [GENERATED]: "2026-11-28T11:20:00.000Z" },
	{
		id: "n2",
		name: "its reply",
		accessLevel: Access.unrestricted,
		[GENERATED]: "2026-11-28T11:25:00.000Z",
		[PUBLISHED]: "2026-11-28T11:21:00.000Z",
		_edges: [{ type: "inReplyTo", targetId: "n1" }],
	},
	{ id: "n3", accessLevel: Access.unrestricted, [REFERENCE_MARK]: true, _edges: [{ type: "inReplyTo", targetId: "n2" }] },
];
const quads = threadQuads([FIRST, REPLY, UNHELD], { idOf, typeOf: new Map([FIRST, REPLY, UNHELD].map((v) => [v.id, NOTE_LABEL])), titleOf: (v) => String(v.name ?? v.id) }, 7);

describe("a thread's records as the quads its graph draws", () => {
	it("carries each record's time, which the graph reads by the field its type declares, else by when it was written", () => {
		const declared = subjectValidTimes(quads, () => PUBLISHED, GENERATED);
		expect(declared.get("n1")).toEqual({ ms: Date.parse(FIRST[GENERATED]), field: GENERATED });
		expect(declared.get("n2")).toEqual({ ms: Date.parse(String(REPLY[PUBLISHED])), field: PUBLISHED });
	});

	it("draws a record the reader's read returned as a reference as one, with no time of its own", () => {
		const nodes = new Map(buildGraphModelFromQuads(quads).nodes.map((node) => [node.id, node]));
		expect([...nodes.values()].map(isReference)).toEqual([false, false, true]);
		expect(subjectValidTimes(quads, () => PUBLISHED, GENERATED).has("n3")).toBe(false);
	});

	it("titles each record, and draws each edge between two records of the thread", () => {
		expect(quads.filter(({ predicate }) => predicate === LinkRelations.NAME.rel).map(({ subject, object }) => [subject, object])).toEqual([
			["n1", "a note"],
			["n2", "its reply"],
			["n3", "n3"],
		]);
		expect(quads.filter(({ objectType }) => objectType !== undefined).map(({ subject, object }) => [subject, object])).toEqual([
			["n2", "n1"],
			["n3", "n2"],
		]);
	});
});
