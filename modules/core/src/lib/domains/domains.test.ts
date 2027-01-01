import { MAKER, PROPERTY_HOLDS } from "./domain-topology.js";
import { MADE_HERE } from "./record-identity.js";
import { beforeAll, describe, it, expect } from "vitest";
import { failWithDefaults, getDefaultWorld, passWithDefaults, TEST_BASE_OPTIONS, warmSteppers } from "../test/lib.js";
import { LogicStepper } from "../test/logic-stepper.js";
import VariablesStepper from "../../steps/variables-stepper.js";
import Haibun from "../../steps/haibun-stepper.js";
import WayfareStepper from "../../steps/wayfare-stepper.js";
import * as z from "zod";
import { readDeclarationsOf } from "../records/derivations/read-records.js";
import {
	DOMAIN_ACTIONS,
	DOMAIN_DURATION,
	DOMAIN_HYPERMEDIA_DECLARATION,
	DOMAIN_STEP_PATH,
	MAX_GLOB_WILDCARDS,
	globSource,
	globWildcardsRefusal,
	emptyDescriptionRefusal,
	hostOnlyRequiredRefusal,
	openAuthorityRefusal,
	openSourceRefusal,
	punnedKeysRefusal,
	redeclaredDomainRefusal,
	sourceMaxBytesRefusal,
	uiComponentNameRefusal,
	outsideIdentityRefusal,
	refDomainKey,
	refTargetOf,
	registerDomains,
	registeredDomain,
	registrationOf,
	toRegisteredDomain,
	LineSchema,
} from "./domains.js";
import { Access, LinkRelations, OutsideIdentityPart, PersistedVertexSchema, type THypermediaTopology, type TPropertyDef, type TDomainDefinition } from "./resources.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { declareDomain } from "./declared-at.js";
import { FEATURE_HEADING } from "./feature-headings.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "./references.js";
import { notLengthOfTimeRefusal, notStepPathRefusal } from "./value-schemas.js";
import { EMPTY_DECLARATION_SAID } from "../pipelines/core-domains.js";

const steppers = [VariablesStepper, Haibun, WayfareStepper, LogicStepper];

beforeAll(() => warmSteppers(steppers));

