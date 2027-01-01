import { describe, it, expect } from "vitest";
import * as z from "zod";
import { getDefaultWorld } from "./test/lib.js";
import {
	DOMAIN_STRING,
	DOMAIN_NUMBER,
	DOMAIN_JSON,
	DOMAIN_DATE,
	registerDomains,
	asDomainKey,
	createEnumDomainDefinition,
	registeredDomain,
	unregisteredDomainUseRefusal,
} from "./domains/domains.js";
import { LinkRelations, TDomainDefinition } from "./domains/resources.js";
import { REFUSAL_CAUSE, REMEDY } from "./domains/refusal-terms.js";
import { parseRefused } from "./transport/domains/rpc-wire.js";
import { refusalOf } from "./test/refusals.js";
import type { TWorld } from "./actuality/domains/world.js";
import { Origin, TStepValue } from "./domains/protocol.js";
import { FeatureVariables } from "./actuality/pipelines/feature-variables.js";
import { fromJsonText, NOT_JSON_TEXT_SAID } from "./domains/json-text.js";
import { DOMAIN_GRAPH_QUERY, PAGE_ROWS, type TGraphQuery, pageBound } from "./steps/domains/quad-types.js";
import { STRING_TEST_VALUE } from "./domains/vocabularies.js";
import { declareDomain } from "./domains/declared-at.js";
import { Access } from "./domains/access-levels.js";

const p = (value: string, domain = DOMAIN_STRING): TStepValue => ({ term: String(value), value, domain, origin: Origin.var });

