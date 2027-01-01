import { describe, expect, it } from "vitest";
import * as z from "zod";
import { LinkRelations } from "../domains/resources.js";
import { storedTypeSchemas, wireJsonSchemas } from "../records/domains/stored-shapes.js";
import type { TNode } from "../records/domains/unit.js";
import { permitOf, DECLARED, EARLIER, PARCEL, PERMIT, typeOf, UPDATES } from "./updated-parcels.js";
import { unupdatedTypes } from "./update-rules.js";

const heldAs = (...definitions: Parameters<typeof storedTypeSchemas>[0][number][]) => wireJsonSchemas(storedTypeSchemas(definitions));

describe("the stored types whose shape changed without an update", () => {
	it("are those no update leads from the held shape of, and not a new type or one whose shape is held", () => {
		expect(unupdatedTypes(heldAs(EARLIER), [DECLARED], UPDATES)).toEqual([]);
		expect(unupdatedTypes(heldAs(EARLIER), [DECLARED], UPDATES.slice(1))).toEqual([PARCEL]);
		expect(unupdatedTypes(heldAs(DECLARED), [DECLARED], [])).toEqual([]);
		expect(unupdatedTypes({}, [DECLARED], []), "no store holds a record of a new type").toEqual([]);
	});

	it("are not those whose held shape states a value by an earlier name that a rename gives, before or after an update of the shape", () => {
		const shown = (values: [string, ...string[]], weight: z.ZodType) => typeOf(PARCEL, { shown: z.enum(values), weight }, { properties: { weight: LinkRelations.NAME.rel } });
		const rename = { outcome: "Sides have names", earlier: { port: "left", starboard: "right" }, lists: [] };
		const [earlier, present] = [["left", "right"] as [string, ...string[]], ["port", "starboard"] as [string, ...string[]]];
		const weighed = { outcome: "A parcel's weight is a number", from: shown(present, z.string()), next: (each: TNode) => ({ ...each, weight: Number(each.weight) }) };
		expect(unupdatedTypes(heldAs(shown(earlier, z.string())), [shown(present, z.string())], [])).toEqual([PARCEL]);
		expect(unupdatedTypes(heldAs(shown(earlier, z.string())), [shown(present, z.string())], [rename])).toEqual([]);
		expect(unupdatedTypes(heldAs(shown(earlier, z.string())), [shown(present, z.number())], [rename])).toEqual([PARCEL]);
		expect(unupdatedTypes(heldAs(shown(earlier, z.string())), [shown(present, z.number())], [rename, weighed])).toEqual([]);
	});

	it("are those whose records a key signed too, since an update changes the fields beside the document", () => {
		const placed = permitOf({ place: z.string() }, { place: LinkRelations.NAME.rel });
		expect(unupdatedTypes(heldAs(permitOf({}, {})), [placed], [])).toEqual([PERMIT]);
		expect(
			unupdatedTypes(heldAs(permitOf({}, {})), [placed], [{ outcome: "A permit states its place", from: permitOf({}, {}), next: (permit) => ({ ...permit, place: "north" }) }]),
		).toEqual([]);
	});
});