describe("domains", () => {
	it("sets variable with explicit domain", async () => {
		const feature = { path: "/features/d.feature", content: `given sel as "#login"\nvariable "sel" is "#login"` };
		const res = await passWithDefaults([feature], steppers);
		expect(res.ok).toBe(true);
	});
	it("sets multi word variable with domain", async () => {
		const feature = { path: "/features/d.feature", content: `given sel et poivre as "#login"\nvariable sel et poivre is "#login"` };
		const res = await passWithDefaults([feature], steppers);
		expect(res.ok).toBe(true);
	});

	it("fails on unknown domain in set", async () => {
		const feature = { path: "/features/d.feature", content: 'given x as unknown-domain:"y"' };
		const res = await failWithDefaults([feature], steppers);
		expect(res.ok).toBe(false);
	});

	it("fails on invalid number coercion", async () => {
		const feature = { path: "/features/d.feature", content: "given n as abc" };
		const res = await failWithDefaults([feature], steppers);
		expect(res.ok).toBe(false);
	});

	it("sets variable with json domain", async () => {
		const feature = { path: "/features/d.feature", content: `given data as ${JSON.stringify({ a: 1 })}\nvariable data is ${JSON.stringify({ a: 1 })}` };
		const res = await passWithDefaults([feature], steppers);
		expect(res.ok).toBe(true);
		// ensure the variable was stored with domain json in world.shared
		expect((await res.world.shared.all()).data?.domain).toBe("json");
		const value = await res.world.shared.get("data");
		expect(typeof value).toBe("object");
		expect(value).toEqual({ a: 1 });
	});

	it("Set number", async () => {
		const feature = { path: "/features/d.feature", content: "given Value as 4" };
		const res = await passWithDefaults([feature], steppers);
		expect(res.ok).toBe(true);

		const stepVal = (await res.world.shared.all())["Value"];
		expect(stepVal).toBeDefined();
		expect(stepVal?.domain).toBe("number");
		expect(stepVal?.value).toBe("4");
		const value = await res.world.shared.get("Value");
		expect(typeof value).toBe("number");
		expect(value).toBe(4);
	});

	it("sets a number to its sum and compares it with is", async () => {
		const feature = { path: "/features/d.feature", content: `given counter as 0\ngiven next as counter + 1\nvariable next is 1` };
		const res = await passWithDefaults([feature], steppers);
		expect(res.ok).toBe(true);
	});

	it("sets a number to its sum until the condition joined to it holds, and compares it with is", async () => {
		const feature = {
			path: "/features/d.feature",
			content: `given counter as 0\n${FEATURE_HEADING.wayfare}: Count one more\ngiven counter as counter + 1\nwaypoint the count goes on\nuntil the count goes on and variable counter is 3 within 5s\nvariable counter is 3`,
		};
		const res = await passWithDefaults([feature], steppers);
		expect(res.ok).toBe(true);
	});

	it("fails on invalid json domain", async () => {
		const feature = { path: "/features/d.feature", content: 'given bad as json:"{\\"a\\":1"' }; // missing closing quote / brace
		const res = await failWithDefaults([feature], steppers);
		expect(res.ok).toBe(false);
	});

	describe("$ENV$ vars", () => {
		it("substitutes $TEST_VALUE$", async () => {
			const feature = { path: "/features/b.feature", content: "given fromEnv as $TEST_VALUE$" };
			const res = await passWithDefaults([feature], steppers, { options: { ...TEST_BASE_OPTIONS, envVariables: { TEST_VALUE: "ok" } }, moduleOptions: {} });
			expect(res.ok).toBe(true);
			const check = await passWithDefaults([{ path: "/features/c.feature", content: `given fromEnv as $TEST_VALUE$\nvariable "fromEnv" is "ok"` }], steppers, {
				options: { ...TEST_BASE_OPTIONS, envVariables: { TEST_VALUE: "ok" } },
				moduleOptions: {},
			});
			expect(check.ok).toBe(true);
		});
	});
});

describe("a persisted type's level property", () => {
	const persisted = (properties: Record<string, TPropertyDef>) =>
		toRegisteredDomain(
			declareDomain({
				selectors: ["note"],
				schema: PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string() }),
				description: "A note.",
				topology: {
					persistedAs: "Note",
					identity: MADE_HERE,
					accessLevel: Access.confidential,
					id: "id",
					properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, ...properties },
				},
			}),
			resolveOrigin,
		);

	it("is added where the type is registered, so a declaration doesn't repeat it", () => {
		expect((persisted({}).topology as THypermediaTopology).properties.accessLevel).toBe(LinkRelations.ACCESS_LEVEL.rel);
	});
});

