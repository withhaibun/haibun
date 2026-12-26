import { describe, it, expect } from "vitest";
import * as z from "zod";
import { getDefaultWorld, getTestWorldWithOptions, TEST_BASE_OPTIONS } from "../../test/lib.js";
import { domainMismatchRefusal, MISSTATED, namesNothingRefusal, paramStepLabel, StepArguments, termRefusal } from "./populate-action-args.js";
import { Origin, type TOrigin, type TStepArgs } from "../../domains/protocol.js";
import { fieldRefusal, REFUSAL_CAUSE } from "../../domains/refusal-terms.js";
import type { TWorld } from "../../actuality/domains/world.js";
import type { TFeatureStep } from "../domains/stepper.js";
import {
	DOMAIN_BACKGROUND_NAMES,
	DOMAIN_FIELD_COMPARISON,
	DOMAIN_JSON,
	DOMAIN_NUMBER,
	DOMAIN_CONJUNCTS,
	DOMAIN_STATEMENT,
	DOMAIN_STRING,
	DOMAIN_TITLE,
	DOMAIN_VARIABLE_NAME,
	individualRefDomain,
	registerDomains,
} from "../../domains/domains.js";
import { fromJsonText, notJsonTextRefusal } from "../../domains/json-text.js";
import { CONJUNCTION_PATTERN } from "../domains/connectives.js";
import { TEST_STEP } from "../../test/test-step.js";
import { declareDomain } from "../../domains/declared-at.js";

/** The text zod gives an issue of a value that its schema refuses, which a refusal of a quoted value carries. */
const ZOD_INVALID_INPUT = "Invalid input";

function makeStep(name: string, label: string, domain: string, origin: TOrigin): TFeatureStep {
	return {
		source: { path: "test" },
		in: "",
		seqPath: [0],
		action: {
			actionName: "test",
			stepperName: "test",
			step: {
				description: TEST_STEP,
				action: () => {
					return Promise.resolve({ ok: true });
				},
			},
			stepValuesMap: { [name]: { term: label, domain, origin } },
		},
		statements: new Map(),
	};
}

/** A step's arguments. Throws the text of the refusal of its first parameter that doesn't read. */
async function argsOf(step: TFeatureStep, world: TWorld): Promise<TStepArgs> {
	const read = await new StepArguments(world, step).read();
	if ("refused" in read) throw new Error(read.refused);
	return read.args;
}

describe("a step's arguments", () => {
	it("takes the term a written domain's parameter writes, and not a variable of that name", async () => {
		const world = getTestWorldWithOptions();
		await world.shared.set({ term: "bar", value: "the variable's value", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [0], when: "test" });
		expect((await argsOf(makeStep("foo", "bar", DOMAIN_VARIABLE_NAME, Origin.defined), world)).foo).toBe("bar");
		expect((await argsOf(makeStep("foo", "bar", DOMAIN_VARIABLE_NAME, Origin.quoted), world)).foo).toBe("bar");
		expect((await argsOf(makeStep("foo", "bar", DOMAIN_TITLE, Origin.defined), world)).foo, "a title").toBe("bar");
	});

	it("resolves env origin", async () => {
		const step = makeStep("foo", "ENV_VAR", "string", Origin.env);
		const world = getTestWorldWithOptions({ options: { ...TEST_BASE_OPTIONS, DEST: "test", envVariables: { ENV_VAR: "envval" } }, moduleOptions: {} });
		const args = await argsOf(step, world);
		expect(args.foo).toBe("envval");
	});

	it("throws on missing env variable", async () => {
		const step = makeStep("foo", "NOPE", "string", Origin.env);
		const world = getTestWorldWithOptions();
		await expect(async () => await argsOf(step, world)).rejects.toThrow();
	});

	it("throws on missing domain coercer", async () => {
		const step = makeStep("foo", "bar", "notadomain", Origin.quoted);
		const world = getTestWorldWithOptions();
		await expect(async () => await argsOf(step, world)).rejects.toThrow();
	});
});

