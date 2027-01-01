import { describe, expect, it } from "vitest";
import { Access } from "../../domains/resources.js";
import { AccessQuery } from "../../domains/access-levels.js";
import { VERDICT } from "../../domains/protocol.js";
import { conceptDomainDefinition } from "../../domains/taxonomy-domains.js";
import { RECORD_REL } from "../../domains/call-links.js";
import { LinkRelations } from "../../domains/link-relations.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { REMEDY } from "../../domains/refusal-terms.js";
import { typeCollectionRemedy } from "../../domains/references.js";
import { EXPR } from "../../steps/domains/statement-ast.js";
import { carriedRefusal } from "../../transport/domains/rpc-wire.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { registeredWaypointQuery, rootInvalidation, waypointQueryIdOf } from "../derivations/dependencies.js";
import { statedIdsRefusal } from "../derivations/unit-parts.js";
import { mergeAll } from "../pipelines/write-many.js";
import { recordOf } from "../pipelines/record-reads.js";
import { ENGINE_WRITE_ISSUE, runEngineWrite, runOutsideEngineWrite, runWritingOf, STEPS_WRITE_ISSUE } from "./engine-writes.js";
import { INVALIDATION_DOMAINS, INVALIDATION_LABEL, STANDING_QUERY_LABEL } from "./invalidation.js";
import { NODE_KEY, referenceTo, WRITE_VERB, type TNode } from "./unit.js";

const AT = new Date("2026-12-07T00:00:00.000Z");
const OUTCOME = "a page is held";
const STATEMENT = { statement: { functor: "pages_held", args: [{ name: "type", expr: { kind: EXPR.literal, text: "Page" } }], options: [] }, line: 'list "Page"' };
const ID = waypointQueryIdOf(OUTCOME, Access.confidential);

/** The refusal a write outside the engine's path throws, as its caller reads it. */
const refusalOf = async (write: () => Promise<unknown>) => {
	try {
		await write();
	} catch (caught) {
		return carriedRefusal(caught);
	}
	throw new Error("the write wasn't refused");
};