describe("a persisted type's keys", () => {
	it("refuses a key declared as a property and as an edge, naming the type and the key", () => {
		const punned = declareDomain({
			selectors: ["note"],
			schema: PersistedVertexSchema.extend({ id: z.string(), author: z.string() }),
			description: "A note.",
			topology: {
				persistedAs: "Note",
				identity: MADE_HERE,
				accessLevel: Access.confidential,
				id: "id",
				properties: { id: LinkRelations.IDENTIFIER.rel, author: { rel: LinkRelations.ATTRIBUTED_TO.rel, maker: MAKER.source } },
				edges: { author: { range: "Person", maker: MAKER.source } },
			},
		});
		expect(() => toRegisteredDomain(punned, resolveOrigin)).toThrow(punnedKeysRefusal("Note", ["author"]));
	});

	it("refuses a schema that requires a field which a read leaves out, naming the type and the field", () => {
		const placed = (directory: z.ZodType) =>
			declareDomain({
				selectors: ["space"],
				schema: PersistedVertexSchema.extend({ id: z.string(), directory }),
				description: "A space.",
				topology: {
					persistedAs: "Space",
					identity: MADE_HERE,
					accessLevel: Access.confidential,
					id: "id",
					properties: { id: LinkRelations.IDENTIFIER.rel, directory: LinkRelations.HOST_PATH.rel },
				},
			});
		expect(() => toRegisteredDomain(placed(z.string()), resolveOrigin)).toThrow(hostOnlyRequiredRefusal("Space", ["directory"]));
		expect(() => toRegisteredDomain(placed(z.string().optional()), resolveOrigin)).not.toThrow();
	});

	it("refuses a field that states authority or the signer of a document and that any caller could write, and takes it where the field or its type is marked", () => {
		const permit = (allows: TPropertyDef, writtenByEngine?: true) =>
			declareDomain({
				selectors: ["permit"],
				schema: PersistedVertexSchema.extend({ id: z.string(), allows: z.string() }),
				description: "A permit.",
				topology: {
					persistedAs: "Permit",
					identity: MADE_HERE,
					accessLevel: Access.confidential,
					writtenByEngine,
					id: "id",
					properties: { id: LinkRelations.IDENTIFIER.rel, allows },
				},
			});
		for (const { rel } of [LinkRelations.ALLOWED_ACTION, LinkRelations.REVOKED]) {
			expect(() => toRegisteredDomain(permit(rel), resolveOrigin), rel).toThrow(openAuthorityRefusal("Permit", ["allows"]));
			expect(() => toRegisteredDomain(permit({ rel, writtenByEngine: true }), resolveOrigin), rel).not.toThrow();
			expect(() => toRegisteredDomain(permit(rel, true), resolveOrigin), rel).not.toThrow();
		}
		const signer = { rel: LinkRelations.PERFORMED_BY.rel, holds: PROPERTY_HOLDS.address, maker: MAKER.signer };
		expect(() => toRegisteredDomain(permit(signer), resolveOrigin), "a party that a verified document's signer states").toThrow(openAuthorityRefusal("Permit", ["allows"]));
		expect(() => toRegisteredDomain(permit({ ...signer, writtenByEngine: true }), resolveOrigin)).not.toThrow();
	});
});

describe("the source of an outside name", () => {
	it("is a field that the engine alone writes, so a type whose identity names one that any caller could write is refused", () => {
		const parcel = (office: TPropertyDef, writtenByEngine?: true) =>
			declareDomain({
				selectors: ["parcel"],
				schema: PersistedVertexSchema.extend({ id: z.string(), number: z.string().optional(), office: z.string().optional() }),
				description: "A parcel.",
				topology: {
					persistedAs: "Parcel",
					identity: [{ named: "number", by: ["office"] }, { made: true }],
					accessLevel: Access.confidential,
					writtenByEngine,
					id: "id",
					properties: { id: LinkRelations.IDENTIFIER.rel, number: LinkRelations.TAG.rel, office },
				},
			});
		const { rel } = LinkRelations.TAG;
		expect(() => toRegisteredDomain(parcel(rel), resolveOrigin)).toThrow(openSourceRefusal("Parcel", ["office"]));
		expect(() => toRegisteredDomain(parcel({ rel, writtenByEngine: true }), resolveOrigin)).not.toThrow();
		expect(() => toRegisteredDomain(parcel(rel, true), resolveOrigin)).not.toThrow();
	});
});

