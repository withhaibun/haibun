import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { describe, expect, it } from "vitest";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { subjectKey } from "@haibun/core/lib/quad-types.js";
import { neighbourhoodOf } from "./neighbourhood.js";

const idOf = (v: Record<string, unknown>): string => (typeof v.id === "string" ? v.id : "");

describe("a record's neighbourhood", () => {
	it("brings the record, each neighbour either way as a node, the edges between them, and pins every record it names", () => {
		const individual = {
			vertex: { id: "e1", subject: "Invoice", accessLevel: Access.confidential },
			edges: [
				{ type: "sender", direction: "out" as const, target: { "@type": "Principal", id: "p1", name: "Vid", accessLevel: Access.unrestricted } },
				{ type: "replyTo", direction: "in" as const, target: { "@type": "Email", id: "e0", accessLevel: Access.confidential } },
			],
			incomingCount: { total: 1, saturated: false },
			stale: { invalidation: null },
			corrected: { correction: null },
			modelDerived: { verdict: VERDICT.refuted },
			taskStates: { tasks: [] },
		};
		const incoming = {
			edges: [{ type: "about", direction: "in" as const, target: { "@type": "Note", id: "n1", body: "aside", accessLevel: Access.confidential } }],
			saturated: false,
		};
		const { quads, pinned, types } = neighbourhoodOf("Email", "e1", individual, incoming, idOf, 7);
		expect(quads).toEqual([
			{ subject: "e1", predicate: "subject", object: "Invoice", namedGraph: "Email", accessLevel: Access.confidential, timestamp: 7 },
			{ subject: "e1", predicate: "accessLevel", object: Access.confidential, namedGraph: "Email", accessLevel: Access.confidential, timestamp: 7 },
			{ subject: "e1", predicate: "sender", object: "p1", namedGraph: "Email", objectType: "Principal", accessLevel: Access.confidential, timestamp: 7 },
			{ subject: "p1", predicate: "name", object: "Vid", namedGraph: "Principal", accessLevel: Access.unrestricted, timestamp: 7 },
			{ subject: "p1", predicate: "accessLevel", object: Access.unrestricted, namedGraph: "Principal", accessLevel: Access.unrestricted, timestamp: 7 },
			{ subject: "n1", predicate: "about", object: "e1", namedGraph: "Note", objectType: "Email", accessLevel: Access.confidential, timestamp: 7 },
			{ subject: "n1", predicate: "body", object: "aside", namedGraph: "Note", accessLevel: Access.confidential, timestamp: 7 },
			{ subject: "n1", predicate: "accessLevel", object: Access.confidential, namedGraph: "Note", accessLevel: Access.confidential, timestamp: 7 },
		]);
		expect([...pinned]).toEqual([...new Set(quads.map(subjectKey))]);
		expect([...types]).toEqual(["Email", "Principal", "Note"]);
	});

	it("skips an edge whose record lacks a type or an id", () => {
		const individual = {
			vertex: { id: "e1" },
			edges: [{ type: "sender", direction: "out" as const, target: { id: "p1" } }],
			incomingCount: { total: 0, saturated: false },
			stale: { invalidation: null },
			corrected: { correction: null },
			modelDerived: { verdict: VERDICT.refuted },
			taskStates: { tasks: [] },
		};
		expect(neighbourhoodOf("Email", "e1", individual, { edges: [] }, idOf, 7).quads).toEqual([]);
	});
});