describe("domain coercion", () => {
	const defaultWorld = getDefaultWorld();
	const domains = defaultWorld.domains;
	const domainOf = (key: string, world: TWorld = defaultWorld) => registeredDomain(world.domains, key, "the test");

	it("has all expected domains", () => {
		for (const d of [DOMAIN_STRING, DOMAIN_NUMBER, DOMAIN_JSON]) {
			expect(domains[d]).toBeDefined();
		}
	});

	describe("string", () => {
		it("passes any string through", () => {
			const raw = "anything: with symbols {}[] and punctuation!";
			expect(domainOf(DOMAIN_STRING).coerce(p(raw))).toEqual(raw);
		});
	});

	describe("number", () => {
		it("accepts integer", () => {
			expect(domainOf(DOMAIN_NUMBER).coerce(p("42", DOMAIN_NUMBER))).toBe(42);
		});
		it("accepts float", () => {
			expect(domainOf(DOMAIN_NUMBER).coerce(p("3.14", DOMAIN_NUMBER))).toBeCloseTo(3.14);
		});
		it("rejects non-number", () => {
			expect(() => domainOf(DOMAIN_NUMBER).coerce(p("1abc", DOMAIN_NUMBER))).toThrow();
		});
	});

	describe("json", () => {
		it("accepts valid object json", () => {
			const raw = '{"a":1,"b":[true,null,"x"]}';
			// coercer validates only; returns original string
			expect(domainOf(DOMAIN_JSON).coerce(p(raw))).toEqual(JSON.parse(raw));
		});
		it("accepts valid array json", () => {
			const raw = "[1,2,3]";
			expect(domainOf(DOMAIN_JSON).coerce(p(raw))).toEqual(JSON.parse(raw));
		});
		it("rejects invalid json", () => {
			expect(() => domainOf(DOMAIN_JSON).coerce(p("{bad json", DOMAIN_JSON))).toThrow();
		});
	});

	describe("date", () => {
		it("parses ISO timestamps", () => {
			const date = domainOf(DOMAIN_DATE).coerce(p("2024-12-03T10:00:00Z", DOMAIN_DATE)) as Date;
			expect(date).toBeInstanceOf(Date);
			expect(date.toISOString()).toBe("2024-12-03T10:00:00.000Z");
		});
		it("rejects invalid dates", () => {
			expect(() => domainOf(DOMAIN_DATE).coerce(p("not-a-date", DOMAIN_DATE))).toThrow();
		});
	});

	describe("union domains with context", () => {
		const DOMAIN_NOTSTRING = "mock-selector";
		const mixed = [DOMAIN_STRING, DOMAIN_NOTSTRING];
		const testWorld = getDefaultWorld();
		const domains: TDomainDefinition[] = [
			declareDomain({
				selectors: mixed,
				schema: z.string(),
				coerce: (proto: TStepValue) => (proto.domain === DOMAIN_NOTSTRING ? `notstring:${String(proto.value)}` : `string:${String(proto.value)}`),
				description: "a string or a selector",
			}),
			declareDomain({ selectors: [DOMAIN_NOTSTRING], schema: z.string(), coerce: (proto: TStepValue) => `selector:${String(proto.value)}`, description: "a selector" }),
		];
		registerDomains(testWorld, [domains]);

		it("uses resolved domain context for coercion - selector domain", () => {
			const result = domainOf(asDomainKey(mixed), testWorld).coerce(p("test-value", DOMAIN_NOTSTRING));
			expect(result).toBe("notstring:test-value");
		});

		it("uses resolved domain context for coercion - string domain", () => {
			const result = domainOf(asDomainKey(mixed), testWorld).coerce(p("test-value"));
			expect(result).toBe(STRING_TEST_VALUE);
		});
	});

	describe("progress stage domain example", () => {
		const DOMAIN_PROGRESS_STAGE = "progress-stage";
		const PROGRESS_STAGES = ["proto", "started", "in-process", "finished"] as const;
		const progressWorld = getDefaultWorld();
		const stageDefinition = createEnumDomainDefinition({ name: DOMAIN_PROGRESS_STAGE, values: [...PROGRESS_STAGES], ordered: true });
		registerDomains(progressWorld, [[stageDefinition]]);

		it("accepts valid stages and rejects invalid", () => {
			const result = domainOf(DOMAIN_PROGRESS_STAGE, progressWorld).coerce(p("started", DOMAIN_PROGRESS_STAGE));
			expect(result).toBe("started");
			expect(() => domainOf(DOMAIN_PROGRESS_STAGE, progressWorld).coerce(p("invalid", DOMAIN_PROGRESS_STAGE))).toThrow();
		});

		it("compares magnitude ordering", () => {
			const comparator = domainOf(DOMAIN_PROGRESS_STAGE, progressWorld).comparator;
			expect(comparator).toBeDefined();
			if (!comparator) return; // type guard for TypeScript
			expect(comparator("in-process", "started")).toBeGreaterThan(0);
			expect(comparator("started", "finished")).toBeLessThan(0);
			expect(comparator("proto", "proto")).toBe(0);
		});
	});

	describe("graph query", () => {
		const q = (query: object) => domainOf(DOMAIN_GRAPH_QUERY).coerce(p(JSON.stringify(query), DOMAIN_GRAPH_QUERY)) as TGraphQuery;

		it("refuses a query that doesn't state its access level, naming accessLevel, with its edit as the remedy, as a step's parameter reads it", () => {
			const unstated = () => {
				try {
					return q({ label: "Letter", bound: pageBound(PAGE_ROWS) });
				} catch (err) {
					throw err instanceof z.ZodError ? parseRefused(err, []) : err;
				}
			};
			const field = LinkRelations.ACCESS_LEVEL.rel;
			expect(refusalOf(unstated)).toEqual({ refused: { cause: REFUSAL_CAUSE.invalid, field, issue: "invalid_value" }, remedy: { do: REMEDY.edit, field } });
		});

		it("keeps a stated access level", () => {
			expect(q({ label: "Letter", accessLevel: Access.unrestricted, bound: pageBound(PAGE_ROWS) }).accessLevel).toBe(Access.unrestricted);
		});

		it("refuses a key the query does not declare", () => {
			const undeclaredKey = "account";
			expect(() => q({ label: "Letter", [undeclaredKey]: "acl", bound: pageBound(PAGE_ROWS) })).toThrow(undeclaredKey);
		});

		it("refuses a query that states no bound", () => {
			expect(() => q({ label: "Letter" })).toThrow(/bound/);
		});
	});

	describe("structured object domain taking JSON text", () => {
		const DOMAIN_STRUCTURED = "test-structured";
		const structuredSchema = z.object({ conditions: z.array(z.object({ field: z.string(), value: z.string() })).default([]), type: z.string().optional() });

		const structuredWorld = getDefaultWorld();
		registerDomains(structuredWorld, [[declareDomain({ selectors: [DOMAIN_STRUCTURED], schema: fromJsonText(structuredSchema), description: "a structured object" })]]);

		it("parses JSON string into validated object", () => {
			const json = JSON.stringify({ conditions: [{ field: "a", value: "b" }], type: "Letter" });
			const result = domainOf(DOMAIN_STRUCTURED, structuredWorld).coerce(p(json, DOMAIN_STRUCTURED));
			expect(result).toEqual({ conditions: [{ field: "a", value: "b" }], type: "Letter" });
		});

		it("passes object through directly", () => {
			const obj = { conditions: [], type: "Test" };
			const proto = { term: JSON.stringify(obj), value: obj, domain: DOMAIN_STRUCTURED, origin: Origin.var } as TStepValue;
			const result = domainOf(DOMAIN_STRUCTURED, structuredWorld).coerce(proto);
			expect(result).toEqual({ conditions: [], type: "Test" });
		});

		it("applies schema defaults for missing fields", () => {
			const json = JSON.stringify({});
			const result = domainOf(DOMAIN_STRUCTURED, structuredWorld).coerce(p(json, DOMAIN_STRUCTURED));
			expect(result).toEqual({ conditions: [] });
		});

		it("refuses text that isn't JSON at once, with the parser's reason and the text", () => {
			expect(() => domainOf(DOMAIN_STRUCTURED, structuredWorld).coerce(p("{bad", DOMAIN_STRUCTURED))).toThrow(NOT_JSON_TEXT_SAID);
		});

		it("rejects non-object JSON (array)", () => {
			expect(() => domainOf(DOMAIN_STRUCTURED, structuredWorld).coerce(p("[]", DOMAIN_STRUCTURED))).toThrow();
		});
	});

	describe("resolveVariable uses declared domain for quoted values", () => {
		const DOMAIN_STRUCTURED = "test-resolve-structured";
		const structuredSchema = z.object({ items: z.array(z.string()).default([]) });

		const testWorld = getDefaultWorld();
		registerDomains(testWorld, [[declareDomain({ selectors: [DOMAIN_STRUCTURED], schema: fromJsonText(structuredSchema), description: "a structured object" })]]);

		it("coerces JSON string through structured domain when declared", async () => {
			const fv = new FeatureVariables(testWorld);
			const result = await fv.resolveVariable({ term: JSON.stringify({ items: ["a", "b"] }), origin: Origin.quoted, domain: DOMAIN_STRUCTURED });
			expect(result.value).toEqual({ items: ["a", "b"] });
			expect(result.domain).toBe(DOMAIN_STRUCTURED);
		});

		it("throws for unknown single domain", async () => {
			const fv = new FeatureVariables(testWorld);
			await expect(async () => await fv.resolveVariable({ term: "hello", origin: Origin.quoted, domain: "nonexistent" })).rejects.toThrow(
				unregisteredDomainUseRefusal('variable "hello"', "nonexistent"),
			);
		});
	});
});
