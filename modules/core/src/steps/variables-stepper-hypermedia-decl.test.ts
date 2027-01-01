import { beforeAll, describe, it, expect } from "vitest";
import { passWithDefaults, warmPipeline } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import { Access, AccessQuery, LinkRelations, RECORD_PREFIX } from "../lib/domains/resources.js";
import * as z from "zod";
import { DOMAIN_LABEL, DomainRecordSchema } from "../lib/records/domains/domain-record.js";
import { AS_NAME, SCHEMA_IS_PART_OF } from "../lib/domains/vocabularies.js";
import { DECLARATION_ISSUE, DECLARE_FIELD } from "../lib/actuality/pipelines/declared-types.js";
import { tagUnclaimedRefusal } from "../lib/domains/context-terms.js";
import { prefixNamedRefusal } from "../lib/domains/declared-names.js";
import { buildConcernCatalog } from "../lib/domains/hypermedia.js";

/** The topology of the domain `key`, as its Domain record states it. */
const TopologySchema = z.object({
	persistedAs: z.string(),
	id: z.string(),
	edges: z.record(z.string(), z.object({ range: z.string(), rel: z.string() })),
	sortColumns: z.record(z.string(), z.string()).optional(),
});
async function topologyOf(res: Awaited<ReturnType<typeof passWithDefaults>>, key: string): Promise<z.infer<typeof TopologySchema>> {
	const record = await res.world.shared.getStore().readRecord({ label: DOMAIN_LABEL, schema: DomainRecordSchema }, key, AccessQuery.all);
	return TopologySchema.parse(record?.topology);
}

beforeAll(warmPipeline);

describe("declare type {domain} by, declare a hypermedia domain, which its Domain record states", () => {
	it("prose form registers a domain with vertex topology", async () => {
		const res = await passWithDefaults(
			`declare type Recipe by id, with name, stored at confidential
declare type Ingredient by id, with name, used in Recipe, stored at confidential`,
			[VariablesStepper, LogicStepper],
		);
		expect(res.ok).toBe(true);
		const t = await topologyOf(res, "ingredient");
		expect(t.persistedAs).toBe("Ingredient");
		expect(t.id).toBe("id");
		expect(t.edges.usedIn).toEqual({ range: "Recipe", rel: "isPartOf" });
		expect(t.sortColumns).toEqual({ name: "TEXT" });
	});

	it("JSON-LD form registers the same topology", async () => {
		const jsonld = JSON.stringify({
			"@context": { id: "@id", name: AS_NAME, usedIn: { "@id": SCHEMA_IS_PART_OF, range: "Recipe" } },
			"@queryable": ["name"],
			"@accessLevel": Access.confidential,
		});
		const res = await passWithDefaults(
			`declare type Recipe by id, with name, stored at confidential
declare type Ingredient by ${jsonld}`,
			[VariablesStepper, LogicStepper],
		);
		expect(res.ok).toBe(true);
		expect((await topologyOf(res, "ingredient")).edges.usedIn?.range).toBe("Recipe");
	});

	it("refuses a type that doesn't state the storage level of its records, in either form", async () => {
		const prose = await passWithDefaults("declare type Recipe by id, with name", [VariablesStepper, LogicStepper]);
		expect(prose.ok).toBe(false);
		expect(JSON.stringify(prose.failure)).toContain(`spec is invalid: ${DECLARATION_ISSUE.storageLevel}`);
		const jsonld = await passWithDefaults(`declare type Recipe by ${JSON.stringify({ "@context": { id: "@id", name: AS_NAME } })}`, [VariablesStepper, LogicStepper]);
		expect(jsonld.ok).toBe(false);
		expect(JSON.stringify(jsonld.failure)).toContain("@accessLevel");
	});

	it("states the declared types it doesn't share a record with, and refuses one that isn't declared", async () => {
		const res = await passWithDefaults(
			`declare type Recipe by id, with name, stored at confidential
declare type Ingredient by id, with name, disjoint with Recipe, stored at confidential`,
			[VariablesStepper, LogicStepper],
		);
		expect(res.ok).toBe(true);
		const declared = z.object({ disjointWith: z.array(z.string()) });
		const record = await res.world.shared.getStore().readRecord({ label: DOMAIN_LABEL, schema: DomainRecordSchema }, "ingredient", AccessQuery.all);
		expect(declared.parse(record?.topology).disjointWith).toEqual(["Recipe"]);
		const refused = await passWithDefaults("declare type Ingredient by id, with name, disjoint with Nonesuch, stored at confidential", [VariablesStepper, LogicStepper]);
		expect(refused.ok).toBe(false);
		expect(JSON.stringify(refused.failure)).toContain("@disjointWith is invalid: undeclared-type");
	});

	it("refuses a name the served context binds, a name another type has and a field the catalog can't state, and the declared types stay as they were", async () => {
		const recipe = "declare type Recipe by id, with name, stored at confidential";
		const spec = (context: object) => JSON.stringify({ "@context": { id: "@id", ...context }, "@accessLevel": Access.confidential });
		for (const [declaration, field, refusal] of [
			[`declare type ${RECORD_PREFIX} by id, with name, stored at confidential`, DECLARE_FIELD.domain, prefixNamedRefusal(RECORD_PREFIX, RECORD_PREFIX, [RECORD_PREFIX])],
			[`declare type Dish by ${spec({ [RECORD_PREFIX]: AS_NAME })}`, DECLARE_FIELD.spec, prefixNamedRefusal("Dish", "dish", [RECORD_PREFIX])],
			[`declare type Dish by ${spec({ name: LinkRelations.TAG.uri })}`, DECLARE_FIELD.spec, tagUnclaimedRefusal("Dish", "dish", "name", LinkRelations.NAME)],
		] as const) {
			const res = await passWithDefaults(`${recipe}\n${declaration}`, [VariablesStepper, LogicStepper]);
			expect(res.ok, declaration).toBe(false);
			expect(JSON.stringify(res.failure), declaration).toContain(JSON.stringify(`${field} is invalid: ${refusal}`).slice(1, -1));
			expect(Object.keys(buildConcernCatalog(res.world.domains, []).persisted), "the catalog states the types declared before it").toContain("Recipe");
		}
	});

	it("rejects a duplicate declaration", async () => {
		const res = await passWithDefaults(
			`declare type Recipe by id, with name, stored at confidential
declare type Recipe by id, with name, stored at confidential`,
			[VariablesStepper, LogicStepper],
		);
		expect(res.ok).toBe(false);
	});
});
