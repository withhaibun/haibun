import { describe, expect, it } from "vitest";
import { landingsStatedTwiceRefusal, landingTypeOf, statedLandings, TYPE_GROUP, typeGroupsOf } from "./type-groups.js";

/** A concern as the groups and the landing read it. */
const concern = (label: string, stated: { instrumentation?: true; configuration?: true; landing?: true } = {}) => ({
	label,
	instrumentation: stated.instrumentation === true,
	configuration: stated.configuration === true,
	...(stated.landing === undefined ? {} : { index: { landing: stated.landing } }),
});
const catalog = (...concerns: ReturnType<typeof concern>[]) => Object.fromEntries(concerns.map((one) => [one.label, one]));

const SEQ_PATH = concern("SeqPath", { instrumentation: true });
const BINDING = concern("Binding", { configuration: true });
const CAPABILITY = concern("Capability", { configuration: true });
const ACTION = concern("Action");
const NOTE = concern("Note");

describe("the groups of types a view hides", () => {
	it("returns each group that holds a type, with its label and its types in declared order", () => {
		expect(typeGroupsOf(catalog(SEQ_PATH, BINDING, ACTION, CAPABILITY))).toEqual([
			{ group: TYPE_GROUP.instrumentation, label: "Instrumentation", types: ["SeqPath"] },
			{ group: TYPE_GROUP.configuration, label: "Configuration", types: ["Binding", "Capability"] },
		]);
	});

	it("doesn't return a group that holds no type", () => {
		expect(typeGroupsOf(catalog(ACTION, BINDING))).toEqual([{ group: TYPE_GROUP.configuration, label: "Configuration", types: ["Binding"] }]);
	});
});

describe("the type the index opens on", () => {
	it("is the first declared type that isn't instrumentation or configuration", () => {
		expect(landingTypeOf(catalog(SEQ_PATH, BINDING, ACTION, NOTE))).toBe("Action");
	});

	it("is the type whose index states landing, over the declared order", () => {
		expect(landingTypeOf(catalog(SEQ_PATH, ACTION, concern("Note", { landing: true })))).toBe("Note");
	});

	it("is refused where two types state landing, and is none where every type is hidden", () => {
		const twice = catalog(concern("Action", { landing: true }), concern("Note", { landing: true }));
		expect(() => statedLandings(twice)).toThrow(landingsStatedTwiceRefusal(["Action", "Note"]));
		expect(() => landingTypeOf(twice)).toThrow(landingsStatedTwiceRefusal(["Action", "Note"]));
		expect(landingTypeOf(catalog(SEQ_PATH, BINDING)), "a catalog that declares no feature's data has no landing type").toBeUndefined();
	});
});
