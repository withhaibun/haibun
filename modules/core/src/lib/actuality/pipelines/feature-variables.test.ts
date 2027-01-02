import { MADE_HERE } from "../../domains/record-identity.js";
import { writeStepRecord } from "../../test/actuality-records.js";
import { describe, it, expect, beforeEach, vi } from "vitest";
import * as z from "zod";
import {
	FeatureVariables,
	dottedVariableNameRefusal,
	environmentVariableRefusal,
	SECRET_ISSUE,
	noPropertyRefusal,
	placeholderUnsetSaid,
	unindexedMembersRefusal,
	unregisteredDomainRefusal,
} from "./feature-variables.js";
import type { TWorld } from "../domains/world.js";
import { TFeatureStep } from "../../steps/domains/stepper.js";
import { quotedTerm } from "../../steps/domains/quoted-term.js";
import { phraseMatch } from "../../steps/derivations/named-vars.js";
import { itemAt } from "../../domains/item-at.js";
import { HYPERMEDIA, Origin, TRACE_SEQ_PATH, TStepValue, EVENT_TYPE } from "../../domains/protocol.js";
import { callOfTest, getDefaultWorld, personCall } from "../../test/lib.js";
import { DOMAIN_JSON, DOMAIN_NUMBER, DOMAIN_STRING, registerDomains } from "../../domains/domains.js";
import { Access, AccessQuery, DOMAIN_PERSISTED_TYPE, LinkRelations, NOTE_LABEL, SEQ_PATH_LABEL, type Visibility } from "../../domains/resources.js";
import { EVERY_ACTION, readAction } from "../../domains/actions.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { attributedCall, callerAt, runAtStore, runInCall, runReadingAt } from "../../domains/capability-context.js";
import { actualityFeatureOf, formatRecordName } from "../domains/seq-path.js";
import { QuadStore, newStoreChain } from "../../steps/pipelines/quad-store.js";
import type { IQuadStore } from "../../steps/ports.js";
import { TEST_STEP } from "../../test/test-step.js";
import { limitedItems, whoseItems, whoseQuery, type TListQuery, type TListStage } from "../../domains/lists.js";
import type { TDomainMembers } from "../../domains/resources.js";
import { PAGE_ROWS, satisfies, SHARED_GRAPH } from "../../steps/domains/quad-types.js";
import { declareDomain, withResolvedOrigin } from "../../domains/declared-at.js";
import { WRITES_VALUE } from "../../steps/domains/value-text.js";
import { resolveOrigin } from "../../adapters/source-files.js";

/** A named graph a backing store holds. */
const BACKED = "Backed";