describe("a parameter's domain", () => {
	const PROVENANCE = { seq: [0], when: "test" };
	const worldWith = async (variables: { term: string; value: unknown; domain: string }[]) => {
		const world = getDefaultWorld();
		registerDomains(world, [
			[
				declareDomain({ selectors: ["thing"], schema: z.object({ id: z.string(), name: z.string() }), description: "a thing" }),
				individualRefDomain("thing-ref", "thing", z.string(), "a reference to a thing"),
				declareDomain({ selectors: ["other"], schema: z.object({ id: z.string() }), description: "another thing" }),
				declareDomain({ selectors: ["pair"], schema: fromJsonText(z.object({ a: z.number(), b: z.number() })), description: "two numbers" }),
				declareDomain({ selectors: ["anything"], schema: z.unknown(), takesAny: true, description: "a value of any domain" }),
			],
		]);
		for (const variable of variables) await world.shared.set({ ...variable, origin: Origin.var }, PROVENANCE);
		return world;
	};

	it("reads a variable holding a primitive by the domain's schema", async () => {
		const world = await worldWith([{ term: "n", value: "5", domain: DOMAIN_STRING }]);
		expect((await argsOf(makeStep("count", "n", DOMAIN_NUMBER, Origin.var), world)).count).toBe(5);
	});

	it("takes an individual where the domain is a reference to one, as its reference", async () => {
		const world = await worldWith([{ term: "t", value: { id: "t1", name: "a thing" }, domain: "thing" }]);
		expect((await argsOf(makeStep("which", "t", "thing-ref", Origin.var), world)).which).toEqual({ id: "t1" });
	});

	it("passes a variable of any domain unchanged to a parameter whose domain takes any value", async () => {
		const world = await worldWith([{ term: "o", value: { id: "o1" }, domain: "other" }]);
		expect((await argsOf(makeStep("value", "o", "anything", Origin.var), world)).value).toEqual({ id: "o1" });
	});

	it("refuses a variable of another domain, naming both", async () => {
		const world = await worldWith([{ term: "o", value: { id: "o1" }, domain: "other" }]);
		await expect(argsOf(makeStep("which", "o", "thing-ref", Origin.var), world)).rejects.toThrow(
			domainMismatchRefusal(paramStepLabel("test", "test", "which"), "thing-ref", "o", "other"),
		);
	});

	it("refuses text that isn't JSON at once, naming the step, the parameter and the parser's reason", async () => {
		const world = await worldWith([]);
		const text = "{a: 1";
		const reason = (() => {
			try {
				JSON.parse(text);
			} catch (error) {
				return z.instanceof(Error).parse(error).message;
			}
			throw new Error(`${text} parses as JSON`);
		})();
		await expect(argsOf(makeStep("both", text, "pair", Origin.quoted), world)).rejects.toThrow(
			termRefusal(paramStepLabel("test", "test", "both"), text, notJsonTextRefusal(reason, text)),
		);
	});

	it("refuses JSON that isn't of the domain, naming the field", async () => {
		const world = await worldWith([]);
		await expect(argsOf(makeStep("both", '{"a": 1}', "pair", Origin.quoted), world)).rejects.toThrow(
			expect.objectContaining({ message: expect.stringContaining(termRefusal(paramStepLabel("test", "test", "both"), '{"a": 1}', `b: ${ZOD_INVALID_INPUT}`)) }),
		);
	});
});