describe("the engine's write path", () => {
	it("refuses a generic write, merge and removal of a standing query or an invalidation, and writes each on the engine's path", async () => {
		const store = storeOfDomains(INVALIDATION_DOMAINS, OPEN_TEST_LEVELS);
		await runEngineWrite(() => mergeAll(store, [registeredWaypointQuery(OUTCOME, STATEMENT, Access.confidential, AT)]));
		const forged = { [NODE_KEY.type]: STANDING_QUERY_LABEL, id: ID, accessLevel: Access.confidential, verdict: VERDICT.proved, readKeys: [] };
		const refused = { refused: { cause: REFUSAL_CAUSE.invalid, field: NODE_KEY.type, issue: ENGINE_WRITE_ISSUE }, remedy: typeCollectionRemedy(STANDING_QUERY_LABEL) };
		expect(await refusalOf(() => store.merge(forged)), "a merge of a verdict").toEqual(refused);
		const [written] = await store.writeMany([{ verb: WRITE_VERB.merge, node: forged }]);
		expect(written, "a unit of a write of several").toMatchObject({ caused: refused });
		expect(await refusalOf(() => store.remove({ label: STANDING_QUERY_LABEL, id: ID })), "a removal").toEqual(refused);
		for (const graph of [STANDING_QUERY_LABEL, undefined]) expect(await refusalOf(() => store.clear(graph)), `a clear of ${graph ?? "every graph"}`).toEqual(refused);
		expect(await refusalOf(() => store.merge(rootInvalidation({ label: "Page", id: "p1" }, AT, Access.confidential))), "an invalidation").toMatchObject({
			remedy: typeCollectionRemedy(INVALIDATION_LABEL),
		});
		expect(await recordOf(store, STANDING_QUERY_LABEL, ID, AccessQuery.all), "the registration as the engine wrote it").not.toHaveProperty("verdict");
		await runEngineWrite(() => runOutsideEngineWrite(async () => expect(await refusalOf(() => store.merge(forged)), "a step the engine runs").toEqual(refused)));
		await runEngineWrite(() => store.merge(forged));
		expect(await recordOf(store, STANDING_QUERY_LABEL, ID, AccessQuery.all), "the engine's own write").toMatchObject({ verdict: VERDICT.proved });
	});

	it("judges who may write the type, then the keys, then what identifies the record, then its level, in every verb", async () => {
		const store = storeOfDomains([...INVALIDATION_DOMAINS, conceptDomainDefinition], OPEN_TEST_LEVELS);
		const concept = String(conceptDomainDefinition.topology?.persistedAs);
		const undeclared = { toldBy: referenceTo(concept, "other") };
		const every = async (stated: Record<string, unknown>, expected: string) => {
			const node = stated as TNode;
			for (const write of [() => store.create(node), () => store.merge(node), () => store.update(node, null)]) await expect(write()).rejects.toThrow(expected);
		};
		const unidentified = { [NODE_KEY.type]: concept, [NODE_KEY.id]: "a", id: "b" };
		await every({ ...unidentified, [NODE_KEY.type]: STANDING_QUERY_LABEL, ...undeclared }, "is written by the engine");
		await every({ ...unidentified, ...undeclared }, "toldBy");
		await every(unidentified, statedIdsRefusal(concept, "id", "b", "a"));
		await every({ [NODE_KEY.type]: concept, id: "b" }, "accessLevel");
	});

	it("opens a type its own steps write to a write of that type alone, and refuses any other write with one of those steps as its remedy", async () => {
		const WRITERS = ["ConceptStepper-propose", "ConceptStepper-withdraw"] as const;
		const { topology } = conceptDomainDefinition;
		if (topology?.persistedAs === undefined) throw new Error("a concept is a stored type");
		const store = storeOfDomains([...INVALIDATION_DOMAINS, { ...conceptDomainDefinition, topology: { ...topology, writtenByEngine: WRITERS } }], OPEN_TEST_LEVELS);
		const concept = { [NODE_KEY.type]: topology.persistedAs, id: "trust", prefLabel: "trust", generatedAtTime: AT.toISOString(), accessLevel: Access.confidential };
		const refused = { refused: { cause: REFUSAL_CAUSE.invalid, field: NODE_KEY.type, issue: STEPS_WRITE_ISSUE }, remedy: { do: REMEDY.call, step: WRITERS[0] } };
		expect(await refusalOf(() => store.create(concept)), "a generic write").toEqual(refused);
		await expect(store.create(concept), "the message names each step").rejects.toThrow(WRITERS.join(" or "));
		await runWritingOf(topology.persistedAs, () => store.create(concept));
		expect(await refusalOf(() => store.remove({ label: String(topology.persistedAs), id: "trust" })), "a removal").toEqual(refused);
		const forged = { [NODE_KEY.type]: STANDING_QUERY_LABEL, id: ID, accessLevel: Access.confidential, verdict: VERDICT.proved, readKeys: [] };
		expect(await refusalOf(() => runWritingOf(topology.persistedAs, () => store.merge(forged))), "a record of another type on that path").toMatchObject({
			refused: { issue: ENGINE_WRITE_ISSUE },
		});
		const merged = await runWritingOf([topology.persistedAs, STANDING_QUERY_LABEL], () =>
			mergeAll(store, [registeredWaypointQuery(OUTCOME, STATEMENT, Access.confidential, AT), concept]),
		);
		expect(merged, "a write of the two types that its path names").toEqual([ID, concept.id]);
	});

	it("refuses a removal of a record that its type's steps write with the step its records offer to remove them, and leaves the refusal of another write as it is", async () => {
		const [WRITER, REMOVER] = ["ConceptStepper-propose", "ConceptStepper-withdraw"];
		const { topology } = conceptDomainDefinition;
		if (topology?.persistedAs === undefined) throw new Error("a concept is a stored type");
		const links = { [RECORD_REL.remove]: { method: REMOVER, param: "id", summary: "Withdraw the concept" } };
		const marked: typeof topology = { ...topology, links, properties: { ...topology.properties, prefLabel: { rel: LinkRelations.NAME.rel, writtenByEngine: [WRITER] } } };
		const store = storeOfDomains([{ ...conceptDomainDefinition, topology: marked }], OPEN_TEST_LEVELS);
		const [label, id] = [topology.persistedAs, "trust"];
		const concept = { [NODE_KEY.type]: label, id, prefLabel: "trust", generatedAtTime: AT.toISOString(), accessLevel: Access.confidential };
		const refused = { refused: { cause: REFUSAL_CAUSE.invalid, field: "prefLabel", issue: STEPS_WRITE_ISSUE } };
		expect(await refusalOf(() => store.create(concept)), "a write").toEqual({ ...refused, remedy: { do: REMEDY.call, step: WRITER } });
		await runWritingOf(label, () => store.create(concept));
		expect(await refusalOf(() => store.remove({ label, id })), "a removal").toEqual({ ...refused, remedy: { do: REMEDY.call, step: REMOVER } });
		await runWritingOf(label, () => store.remove({ label, id }));
		expect(await recordOf(store, label, id, AccessQuery.all), "a removal on the steps' path").toBeUndefined();
	});
});