describe("FeatureVariables", () => {
	let world: TWorld;
	let variables: FeatureVariables;
	const mockFeatureStep: TFeatureStep = {
		source: { path: "/test/feature.ts" },
		in: "test step",
		seqPath: [1, 2, 3],
		action: { actionName: "testAction", stepperName: "TestStepper", step: { description: TEST_STEP, gwta: "test", action: () => Promise.resolve({ ok: true }) } },
		statements: new Map(),
	};

	beforeEach(() => {
		world = getDefaultWorld();
		variables = new FeatureVariables(world);
	});

	describe("constructor", () => {
		it("should initialize with empty values", async () => {
			const vars = new FeatureVariables(world);
			expect(await vars.all()).toEqual({});
		});

		it("should initialize with initial values", async () => {
			const foo: TStepValue = { term: "foo", value: "bar", domain: DOMAIN_STRING, origin: Origin.var };
			const vars = await FeatureVariables.carrying(world, { foo: { ...foo, generatedBy: [] } });
			expect(await vars.all()).toEqual({ foo });
		});

		it("throws where the write of a carried variable fails, so a feature doesn't start without it", async () => {
			const foo: TStepValue = { term: "foo", value: "bar", domain: DOMAIN_STRING, origin: Origin.var };
			const merge = vi.spyOn(QuadStore.prototype, "merge").mockRejectedValueOnce(new Error("the store refused the variable"));
			try {
				await expect(FeatureVariables.carrying(world, { foo: { ...foo, generatedBy: [] } })).rejects.toThrow("the store refused the variable");
			} finally {
				merge.mockRestore();
			}
		});
	});

	describe("clear", () => {
		it("removes the variables and keeps the actuality's records, so the store holds every feature's levels and steps", async () => {
			await variables.set({ term: "foo", value: "bar", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });
			const store = variables.getStore();
			await writeStepRecord(store, "1-0.1.0", 0, { stepText: "a feature", actualityLevel: EVENT_TYPE.feature });
			await writeStepRecord(store, "1-0.1.1.1", 0);
			await variables.clear();
			expect(await variables.all()).toEqual({});
			expect(await variables.get("foo")).toBeUndefined();
			expect(await store.get("1-0.1.0", "stepText", SEQ_PATH_LABEL)).toBe("a feature");
			expect(await store.get("1-0.1.1.1", "stepText", SEQ_PATH_LABEL)).toBe("a step");
		});

		it("clears its own layer without reading a backing store, which holds what persists", async () => {
			const backing = new QuadStore(newStoreChain());
			const store = variables.getStore();
			if (!(store instanceof QuadStore)) throw new Error("the variables' store isn't a QuadStore");
			await store.registerStore(backing, [BACKED]);
			await store.merge({ "@type": BACKED, "@id": "held", content: "kept", accessLevel: Access.confidential });
			const reads = [vi.spyOn(backing, "all"), vi.spyOn(backing, "query"), vi.spyOn(backing, "readRecords")];
			await variables.clear();
			expect(reads.map((read) => read.mock.calls.length)).toEqual([0, 0, 0]);
			expect(await backing.get("held", "content", BACKED)).toBe("kept");
		});
	});

	describe("all", () => {
		it("should return a copy of all values", async () => {
			await variables.set({ term: "var1", value: "value1", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });
			await variables.set({ term: "var2", value: "value2", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [2], when: "test.action" });

			const all = await variables.all();
			expect(all).toHaveProperty("var1");
			expect(all).toHaveProperty("var2");
			expect(all.var1?.value).toBe("value1");
			expect(all.var2?.value).toBe("value2");
		});

		it("should return a copy, not the original", async () => {
			await variables.set({ term: "foo", value: "bar", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });

			const all1 = await variables.all();
			const all2 = await variables.all();
			expect(all1).not.toBe(all2); // Different objects
			expect(all1).toEqual(all2); // Same content
		});
	});

	describe("toString", () => {
		it("should return string representation", () => {
			const str = variables.toString();
			expect(str).toContain("tag");
			expect(str).toContain(JSON.stringify(world.tag));
		});
	});

	describe("set and get", () => {
		it("should set and get a string variable", async () => {
			await variables.set({ term: "myVar", value: "myValue", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });

			expect(await variables.get("myVar")).toBe("myValue");
		});

		it("should return undefined for non-existent variable", async () => {
			expect(await variables.get("nonExistent")).toBeUndefined();
		});

		it("should throw error for variables with dots", async () => {
			await expect(async () => {
				await variables.set({ term: "invalid.var", value: "value", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });
			}).rejects.toThrow(dottedVariableNameRefusal("invalid.var"));
		});

		it("should throw error for unknown domain", async () => {
			await expect(async () => {
				await variables.set({ term: "myVar", value: "value", domain: "unknownDomain", origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });
			}).rejects.toThrow(unregisteredDomainRefusal("myVar", "unknownDomain"));
		});

		it("should track provenance when setting variable", async () => {
			const provenance = { in: "given foo as bar", seq: [1, 2], when: "Variables.set" };
			await variables.set({ term: "foo", value: "bar", domain: DOMAIN_STRING, origin: Origin.var }, provenance);

			const all = await variables.all();
			expect(all.foo?.origin).toBe(Origin.var);
		});

		it("holds the last value and the record name of each step that set the variable, and carries both to the next scope", async () => {
			const provenance1 = { in: "given foo as bar", seq: [1], when: "Variables.set" };
			const provenance2 = { in: "given foo as baz", seq: [2], when: "Variables.set" };

			await variables.set({ term: "foo", value: "bar", domain: DOMAIN_STRING, origin: Origin.var }, provenance1);
			await variables.set({ term: "foo", value: "baz", domain: DOMAIN_STRING, origin: Origin.var }, provenance2);

			const all = await variables.all();
			expect(all.foo?.value).toBe("baz");
			expect(all.foo?.origin).toBe(Origin.var);
			const setBy = [provenance1, provenance2].map(({ seq }) => formatRecordName({ actuality: actualityFeatureOf(world.tag), path: seq }));
			const carried = await variables.carried();
			expect(carried.foo?.generatedBy).toEqual(setBy);
			expect((await (await FeatureVariables.carrying(world, carried)).carried()).foo?.generatedBy, "the next scope keeps the steps").toEqual(setBy);
		});

		it("keeps the edge to the step that set a variable when the same step sets it again", async () => {
			const provenance = { in: "given foo as bar", seq: [1], when: "Variables.set" };
			await variables.set({ term: "foo", value: "bar", domain: DOMAIN_STRING, origin: Origin.var }, provenance);
			await variables.set({ term: "foo", value: "baz", domain: DOMAIN_STRING, origin: Origin.var }, provenance);
			expect((await variables.carried()).foo?.generatedBy).toEqual([formatRecordName({ actuality: actualityFeatureOf(world.tag), path: provenance.seq })]);
		});

		it("should coerce values through domain", async () => {
			// The default world has domains that coerce values
			await variables.set({ term: "num", value: "42", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });

			expect(await variables.get("num")).toBe("42");
		});
	});

	describe("setForStepper", () => {
		it("should prefix variable name with stepper name", async () => {
			await variables.setForStepper("MyStepper", { term: "myVar", value: "myValue", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });

			expect(await variables.get("MyStepper.myVar")).toBe("myValue");
			expect(await variables.get("myVar")).toBeUndefined();
		});

		it("should allow dots in stepper-prefixed variables", async () => {
			await variables.setForStepper("MyStepper", { term: "my.var", value: "value", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });

			expect(await variables.get("MyStepper.my.var")).toBe("value");
		});
	});

	describe("setJSON and getJSON", () => {
		it("should set and get JSON objects", async () => {
			const obj = { foo: "bar", num: 42, nested: { value: true } };

			await variables.setJSON("myJson", obj, Origin.var, mockFeatureStep);

			const retrieved = (await variables.get("myJson")) as typeof obj;
			expect(retrieved).toEqual(obj);
		});

		it("should store JSON as string internally", async () => {
			const obj = { foo: "bar" };
			await variables.setJSON("myJson", obj, Origin.var, mockFeatureStep);

			const all = await variables.all();
			expect(all.myJson?.domain).toBe(DOMAIN_JSON);
			expect(typeof all.myJson?.value).toBe("string");
			expect(all.myJson?.value).toBe(JSON.stringify(obj));
		});

		it("should return undefined for non-existent JSON variable", async () => {
			expect(await variables.get("nonExistent")).toBeUndefined();
		});

		it("should handle complex JSON structures", async () => {
			const complex = { array: [1, 2, 3], nested: { deep: { value: "deeply nested" } }, nullValue: null, boolValue: true };

			await variables.setJSON("complex", complex, Origin.var, mockFeatureStep);
			const retrieved = (await variables.get("complex")) as typeof complex;

			expect(retrieved).toEqual(complex);
			expect(retrieved.array).toEqual([1, 2, 3]);
			expect(retrieved.nested.deep.value).toBe("deeply nested");
		});

		it("fills a template's placeholder of a JSON variable with the JSON text of its own data, and of a field that holds an object with that object's", async () => {
			const obj = { foo: "bar", nested: { value: true } };
			await variables.setJSON("myJson", { ...obj, [TRACE_SEQ_PATH]: [1, 2], [HYPERMEDIA.TYPE]: "test-domain", [HYPERMEDIA.LINKS]: {} }, Origin.var, mockFeatureStep);
			const filled = await variables.interpolate('{"carried":{myJson},"inner":{myJson.nested}}', mockFeatureStep);
			expect(JSON.parse(filled.value)).toEqual({ carried: obj, inner: obj.nested });
		});

		it("fills a text of a domain as the domain's writer writes each value, so a value that holds a query's separator stays one value of the query", async () => {
			const QUERY = "test-query";
			registerDomains(world, [[declareDomain({ selectors: [QUERY], schema: z.string(), writes: WRITES_VALUE.query, description: "the parameters of an address" })]]);
			await variables.set({ term: "id", value: "a&b=c d", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });
			const filled = await variables.resolveVariable({ term: "layout=globe&focus=Note:{id}", origin: Origin.quoted, domain: QUERY }, mockFeatureStep);
			expect([...new URLSearchParams(String(filled.value))]).toEqual([
				["layout", "globe"],
				["focus", "Note:a&b=c d"],
			]);
			expect((await variables.resolveVariable({ term: "focus=Note:{id}", origin: Origin.quoted, domain: DOMAIN_STRING }, mockFeatureStep)).value).toBe("focus=Note:a&b=c d");
		});

		it("fills a template in one pass, so a name in braces that a value holds stays as the value states it", async () => {
			await variables.set({ term: "outer", value: "{inner}", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });
			await variables.set({ term: "inner", value: "grain", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [2], when: "test.action" });
			expect(await variables.interpolate("{outer} and {inner}", mockFeatureStep)).toEqual({ value: "{inner} and grain", secret: false });
		});

		it("should preserve origin for JSON variables", async () => {
			const obj = { test: true };
			await variables.setJSON("myJson", obj, Origin.var, mockFeatureStep);

			const all = await variables.all();
			expect(all.myJson?.origin).toBe(Origin.var);
		});
	});

	describe("type safety with get", () => {
		it("should allow typed retrieval", async () => {
			await variables.set({ term: "count", value: "42", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });

			const count = await variables.get("count");
			expect(count).toBe("42");
		});

		it("should allow typed JSON retrieval", async () => {
			interface User {
				name: string;
				age: number;
			}

			const user: User = { name: "Alice", age: 30 };
			await variables.setJSON("user", user, Origin.var, mockFeatureStep);

			const retrieved = (await variables.get("user")) as User;
			expect(retrieved.name).toBe("Alice");
			expect(retrieved.age).toBe(30);
		});
	});

	describe("origin tracking", () => {
		it("should track different origins", async () => {
			await variables.set({ term: "envVar", value: "fromEnv", domain: DOMAIN_STRING, origin: Origin.env }, { in: "test", seq: [1], when: "test.action" });
			await variables.set({ term: "quotedVar", value: "fromQuote", domain: DOMAIN_STRING, origin: Origin.quoted }, { in: "test", seq: [1], when: "test.action" });

			const all = await variables.all();
			expect(all.envVar?.origin).toBe(Origin.env);
			expect(all.quotedVar?.origin).toBe(Origin.quoted);
		});
	});

	describe("edge cases", () => {
		it("should handle empty string values", async () => {
			await variables.set({ term: "empty", value: "", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [1], when: "test.action" });

			expect(await variables.get("empty")).toBe("");
		});

		it("should handle overwriting variables", async () => {
			await variables.set({ term: "foo", value: "first", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test1", seq: [1], when: "test.action" });
			await variables.set({ term: "foo", value: "second", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test2", seq: [2], when: "test.action" });

			expect(await variables.get("foo")).toBe("second");
			const all = await variables.all();
			expect(all.foo?.origin).toBe(Origin.var); // origin is overwritten, not appended
		});

		it("should handle JSON with empty objects", async () => {
			await variables.setJSON("empty", {}, Origin.var, mockFeatureStep);
			expect(await variables.get("empty")).toEqual({});
		});

		it("should handle JSON with empty arrays", async () => {
			await variables.setJSON("emptyArray", [], Origin.var, mockFeatureStep);
			expect(await variables.get("emptyArray")).toEqual([]);
		});
	});

	describe("an unquoted term", () => {
		it.each(["/path/to/resource", "https://example.com/a", "did:web:example.com", "file.json", "undefinedVar"])(
			"doesn't resolve as a literal where it doesn't name a variable: %s",
			async (term) => {
				const fv = new FeatureVariables(world);
				expect((await fv.resolveVariable({ term, origin: Origin.defined })).value).toBeUndefined();
			},
		);

		it("resolves as the variable it names", async () => {
			const fv = new FeatureVariables(world);
			await fv.set({ term: "/path", value: "defined value", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [0], when: "now" });
			const result = await fv.resolveVariable({ term: "/path", origin: Origin.defined });
			expect(result.value).toBe("defined value");
		});
	});

	describe("a quoted term", () => {
		it("is the text between its quotes, which holds quotes of its own where the line writes them", async () => {
			const { term, origin } = itemAt(Object.values(phraseMatch(`says {what: ${DOMAIN_STRING}}`, String.raw`says "\"a\""`)?.values ?? {}), 0);
			expect((await new FeatureVariables(world).resolveVariable({ term, origin, domain: DOMAIN_STRING })).value).toBe('"a"');
		});
	});

	describe("secret variables", () => {
		it("should auto-detect password env variables as secret", async () => {
			await variables.set({ term: "userPassword", value: "secret123", domain: DOMAIN_STRING, origin: Origin.env }, { in: "test", seq: [1], when: "test.action" });
			expect(variables.isSecret("userPassword")).toBe(true);
		});

		it("should auto-detect PASSWORD (uppercase) env variables as secret", async () => {
			await variables.set({ term: "DATABASE_PASSWORD", value: "db-secret", domain: DOMAIN_STRING, origin: Origin.env }, { in: "test", seq: [1], when: "test.action" });
			expect(variables.isSecret("DATABASE_PASSWORD")).toBe(true);
		});

		it("should auto-detect secret in middle of env name as secret", async () => {
			await variables.set({ term: "my_secret_field", value: "pwd123", domain: DOMAIN_STRING, origin: Origin.env }, { in: "test", seq: [1], when: "test.action" });
			expect(variables.isSecret("my_secret_field")).toBe(true);
		});

		it("should not mark non-password/secret env variables as secret", async () => {
			await variables.set({ term: "username", value: "john", domain: DOMAIN_STRING, origin: Origin.env }, { in: "test", seq: [1], when: "test.action" });
			expect(variables.isSecret("username")).toBe(false);
		});

		it("should return false for isSecret on non-existent variable", () => {
			expect(variables.isSecret("nonExistent")).toBe(false);
		});
	});

	describe("dot-path resolution", () => {
		it("reads a field in the domain of its JSON type: a number as a number, text as text, a list as JSON", async () => {
			await variables.setJSON("read", { total: 42, name: "a", names: ["a", "b"] }, Origin.var, mockFeatureStep);
			const [total, name, names] = await Promise.all(
				["read.total", "read.name", "read.names"].map((term) => variables.resolveVariable({ term, origin: Origin.defined }, mockFeatureStep)),
			);
			expect([total?.domain, total?.value]).toEqual([DOMAIN_NUMBER, 42]);
			expect([name?.domain, name?.value]).toEqual([DOMAIN_STRING, "a"]);
			expect([names?.domain, names?.value]).toEqual([DOMAIN_JSON, ["a", "b"]]);
		});

		it("navigates into JSON-stored objects", async () => {
			await variables.setJSON("result", { total: 42, vertices: [] }, Origin.var, mockFeatureStep);
			const resolved = await variables.resolveVariable({ term: "result.total", origin: Origin.defined }, mockFeatureStep);
			expect(String(resolved.value)).toBe("42");
			expect(resolved.origin).toBe(Origin.var);
		});

		it("navigates nested paths", async () => {
			await variables.setJSON("data", { vertex: { subject: "Hello", nested: { flag: true } } }, Origin.var, mockFeatureStep);
			const resolved = await variables.resolveVariable({ term: "data.vertex.subject", origin: Origin.defined }, mockFeatureStep);
			expect(String(resolved.value)).toBe("Hello");
		});

		it("doesn't resolve a path that names a field its variable doesn't have, and states the fields it has", async () => {
			await variables.setJSON("data", { vertex: { subject: "Hello" } }, Origin.var, mockFeatureStep);
			const resolved = await variables.resolveVariable({ term: "data.vertex.missing", origin: Origin.defined }, mockFeatureStep);
			expect(resolved.value).toBeUndefined();
			expect(await variables.unsetReason("data.vertex.missing")).toBe("data.vertex doesn't have missing; it has subject");
		});

		it("prefers full key over dot-path when both exist", async () => {
			// Stepper-scoped variable like "WebPlaywright.currentURI"
			await variables.setForStepper(
				"WebPlaywright",
				{ term: "currentURI", value: "http://example.com", domain: DOMAIN_STRING, origin: Origin.var },
				{ in: "test", seq: [1], when: "test" },
			);
			const resolved = await variables.resolveVariable({ term: "WebPlaywright.currentURI", origin: Origin.defined }, mockFeatureStep);
			expect(resolved.value).toBe("http://example.com");
		});

		it("works with Origin.var", async () => {
			await variables.setJSON("info", { count: 7 }, Origin.var, mockFeatureStep);
			const resolved = await variables.resolveVariable({ term: "info.count", origin: Origin.var }, mockFeatureStep);
			expect(String(resolved.value)).toBe("7");
		});
	});
	describe("a literal, an environment variable's value and a runtime argument", () => {
		it("are coerced by the parameter's domain", async () => {
			const { envVariables } = world.options;
			if (!envVariables) throw new Error("the test world doesn't hold environment variables");
			envVariables.PORT = "8080";
			const argued = { ...mockFeatureStep, runtimeArgs: { port: "8080" } };
			const read = await Promise.all([
				variables.resolveVariable({ term: "8080", origin: Origin.quoted, domain: DOMAIN_NUMBER }, mockFeatureStep),
				variables.resolveVariable({ term: "PORT", origin: Origin.env, domain: DOMAIN_NUMBER }, mockFeatureStep),
				variables.resolveVariable({ term: "port", origin: Origin.defined, domain: DOMAIN_NUMBER }, argued),
			]);
			expect(read.map(({ value, domain }) => ({ value, domain }))).toEqual(Array(3).fill({ value: 8080, domain: DOMAIN_NUMBER }));
		});
	});

	describe("an environment variable's value", () => {
		it.each([Origin.env, Origin.defined])("is read as a confidential record is, where a statement names it by its %s term", async (origin) => {
			world.options.envVariables = { MAIL_PASSWORD: "the operator's own" };
			const named = () => variables.resolveVariable({ term: "MAIL_PASSWORD", origin, domain: DOMAIN_STRING }, mockFeatureStep, { secure: true });
			const read = (level: Visibility) => runReadingAt(level, named);
			expect((await read(Access.confidential)).value, "a call that reads confidential records").toBe("the operator's own");
			expect((await read(Access.unrestricted)).value, "a call that reads unrestricted records alone").toBeUndefined();
			const confined = callerAt({ held: [readAction(Access.confidential)], principal: undefined, reads: [NOTE_LABEL] });
			expect((await runInCall(confined, named)).value, "a call that reads the confidential records of one type alone").toBeUndefined();
			await runReadingAt(Access.unrestricted, async () => await expect(variables.interpolate("{MAIL_PASSWORD}")).rejects.toThrow(placeholderUnsetSaid("MAIL_PASSWORD")));
		});
	});

	it("gives an environment's secret to the instance's own feature, and refuses it to a person, an agent and a model's turn that hold every action", async () => {
		world.options.envVariables = { MAIL_PASSWORD: "the operator's own" };
		const readAs = (domain: string) => () => variables.resolveVariable({ term: "MAIL_PASSWORD", origin: Origin.defined, domain }, mockFeatureStep, { secure: true });
		expect((await readAs(DOMAIN_STRING)()).value).toBe("the operator's own");
		const [principal, held] = ["did:key:zCaller", [EVERY_ACTION]];
		const callers = { person: personCall(principal, held), agent: callerAt({ principal, held }), "a model's turn": attributedCall(callOfTest(), "urn:agent:model") };
		for (const [caller, call] of Object.entries(callers)) {
			// A password isn't a number, and the refusal of its coercion would quote it, so it is refused as a secret first.
			for (const domain of [DOMAIN_STRING, DOMAIN_NUMBER]) await expect(runInCall(call, readAs(domain)), caller).rejects.toMatchObject(fieldRefusal("MAIL_PASSWORD", SECRET_ISSUE));
		}
	});

	it("gives a caller its own argument for a parameter named as a secret", async () => {
		const argued = { ...mockFeatureStep, runtimeArgs: { password: "the caller's own" } };
		const outside = callerAt({ held: [readAction(Access.confidential)], principal: undefined });
		for (const origin of [Origin.var, Origin.defined]) {
			const read = () => variables.resolveVariable({ term: "password", origin, domain: DOMAIN_STRING }, argued, { secure: true });
			expect((await runInCall(outside, read)).value, origin).toBe("the caller's own");
		}
	});

	describe("a variable whose name the environment holds", () => {
		it("isn't set by any caller, so the name has one value for every reader", async () => {
			world.options.envVariables = { MAIL_PASSWORD: "the operator's own" };
			const set = () => variables.set({ term: "MAIL_PASSWORD", value: "another", domain: DOMAIN_STRING, origin: Origin.var }, { in: "set it", seq: [1], when: "test" });
			for (const level of [Access.confidential, Access.unrestricted]) await expect(runReadingAt(level, set), level).rejects.toThrow(environmentVariableRefusal("MAIL_PASSWORD"));
		});
	});

	describe("a call from outside that doesn't read confidential records", () => {
		const outside = callerAt({ held: [readAction(Access.unrestricted)], principal: "did:key:zAgent" });
		const at = { in: "test", seq: [1], when: "test" };
		const set = (term: string, value: string, stated: Partial<TStepValue> = {}) => variables.set({ term, value, domain: DOMAIN_STRING, origin: Origin.var, ...stated }, at);

		it("leaves a secret's value as it was where its set is refused, for a secret its name marks and for one built from a secret", async () => {
			await set("adminPassword", "the instance's");
			await set("connection", "built from the instance's", { secret: true });
			for (const [term, value] of [
				["adminPassword", "the instance's"],
				["connection", "built from the instance's"],
			] as const) {
				await expect(
					runInCall(outside, () => set(term, "the caller's")),
					term,
				).rejects.toThrow();
				expect(await variables.get(term, true), term).toBe(value);
			}
		});
	});

	describe("a bare word", () => {
		const WAY = "test-way";
		const resolveBare = (term: string) => variables.resolveVariable({ term, origin: Origin.defined, domain: WAY }, mockFeatureStep);
		beforeEach(() => {
			world.domains[WAY] = withResolvedOrigin(
				declareDomain({ selectors: [WAY], schema: z.enum(["placeholder", "role"]), values: ["placeholder", "role"], coerce: (p) => p.value, description: "a way to find" }),
				resolveOrigin,
			);
		});

		it("is the value of its parameter's own domain it names", async () => {
			expect(await resolveBare("placeholder")).toMatchObject({ value: "placeholder", domain: WAY });
		});

		it("is the type a record persists as, where its parameter names a type and a declared type is named", async () => {
			const NOTE = "note";
			registerDomains(world, [
				[
					declareDomain({
						selectors: [NOTE],
						schema: z.object({ id: z.string() }),
						description: "a note",
						topology: { persistedAs: "Note", identity: MADE_HERE, accessLevel: Access.confidential, id: "id", properties: {} },
					}),
				],
			]);
			const resolveType = (term: string) => variables.resolveVariable({ term, origin: Origin.defined, domain: DOMAIN_PERSISTED_TYPE }, mockFeatureStep);
			expect(await resolveType("Note")).toMatchObject({ value: "Note", domain: DOMAIN_PERSISTED_TYPE });
			expect((await resolveType("Nowhere")).value, "an undeclared word").toBeUndefined();
		});

		it("is the words its line writes where its parameter's domain is written, even where they name a variable", async () => {
			const NOTE = "written-note";
			registerDomains(world, [[declareDomain({ selectors: [NOTE], schema: z.string(), written: true, description: "a note as its line writes it" })]]);
			await variables.set({ term: "role", value: "placeholder", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [0], when: "test" });
			expect(await variables.resolveVariable({ term: "role", origin: Origin.defined, domain: NOTE }, mockFeatureStep)).toMatchObject({ value: "role", domain: NOTE });
		});

		it("isn't a value where it doesn't name one of its domain's, and a variable of that name where one is set", async () => {
			expect((await resolveBare("nowhere")).value).toBeUndefined();
			await variables.set({ term: "role", value: "placeholder", domain: WAY, origin: Origin.var }, { in: "test", seq: [0], when: "test" });
			expect((await resolveBare("role")).value, "a variable is read as a variable").toBe("placeholder");
		});
	});

	describe("a domain's members", () => {
		const COUNTED = "counted";
		const UNINDEXED = "unindexed";
		const ITEMS = [
			{ id: "a", kind: "x", n: 1 },
			{ id: "b", kind: "y", n: 2 },
		];
		/** Registers a domain whose read applies the query's filters, as a store does, and holds each query it read. */
		const registerCounted = (selector: string, indexed?: string[]) => {
			const read: TListQuery[] = [];
			const members: TDomainMembers = {
				...(indexed === undefined ? {} : { indexed }),
				read: (_world, _endedBy, query) => {
					read.push(query);
					return Promise.resolve(ITEMS.filter((item) => (query.filters === undefined ? [] : query.filters).every((filter) => satisfies(item[filter.predicate as "kind"], filter))));
				},
			};
			registerDomains(world, [[declareDomain({ selectors: [selector], schema: z.string(), description: "counted members", members })]]);
			return read;
		};
		const kindX: TListStage = { listing: whoseItems("kind", { operator: "eq", value: "x" }), query: whoseQuery("kind", { operator: "eq", value: "x" }) };

		it("reaches the read with a combinator's filter of an indexed field, which the store applies", async () => {
			const read = registerCounted(COUNTED, ["kind"]);
			expect((await variables.getDomainMembers(COUNTED, 0, [kindX])).items).toEqual([ITEMS[0]]);
			expect(read, "the read takes the filter").toEqual([{ filters: [{ predicate: "kind", operator: "eq", value: "x" }] }]);
		});

		it("refuses a filter of a field the domain doesn't index, and applies each listing to members a read that doesn't take a query returns", async () => {
			registerCounted(COUNTED, ["n"]);
			await expect(variables.getDomainMembers(COUNTED, 0, [kindX])).rejects.toThrow(unindexedMembersRefusal(COUNTED, ["kind"], ["n"]));
			const read = registerCounted(UNINDEXED);
			expect((await variables.getDomainMembers(UNINDEXED, 0, [kindX])).items).toEqual([ITEMS[0]]);
			expect(read, "a read without an index takes an empty query").toEqual([{}]);
		});

		it("are a domain's values, each an item of its id, where the domain doesn't read members", async () => {
			registerDomains(world, [[declareDomain({ selectors: ["citrus"], schema: z.string(), values: ["lemon", "lime"], description: "citrus" })]]);
			expect((await variables.getDomainMembers("citrus", 0, [])).items).toEqual([{ id: "lemon" }, { id: "lime" }]);
		});

		it("are the store's records of a domain whose topology persists a type, read through the store that holds them", async () => {
			registerDomains(world, [
				[
					declareDomain({
						selectors: ["persisted-note"],
						schema: z.object({ id: z.string(), kind: z.string().optional() }),
						description: "a persisted note",
						topology: { persistedAs: "PersistedNote", identity: MADE_HERE, accessLevel: Access.unrestricted, id: "id", properties: { kind: LinkRelations.NAME.rel } },
					}),
				],
			]);
			const held = [
				{ "@id": "PersistedNote/n1", id: "n1", kind: "x" },
				{ "@id": "PersistedNote/n2", id: "n2", kind: "y" },
			];
			const queries: unknown[] = [];
			const backing = {
				merge: () => Promise.resolve(),
				readRecords: (query: unknown) => {
					queries.push(query);
					return Promise.resolve({ vertices: held, total: held.length, saturated: false, order: [] });
				},
			};
			const store = variables.getStore();
			if (!(store instanceof QuadStore)) throw new Error("the variables' store isn't a QuadStore");
			await store.registerStore(backing as unknown as IQuadStore, ["PersistedNote"]);
			const { items } = await variables.getDomainMembers("persisted-note", 0, []);
			expect(items).toEqual(held);
			expect(queries, "the read names the persisted type").toMatchObject([{ label: "PersistedNote", accessLevel: AccessQuery.all }]);
		});

		it("holds every record of a type, past the first page a read returns, and as many as the list states where it states a limit", async () => {
			const PAGED = "PagedNote";
			registerDomains(world, [
				[
					declareDomain({
						selectors: ["paged-note"],
						schema: z.object({ id: z.string() }),
						description: "a note past the first page",
						topology: { persistedAs: PAGED, identity: MADE_HERE, accessLevel: Access.unrestricted, id: "id", properties: {} },
					}),
				],
			]);
			const count = PAGE_ROWS + 1;
			for (let note = 1; note <= count; note++) await world.shared.getStore().merge({ "@type": PAGED, id: `n${note}`, accessLevel: Access.unrestricted });
			expect((await variables.getDomainMembers("paged-note", 0, [])).items).toHaveLength(count);
			expect((await variables.getDomainMembers("paged-note", 0, [{ listing: limitedItems(2), query: { limit: 2 } }])).items).toHaveLength(2);
		});
	});

	describe("a dot path", () => {
		it("reads a field of the item a quantifier binds, before a stored variable of the same name", async () => {
			await variables.set({ term: "step", value: JSON.stringify({ called: "stored" }), domain: DOMAIN_JSON, origin: Origin.var }, { in: "test", seq: [0], when: "test" });
			const bound = { ...mockFeatureStep, runtimeArgs: { step: "0.1" }, boundItems: { step: { id: "0.1", called: "Bound.step", duration: 3 } } };
			expect((await variables.resolveVariable({ term: "step.called", origin: Origin.defined }, bound)).value).toBe("Bound.step");
			expect((await variables.resolveVariable({ term: "step.duration", origin: Origin.defined }, bound)).value).toBe(3);
			expect((await variables.resolveVariable({ term: "step.called", origin: Origin.defined }, mockFeatureStep)).value).toBe("stored");
		});

		it("reads a field of the record whose id, as the quoted term of a CURIE, holds a quote", async () => {
			const name = 'the "wide" view';
			await variables.set({ term: name, value: "drawn", domain: DOMAIN_STRING, origin: Origin.var }, { in: "test", seq: [0], when: "test" });
			expect((await variables.resolveVariable({ term: `${SHARED_GRAPH}:${quotedTerm(name)}.value`, origin: Origin.defined }, mockFeatureStep)).value).toBe("drawn");
		});

		it("reads a field of the record a CURIE names in the store that the statement names, where the default store holds another record of that id", async () => {
			const [step, path] = [formatRecordName({ actuality: actualityFeatureOf(world.tag), path: [0, 1] }), "stepText"];
			await writeStepRecord(variables.getStore(), step, 0, { [path]: "in the default store" });
			await writeStepRecord(variables.openNamedStore("apart"), step, 0, { [path]: "in the named store" });
			const read = async () => (await variables.resolveVariable({ term: `${SEQ_PATH_LABEL}:"${step}".${path}`, origin: Origin.defined }, mockFeatureStep)).value;
			expect([await read(), await runInCall(callOfTest(), () => runAtStore("apart", read))]).toEqual(["in the default store", "in the named store"]);
		});

		it("reads a field of the record a CURIE names, with a quoted id that holds dots, and refuses a field its domain doesn't declare", async () => {
			const step = formatRecordName({ actuality: actualityFeatureOf(world.tag), path: [0, 1] });
			await writeStepRecord(variables.getStore(), step, 0, { stepText: "passes" });
			expect((await variables.resolveVariable({ term: `${SEQ_PATH_LABEL}:"${step}".stepText`, origin: Origin.defined }, mockFeatureStep)).value).toBe("passes");
			const state = async (path: string) => (await variables.resolveVariable({ term: `${SEQ_PATH_LABEL}:"${step}".${path}`, origin: Origin.defined }, mockFeatureStep)).value;
			expect(await state("stale.invalidation"), "a record no invalidation names reads as current").toBeNull();
			expect(await state("corrected.correction"), "a record of a type without a claim holds no correction").toBeNull();
			await expect(variables.resolveVariable({ term: `${SEQ_PATH_LABEL}:"${step}".nothing`, origin: Origin.defined }, mockFeatureStep)).rejects.toThrow(
				noPropertyRefusal(SEQ_PATH_LABEL, "nothing"),
			);
		});
	});
});
