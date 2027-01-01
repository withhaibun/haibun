import { expect, it } from "vitest";
import * as z from "zod";
import { wireJsonSchemas } from "../domains/stored-shapes.js";
import { earlierSchema, renamedPaths, unpathedRenameRefusal } from "./value-renames.js";

const EARLIER = { port: "left", starboard: "right" };
const side = (...names: [string, ...string[]]) => z.enum(names);
const schemaOf = (named: z.ZodType) => wireJsonSchemas({ of: named }).of;
const boat = (sides: z.ZodType, other: z.ZodType) =>
	schemaOf(
		z.object({
			moored: sides,
			light: z.discriminatedUnion("kind", [z.object({ kind: z.literal("one"), on: z.object({ at: sides }) }), z.object({ kind: z.literal("none") })]).optional(),
			other,
		}),
	);

it("states the schema a type had, in which each field that lists a renamed value lists its earlier name, beside the values that keep theirs", () => {
	const unnamed = side("both");
	expect(earlierSchema(boat(side("port", "starboard", "both"), unnamed), EARLIER)).toEqual(boat(side("left", "right", "both"), unnamed));
});

it("finds the path of each such field, also within a union of nested values", () => {
	expect(renamedPaths(boat(side("port", "both"), side("both")), EARLIER)).toEqual([["moored"], ["light", "on", "at"]]);
});

it("refuses a renamed value that a list or a map holds, and names the field", () => {
	for (const held of [z.array(side("port")), z.record(z.string(), side("port"))])
		expect(() => renamedPaths(boat(side("port"), held), EARLIER)).toThrow(unpathedRenameRefusal(["other"]));
});