describe("a persisted type's outside identities", () => {
	const typeOf = (schema: z.ZodType, properties: Record<string, string>) =>
		declareDomain({
			selectors: ["memo"],
			schema,
			description: "A memo.",
			topology: { persistedAs: "Memo", identity: MADE_HERE, accessLevel: Access.confidential, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel, ...properties } },
		});
	const SAME_AS = { sameAs: LinkRelations.SAME_AS.rel };

	it("registers a type that composes the part and declares sameAs, whose records state it", () => {
		const taking = typeOf(PersistedVertexSchema.extend(OutsideIdentityPart.shape).extend({ id: z.string() }), SAME_AS);
		expect(toRegisteredDomain(taking, resolveOrigin).topology).toMatchObject({ properties: SAME_AS });
	});

	it("registers a type without outside identities, which doesn't state sameAs and doesn't declare it", () => {
		const without = typeOf(PersistedVertexSchema.extend({ id: z.string() }), {});
		expect((toRegisteredDomain(without, resolveOrigin).topology as THypermediaTopology).properties.sameAs).toBeUndefined();
	});

	it("refuses a type without outside identities that declares sameAs, so a write that states it has no property to land in", () => {
		expect(() => toRegisteredDomain(typeOf(PersistedVertexSchema.extend({ id: z.string() }), SAME_AS), resolveOrigin)).toThrow(outsideIdentityRefusal("Memo", false));
	});

	it("refuses a type that states sameAs without declaring it", () => {
		expect(() => toRegisteredDomain(typeOf(PersistedVertexSchema.extend(OutsideIdentityPart.shape).extend({ id: z.string() }), {}), resolveOrigin)).toThrow(
			outsideIdentityRefusal("Memo", true),
		);
	});

	it("doesn't give sameAs to every persisted type through the base", () => {
		expect(PersistedVertexSchema.shape).not.toHaveProperty("sameAs");
	});
});

describe("a domain's description", () => {
	const definition = (description: string): TDomainDefinition => declareDomain({ selectors: ["note"], schema: PersistedVertexSchema.extend({ id: z.string() }), description });

	it("refuses a definition whose description is empty or only whitespace, naming its selectors and the remedy", () => {
		expect(() => toRegisteredDomain(definition(""), resolveOrigin)).toThrow(emptyDescriptionRefusal(["note"]));
		expect(() => toRegisteredDomain(definition("   "), resolveOrigin)).toThrow(emptyDescriptionRefusal(["note"]));
	});

	it("registers a definition that states what its values are", () => {
		expect(toRegisteredDomain(definition("A note."), resolveOrigin).description).toBe("A note.");
	});
});

