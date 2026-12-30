import { describe, expect, it } from "vitest";
import type { FGLink, FGNode } from "../domains/graph-types.js";
import { hoverText, linkText, NO_READABLE_RECORD, TIME_NOT_RECORDED, zFactorOf } from "./node-info.js";
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { REFERENCE_MARK } from "@haibun/core/lib/records/domains/unit.js";

const node = (patch: Partial<FGNode>): FGNode => ({ id: "n1", name: "Loaf 47", type: "Email", ...patch });

describe("what a node's depth encodes", () => {
	it("is its degree under the connections basis, and states that connections aren't counted before the feed counts them", () => {
		expect(zFactorOf(node({ __degree: 3 }), "connections")).toEqual({ display: "3 connections", chip: "3" });
		expect(zFactorOf(node({}), "connections")).toEqual({ display: "connections aren't counted yet", chip: undefined });
	});

	it("is its time under another basis, labelled by the field the time came from, and states where it isn't recorded", () => {
		const at = Date.parse("2026-05-17T05:00:00.000Z");
		const { display, chip } = zFactorOf(node({ __t: at, __tField: "dateReceived" }), "valid");
		expect(display).toBe(`dateReceived ${chip}`);
		expect(chip).toBeDefined();
		expect(zFactorOf(node({}), "valid")).toEqual({ display: TIME_NOT_RECORDED, chip: undefined });
	});

	it("states of a reference that the reader has no readable record of it, and not that its time isn't recorded", () => {
		expect(zFactorOf(node({ properties: { [REFERENCE_MARK]: true } }), "valid")).toEqual({ display: NO_READABLE_RECORD, chip: undefined });
	});
});

describe("the hover of a node", () => {
	it("states its name, its type and its depth, and a schema term states its vocabulary", () => {
		expect(hoverText(node({ __degree: 2 }), "connections")).toBe("Loaf 47 · Email · 2 connections\nn1");
		expect(hoverText(node({ type: "Class", name: "Email" }), "valid")).toBe("Email · Class");
	});

	it("states its record's description on the lines below its essentials", () => {
		const described = node({ __degree: 2, properties: { [LinkRelations.DESCRIPTION.rel]: "completed, as this actuality ran it\ncurrent" } });
		expect(hoverText(described, "connections")).toBe("Loaf 47 · Email · 2 connections\nn1\ncompleted, as this actuality ran it\ncurrent");
	});

	it("states the record's id where the name isn't it, and when it was revoked, on following lines", () => {
		const did = "did:key:z6MkpTHR8VNsBxYAAWHut2Geadd9jSwuBV8xRoAnwWsdvktH";
		const principal = node({ id: did, name: "Alice", type: "Principal", __degree: 1, properties: { [LinkRelations.REVOKED.rel]: "2026-01-01T00:00:00Z" } });
		expect(hoverText(principal, "connections")).toBe(`Alice · Principal · 1 connections\n${did}\nrevoked: 2026-01-01T00:00:00Z`);
	});
});

describe("the hover of an edge", () => {
	it("states its ends by name where the graph holds them, and by id where it doesn't", () => {
		const link: FGLink = { source: "a", target: node({ id: "b" }), predicate: "inReplyTo" };
		expect(linkText(link, (id) => (id === "a" ? "First" : undefined))).toBe("First inReplyTo b");
	});
});