describe("the input a call sends to another host", () => {
	const step = (gwta: string, stepValuesMap: NonNullable<TFeatureStep["action"]["stepValuesMap"]>, statements: TFeatureStep["statements"] = new Map()): TFeatureStep => ({
		...makeStep("", "", DOMAIN_STRING, Origin.quoted),
		action: { actionName: "test", stepperName: "test", step: { description: TEST_STEP, gwta, action: () => Promise.resolve({ ok: true }) }, stepValuesMap },
		statements,
	});
	const reads = (term: string, origin: TOrigin) => step("reads {value: string}", { value: { term, domain: DOMAIN_STRING, origin } });
	const within = (inner: TFeatureStep) =>
		step("within {statement: statement}", { statement: { term: "stated", domain: DOMAIN_STATEMENT, origin: Origin.defined } }, new Map([["statement", [inner]]]));
	const sentFor = async (inner: TFeatureStep, structured = { id: "urn:a" }) => {
		const world = getTestWorldWithOptions();
		await world.shared.set({ term: "held", value: structured, domain: DOMAIN_JSON, origin: Origin.var }, { in: "test", seq: [0], when: "test" });
		return (await new StepArguments(world, within(within(inner))).sent()).statement;
	};

	it("states a nested step's variable as its value, at any depth", async () => {
		expect(await sentFor(reads("held.id", Origin.defined))).toBe('within reads "urn:a"');
		expect(await sentFor(reads("{held.id}", Origin.quoted))).toBe('within reads "urn:a"');
	});

	it("states a structured variable as the JSON of its data, leaves a literal as written, and refuses a name that no variable holds", async () => {
		expect(await sentFor(reads("held", Origin.defined))).toBe('within reads {"id":"urn:a"}');
		expect(await sentFor(reads("a literal", Origin.quoted))).toBe('within reads "a literal"');
		await expect(sentFor(reads("member", Origin.defined))).rejects.toThrow(namesNothingRefusal("member"));
	});

	const compares = (term: string) => step("whose {comparison: field-comparison}", { comparison: { term, domain: DOMAIN_FIELD_COMPARISON, origin: Origin.defined } });

	it("states the variable a comparison compares by as its value, and keeps the comparison's phrase", async () => {
		expect(await sentFor(compares("is more than held.id"))).toBe('within whose is more than "urn:a"');
		expect(await sentFor(compares('is "held.id"'))).toBe('within whose is "held.id"');
	});

	it("refuses a variable whose value no line states, since it holds a line break", async () => {
		await expect(sentFor(reads("held.id", Origin.defined), { id: "one\ntwo" })).rejects.toMatchObject(fieldRefusal("value", MISSTATED));
	});

	it("states a name in braces that a variable's value holds as text, which the host doesn't fill with a variable of its own", async () => {
		for (const [term, origin] of [
			["held.id", Origin.defined],
			["{held.id}", Origin.quoted],
			["at {held.id}", Origin.quoted],
		] as const)
			expect(await sentFor(reads(term, origin), { id: "{theirs}" }), term).toBe(`within reads "${term.startsWith("at") ? "at " : ""}\\{theirs}"`);
		expect(await sentFor(compares("is held.id"), { id: "at {theirs}" })).toBe('within whose is "at \\{theirs}"');
	});

	it("states each statement a connective joins by its values, with the connective's words between them, and a background a statement names by its name", async () => {
		const world = getTestWorldWithOptions();
		await world.shared.set({ term: "held", value: { id: "urn:a" }, domain: DOMAIN_JSON, origin: Origin.var }, { in: "test", seq: [0], when: "test" });
		const pair = step("reads {one: string}, {two: string}", {
			one: { term: "held.id", domain: DOMAIN_STRING, origin: Origin.defined },
			two: { term: "b", domain: DOMAIN_STRING, origin: Origin.quoted },
		});
		const names = { names: { term: "lib", domain: DOMAIN_BACKGROUND_NAMES, origin: Origin.defined } };
		const named = step(`Backgrounds: {names: ${DOMAIN_BACKGROUND_NAMES}}`, names, new Map([["names", [reads("a line of lib", Origin.quoted)]]]));
		const held = [reads("held.id", Origin.defined), pair, named];
		const joining = step(CONJUNCTION_PATTERN, { statements: { term: "as written", domain: DOMAIN_CONJUNCTS, origin: Origin.defined } }, new Map([["statements", held]]));
		expect(await new StepArguments(world, joining).sent()).toEqual({ statements: 'reads "urn:a" and reads "urn:a", "b" and Backgrounds: lib' });
	});

	it("refuses a parameter whose domain refuses its value, by its field", async () => {
		const counted = step("counts {n: number}", { n: { term: "soup", domain: DOMAIN_NUMBER, origin: Origin.quoted } });
		await expect(new StepArguments(getTestWorldWithOptions(), counted).sent()).rejects.toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: "n" } });
	});
});
