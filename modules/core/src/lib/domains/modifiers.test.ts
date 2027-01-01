import { describe, expect, expectTypeOf, it } from "vitest";
import { getCoreDomains } from "../pipelines/core-domains.js";
import { getDefaultWorld } from "../test/lib.js";
import type { TArgsOf } from "../steps/domains/stepper.js";
import { textDigestOf } from "./body-digest.js";
import { DOMAIN_ACTIONS, DOMAIN_ALLOWED_ACTIONS, DOMAIN_EXPIRY, DOMAIN_INSTANCE_ADDRESS, DOMAIN_REASON, DOMAIN_RESULT_FORMAT, DOMAIN_TEXT_DIGEST } from "./domains.js";
import { REASON_MAX_LENGTH } from "./value-schemas.js";
import { MODIFIER, MODIFIER_ORDER, MODIFIER_USE, modifierGroup, withModifiers } from "./modifiers.js";
import { LinkRelations } from "./link-relations.js";
import * as vocabularies from "./vocabularies.js";
import { Access } from "./access-levels.js";

/** The values each modifier's domain admits and refuses, as section 4.1 of the modifiers' design states its schema. */
const VALUES: Record<keyof typeof MODIFIER, { domain: string; admits: readonly string[]; refuses: readonly string[] }> = {
	replacing: {
		domain: DOMAIN_TEXT_DIGEST,
		admits: [textDigestOf(""), textDigestOf("naïve café")],
		refuses: ["", "Rye is a grass.", `${textDigestOf("")}=`, `sha-256;${textDigestOf("")}`, textDigestOf("").slice(1)],
	},
	because: {
		domain: DOMAIN_REASON,
		admits: ["its key was revoked", "la clé a été révoquée, n° 4", "a".repeat(REASON_MAX_LENGTH)],
		refuses: ["", "   ", "one line\nand another", "a\ttab", "an order a reader\u202E doesn't see", 'x" until "2099-01-01T00:00:00Z', "a".repeat(REASON_MAX_LENGTH + 1)],
	},
	allowing: {
		domain: DOMAIN_ALLOWED_ACTIONS,
		admits: [`Read:${Access.unrestricted}`, `Read:${Access.unrestricted}, Note:create`, `["Read:${Access.unrestricted}"]`],
		refuses: ["", "[]"],
	},
	until: {
		domain: DOMAIN_EXPIRY,
		admits: ["2027-01-01T00:00:00Z", "2027-01-01T00:00:00.000Z", "2027-01-01T02:00:00+02:00"],
		refuses: ["2027-01-01", "2027-01-01T00:00:00", "5m", "tomorrow", ""],
	},
	as: {
		domain: DOMAIN_RESULT_FORMAT,
		admits: ["text/turtle", "application/ld+json", "application/n-quads"],
		refuses: ["turtle", "text/", "/turtle", "text/turtle; charset=utf-8", "text/*", ""],
	},
	at: {
		domain: DOMAIN_INSTANCE_ADDRESS,
		admits: ["https://a.example", "http://localhost:8123"],
		refuses: ["https://a.example:443", "https://a.example/", "https://a.example/path", "a.example", "HTTPS://A.EXAMPLE", "file:///tmp/a", ""],
	},
};

describe("the modifiers", () => {
	const domains = getCoreDomains(getDefaultWorld());
	const declared = Object.values(MODIFIER);

	it("are ordered as the registry declares them", () => {
		expect([...MODIFIER_ORDER]).toEqual(Object.keys(MODIFIER));
	});

	it.each(Object.entries(VALUES))("%s takes a value of its own domain, whose schema admits and refuses what its design states", (name, { domain, admits, refuses }) => {
		const modifier = MODIFIER[name as keyof typeof MODIFIER];
		expect(modifier.domain).toBe(domain);
		const schema = domains[domain]?.schema;
		expect(schema, `core declares the domain ${domain}`).toBeDefined();
		expect(
			admits.filter((value) => !schema?.safeParse(value).success),
			"each of these is admitted",
		).toEqual([]);
		expect(
			refuses.filter((value) => schema?.safeParse(value).success),
			"each of these is refused",
		).toEqual([]);
	});

	it("allowing reads a list as the actions' domain reads it", () => {
		const read = (domain: string) => domains[domain]?.schema.parse(`Read:${Access.unrestricted}, Note:create`);
		expect(read(DOMAIN_ALLOWED_ACTIONS)).toEqual(read(DOMAIN_ACTIONS));
	});

	it("each state a term the vocabularies or the link relations declare", () => {
		const exported = Object.values(vocabularies).flatMap((value) => (typeof value === "string" ? [value] : typeof value === "object" ? Object.values(value) : []));
		const terms = new Set([...exported, ...Object.values(LinkRelations).map(({ uri }) => uri)]);
		expect(declared.filter(({ term }) => !terms.has(term)).map(({ phrase }) => phrase)).toEqual([]);
	});

	it("share no phrase, no slot, no domain and no term", () => {
		for (const part of ["phrase", "slot", "domain", "term"] as const) expect(new Set(declared.map((modifier) => modifier[part])).size, part).toBe(declared.length);
	});
});

describe("a pattern with modifiers", () => {
	it("ends with each modifier's group in the registry's order, whatever order the call states them in", () => {
		const pattern = withModifiers("delegate {actions: text} to {controller: text}", { at: MODIFIER_USE.optional, until: MODIFIER_USE.required, because: MODIFIER_USE.required });
		expect(pattern).toBe("delegate {actions: text} to {controller: text} because {reason: reason} until {expires: expiry}( at {instance: instance-address})?");
		expectTypeOf(pattern).toEqualTypeOf<"delegate {actions: text} to {controller: text} because {reason: reason} until {expires: expiry}( at {instance: instance-address})?">();
	});

	it("states every modifier's group", () => {
		const { required } = MODIFIER_USE;
		const every = { replacing: required, because: required, allowing: required, until: required, as: required, at: required } as const;
		expect(withModifiers("act", every)).toBe(`act${MODIFIER_ORDER.map((name) => modifierGroup(MODIFIER[name], MODIFIER_USE.required)).join("")}`);
		expectTypeOf(
			withModifiers("act", every),
		).toEqualTypeOf<"act replacing {digest: text-digest} because {reason: reason} allowing {actions: allowed-actions} until {expires: expiry} as {format: result-format} at {instance: instance-address}">();
	});

	it("is its base where it takes no modifier", () => {
		expect(withModifiers("show the store", {})).toBe("show the store");
	});

	it("types a required modifier's argument as its domain's value, and an optional modifier's as one a line may leave out", () => {
		const pattern = withModifiers("get {id: text}", { allowing: MODIFIER_USE.required, until: MODIFIER_USE.required, as: MODIFIER_USE.optional });
		expectTypeOf<TArgsOf<typeof pattern>>().toEqualTypeOf<{ id: string; actions: string[]; expires: string } & Partial<{ format: string }>>();
	});
});
