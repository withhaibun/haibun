import { describe, it, expect } from "vitest";
import { assertNodeMark, boxRequiresZExtentRefusal, imageRequiresSrcRefusal, MARK_KINDS, missingColorRefusal, type NodeMark, unknownKindRefusal } from "./graph-scene.js";

const mark = (over: Partial<NodeMark> = {}): NodeMark => ({ id: "n", type: "T", kind: "chip", label: "x", color: "#abc", ...over });

describe("graph-scene vocabulary (backend-neutral, fail-fast)", () => {
	it("accepts a valid chip and a valid box, returning the mark", () => {
		expect(assertNodeMark(mark())).toMatchObject({ kind: "chip" });
		expect(assertNodeMark(mark({ kind: "box", zExtent: 0 }))).toMatchObject({ kind: "box" });
	});

	it("rejects an unknown mark kind", () => {
		expect(() => assertNodeMark(mark({ kind: "blob" as NodeMark["kind"] }))).toThrow(unknownKindRefusal("n", "blob"));
	});

	it("requires a colour", () => {
		expect(() => assertNodeMark(mark({ color: "" }))).toThrow(missingColorRefusal("n"));
	});

	it("requires box marks to carry a finite, non-negative zExtent", () => {
		expect(() => assertNodeMark(mark({ kind: "box" }))).toThrow(boxRequiresZExtentRefusal("n")); // without zExtent
		expect(() => assertNodeMark(mark({ kind: "box", zExtent: -1 }))).toThrow(boxRequiresZExtentRefusal("n"));
	});

	it("requires image marks to carry a src", () => {
		expect(() => assertNodeMark(mark({ kind: "image" }))).toThrow(imageRequiresSrcRefusal("n"));
	});

	it("exposes the closed mark-kind set", () => {
		expect([...MARK_KINDS]).toEqual(["chip", "square", "lozenge", "box", "image", "mesh", "marker"]);
	});
});
