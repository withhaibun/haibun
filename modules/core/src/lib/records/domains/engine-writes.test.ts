import { describe, expect, it } from "vitest";
import { Access } from "../../domains/resources.js";
import { AccessQuery } from "../../domains/access-levels.js";
import { VERDICT } from "../../domains/protocol.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { typeCollectionRemedy } from "../../domains/typed-links.js";
import { EXPR } from "../../steps/domains/statement-ast.js";
import { carriedRefusal } from "../../transport/domains/rpc-wire.js";
import { OPEN_TEST_LEVELS, storeOfDomains } from "../../test/declared-types.js";
import { registeredWaypointQuery, rootInvalidation, waypointQueryIdOf } from "../derivations/dependencies.js";
import { writeAll } from "../pipelines/write-many.js";
import { recordOf } from "../pipelines/record-reads.js";
import { ENGINE_WRITE_ISSUE, runEngineWrite, runOutsideEngineWrite } from "./engine-writes.js";
import { INVALIDATION_DOMAINS, INVALIDATION_LABEL, STANDING_QUERY_LABEL } from "./invalidation.js";
import { NODE_KEY, WRITE_VERB } from "./unit.js";

const AT = new Date("2026-12-07T00:00:00.000Z");
const OUTCOME = "a page is held";
const STATEMENT = { statement: { functor: "pages_held", args: [{ name: "type", expr: { kind: EXPR.literal, text: "Page" } }], options: [] }, line: 'list "Page"' };
const ID = waypointQueryIdOf(OUTCOME, Access.private);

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
	it("refuses a generic write, merge, quad write and removal of a standing query or an invalidation, and writes each on the engine's path", async () => {
		const store = storeOfDomains(INVALIDATION_DOMAINS, OPEN_TEST_LEVELS);
		await runEngineWrite(() => writeAll(store, [{ verb: WRITE_VERB.merge, node: registeredWaypointQuery(OUTCOME, STATEMENT, Access.private, AT) }]));
		const forged = { [NODE_KEY.type]: STANDING_QUERY_LABEL, id: ID, accessLevel: Access.private, verdict: VERDICT.proved, readKeys: [] };
		const refused = { refused: { cause: REFUSAL_CAUSE.invalid, field: NODE_KEY.type, issue: ENGINE_WRITE_ISSUE }, remedy: typeCollectionRemedy(STANDING_QUERY_LABEL) };
		expect(await refusalOf(() => store.merge(forged)), "a merge of a verdict").toEqual(refused);
		const [written] = await store.writeMany([{ verb: WRITE_VERB.merge, node: forged }]);
		expect(written, "a unit of a write of several").toMatchObject({ caused: refused });
		expect(
			await refusalOf(() =>
				store.setMany([{ subject: ID, predicate: "verdict", object: VERDICT.proved, namedGraph: STANDING_QUERY_LABEL, timestamp: 0, accessLevel: Access.private }]),
			),
			"a quad",
		).toEqual(refused);
		expect(await refusalOf(() => store.remove({ label: STANDING_QUERY_LABEL, id: ID })), "a removal").toEqual(refused);
		expect(await refusalOf(() => store.merge(rootInvalidation({ label: "Page", id: "p1" }, AT, Access.private))), "an invalidation").toMatchObject({
			remedy: typeCollectionRemedy(INVALIDATION_LABEL),
		});
		expect(await recordOf(store, STANDING_QUERY_LABEL, ID, AccessQuery.all), "the registration as the engine wrote it").not.toHaveProperty("verdict");
		await runEngineWrite(() => runOutsideEngineWrite(async () => expect(await refusalOf(() => store.merge(forged)), "a step the engine runs").toEqual(refused)));
		await runEngineWrite(() => store.merge(forged));
		expect(await recordOf(store, STANDING_QUERY_LABEL, ID, AccessQuery.all), "the engine's own write").toMatchObject({ verdict: VERDICT.proved });
	});
});