describe("a reference to a record of a type", () => {
	it("is derived for each type a record persists as, one registered as a feature declares it included, and takes a record's id", () => {
		const RECIPE = "recipe";
		const world = getDefaultWorld();
		registerDomains(world, [
			[
				declareDomain({
					selectors: [RECIPE],
					schema: z.object({ id: z.string() }),
					description: "a recipe",
					topology: { persistedAs: "Recipe", identity: MADE_HERE, accessLevel: Access.confidential, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
				}),
			],
		]);
		const ref = registeredDomain(world.domains, refDomainKey(RECIPE), "the test");
		expect(refTargetOf(ref, world.domains)).toBe(RECIPE);
		expect(ref.schema.parse("hummus")).toEqual({ id: "hummus" });
	});

	it("takes an id the type's own id field accepts, whether or not the store holds a record of it, and refuses another", () => {
		const TICKET = "ticket";
		const world = getDefaultWorld();
		registerDomains(world, [
			[
				declareDomain({
					selectors: [TICKET],
					schema: z.object({ id: z.string().regex(/^ticket-/, "isn't a ticket id, which starts with ticket-") }),
					description: "a ticket",
					topology: { persistedAs: "Ticket", identity: MADE_HERE, accessLevel: Access.confidential, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
				}),
			],
		]);
		const ref = registeredDomain(world.domains, refDomainKey(TICKET), "the test");
		expect(ref.schema.parse("ticket-7")).toEqual({ id: "ticket-7" });
		expect(() => ref.schema.parse("7")).toThrow(/isn't a ticket id/);
	});
});

describe("the read declarations of a world's domains", () => {
	it("are derived once, and again after a domain is registered", () => {
		const world = getDefaultWorld();
		const before = readDeclarationsOf(world.domains);
		expect(readDeclarationsOf(world.domains), "a read without a registration between reuses the derivation").toBe(before);
		const registration = registrationOf(world.domains);
		registerDomains(world, [
			[
				declareDomain({
					selectors: ["memo"],
					schema: z.object({ id: z.string() }),
					description: "a memo",
					topology: { persistedAs: "Memo", identity: MADE_HERE, accessLevel: Access.confidential, id: "id", properties: { id: LinkRelations.IDENTIFIER.rel } },
				}),
			],
		]);
		expect(registrationOf(world.domains), "a registration is counted").toBeGreaterThan(registration);
		const after = readDeclarationsOf(world.domains);
		expect(after).not.toBe(before);
		expect(after.types).toContain("Memo");
	});
});

describe("a list a caller gives", () => {
	it("is an array, its JSON text or text separated by commas, and is refused where it doesn't name an action", () => {
		const { schema } = registeredDomain(getDefaultWorld().domains, DOMAIN_ACTIONS, "the test");
		const READ_AND_RUN = [`Read:${Access.confidential}`, "Instance:run"];
		expect(schema.parse(READ_AND_RUN)).toEqual(READ_AND_RUN);
		expect(schema.parse(JSON.stringify(READ_AND_RUN))).toEqual(READ_AND_RUN);
		expect(schema.parse(` Read:${Access.confidential}, Instance:run `)).toEqual(READ_AND_RUN);
		expect(schema.safeParse(" , ").success, "text that doesn't name an action").toBe(false);
		expect(schema.safeParse("[not json").success, "text opening as JSON that isn't JSON").toBe(false);
	});
});

describe("an individual's address", () => {
	it("is the address or its JSON text, and is refused where it doesn't name the type", () => {
		const { schema } = registeredDomain(getDefaultWorld().domains, DOMAIN_INDIVIDUAL_ADDRESS, "the test");
		const ADDRESS = { persistedAs: "Tagging", id: "x" };
		expect(schema.parse(ADDRESS)).toEqual(ADDRESS);
		expect(schema.parse(JSON.stringify(ADDRESS))).toEqual(ADDRESS);
		expect(schema.safeParse(JSON.stringify({ id: "x" })).success, "an address without its type").toBe(false);
	});
});

describe("a step's place and a length of time", () => {
	it("reads a step's place from its sequence path or an id beginning with one, and refuses an id that doesn't name a step", () => {
		const { schema } = registeredDomain(getDefaultWorld().domains, DOMAIN_STEP_PATH, "the test");
		expect(schema.parse("0.1.-5.3")).toEqual([0, 1, -5, 3]);
		expect(schema.parse("0.1.5.3.artifact.0"), "an event's id").toEqual([0, 1, 5, 3]);
		expect(schema.safeParse("artifact.0").error?.issues[0]?.message).toBe(notStepPathRefusal("artifact.0"));
	});

	it("reads seconds and milliseconds as milliseconds, and refuses a length given without a unit", () => {
		const { schema } = registeredDomain(getDefaultWorld().domains, DOMAIN_DURATION, "the test");
		expect(schema.parse("2s")).toBe(2000);
		expect(schema.parse("30 ms")).toBe(30);
		expect(schema.safeParse("2 minutes").error?.issues[0]?.message).toBe(notLengthOfTimeRefusal("2 minutes"));
	});
});

describe("what a variable step writes", () => {
	it("reads a hypermedia declaration trimmed, and refuses an empty one", () => {
		const { schema } = registeredDomain(getDefaultWorld().domains, DOMAIN_HYPERMEDIA_DECLARATION, "the test");
		expect(schema.parse("  id, with name ")).toBe("id, with name");
		expect(schema.safeParse("   ").error?.issues[0]?.message).toBe(EMPTY_DECLARATION_SAID);
	});

	it("compares a variable with a value of any domain, which the variable's domain reads", async () => {
		const set = `declare set colour as "red" and "green"\ngiven a as colour:"red"\ngiven b as colour:"red"\ngiven c as colour:"green"`;
		expect((await passWithDefaults([{ path: "/features/v.feature", content: `${set}\nvariable a is {b}` }], steppers)).ok).toBe(true);
		await failWithDefaults([{ path: "/features/v.feature", content: `${set}\nvariable a is {c}` }], steppers);
	});
});

describe("a source domain's readable properties", () => {
	const withCeiling = (maxBytes: number | undefined) =>
		toRegisteredDomain(
			declareDomain({
				selectors: ["doc"],
				schema: z.string(),
				description: "A document's location.",
				properties: { text: { domain: "text", maxBytes: maxBytes as number, read: async () => "" } },
			}),
			resolveOrigin,
		);

	it("refuses a property that omits maxBytes, naming the property", () => {
		expect(() => withCeiling(undefined)).toThrow(sourceMaxBytesRefusal("doc.text", undefined));
	});

	it("refuses a ceiling that isn't a whole count of bytes above zero, stating it", () => {
		expect(() => withCeiling(0)).toThrow(sourceMaxBytesRefusal("doc.text", 0));
		expect(() => withCeiling(1.5)).toThrow(sourceMaxBytesRefusal("doc.text", 1.5));
	});

	it("holds a property whose ceiling is a whole count above zero", () => {
		expect(withCeiling(1024).properties?.text?.maxBytes).toBe(1024);
	});
});

describe("a domain two steppers declare", () => {
	const shared = declareDomain({ selectors: ["shared-question"], schema: z.string(), description: "a question two conversations take" });

	it("registers once where both declare the one definition", () => {
		const world = getDefaultWorld();
		registerDomains(world, [[{ ...shared, stepperName: "FirstStepper" }], [{ ...shared, stepperName: "SecondStepper" }]]);
		expect(world.domains["shared-question"]?.stepperName).toBe("FirstStepper");
	});

	it("refuses a second declaration with another schema, naming both steppers", () => {
		const world = getDefaultWorld();
		const other = declareDomain({ ...shared, schema: z.number(), stepperName: "SecondStepper" });
		expect(() => registerDomains(world, [[{ ...shared, stepperName: "FirstStepper" }], [other]])).toThrow(
			redeclaredDomainRefusal("shared-question", "FirstStepper", "SecondStepper"),
		);
	});
});

describe("a glob", () => {
	it("matches its literal characters as themselves and a run of wildcards as one wildcard", () => {
		expect(new RegExp(globSource("a.b**c")).test("a.bxyzc")).toBe(true);
		expect(new RegExp(globSource("a.b*c")).test("axbc")).toBe(false);
		expect(globSource("a**b")).toBe(globSource("a*b"));
	});

	it("is refused where it holds more wildcards than a glob holds, naming the limit", () => {
		const most = "*a".repeat(MAX_GLOB_WILDCARDS);
		expect(() => globSource(most)).not.toThrow();
		expect(() => globSource(`${most}*`)).toThrow(globWildcardsRefusal(`${most}*`, MAX_GLOB_WILDCARDS + 1));
	});
});

describe("a domain's UI component", () => {
	it("registers under a custom element's name, and is refused under another, since a page renders the name as markup (review G6)", () => {
		const declared = (component: string): TDomainDefinition =>
			declareDomain({ selectors: [`shown-${component.length}`], schema: z.string(), description: "a shown value", ui: { component, inspects: "a shown value" } });
		registerDomains(getDefaultWorld(), [[declared("shu-shown-value")]]);
		expect(() => registerDomains(getDefaultWorld(), [[declared("img src=x onerror=alert(1)")]])).toThrow(uiComponentNameRefusal("shown-26", "img src=x onerror=alert(1)"));
	});
});

describe("one line of text", () => {
	it("takes text without a control character, and refuses a line break, a carriage return or another control character", () => {
		expect(LineSchema.safeParse("mailto:a@example.org").success).toBe(true);
		for (const broken of ["a\nCLASS:PUBLIC", "a\rCLASS:PUBLIC", "a\u0000b", "a\u007fb"]) expect(LineSchema.safeParse(broken).success, JSON.stringify(broken)).toBe(false);
	});
});
