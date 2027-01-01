import { describe, expect, it } from "vitest";
import { actualityFeatureOf, SEQ_PATH_EDGE, SEQ_PATH_FIELD, seqPathDomainDefinition } from "../actuality/domains/seq-path.js";
import { actualityRecordOf, activityInFlight } from "../actuality/domains/step-in-flight.js";
import { EVERY_ACTION } from "../domains/actions.js";
import { callerAt, runInCall, writesInFlight } from "../domains/capability-context.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { itemAt } from "../domains/item-at.js";
import { RECORDED_STATUS } from "../domains/protocol.js";
import { Access, AccessQuery, LinkRelations, SEQ_PATH_LABEL } from "../domains/resources.js";
import type { TTurn } from "../domains/turn.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { MAX_PAGE_ROWS } from "../domains/hypermedia.js";
import { referencedIds } from "../records/domains/unit.js";
import { influencesOf } from "../records/derivations/stated-influences.js";
import { readUpTo } from "../records/pipelines/record-reads.js";
import type { TStepWrites } from "../steps/domains/contract.js";
import { aTurn, getDefaultWorld } from "../test/lib.js";
import { SERVED_WRITES_LINE, ServedWrites } from "./served-writes.js";

const [SIBLING, ANOTHER] = ["did:example:sibling", "did:example:another"];

describe("the writes of callers through a served store", () => {
	const serving = () => {
		const world = getDefaultWorld();
		world.domains = { ...world.domains, ...mapDefinitionsToDomains([seqPathDomainDefinition], resolveOrigin) };
		const served = new ServedWrites(() => world);
		const feature = actualityFeatureOf(world.tag);
		/** The activity a write of `principal` names as its writer. */
		const writes = (principal: string, turn?: TTurn) =>
			runInCall(callerAt({ held: [EVERY_ACTION], principal, turn }), () => served.run(undefined, () => Promise.resolve(activityInFlight(feature))));
		const recorded = () => readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);
		return { served, feature, writes, recorded, store: () => world.shared.getStore() };
	};

	it("are one activity for each caller, which states the principal that caller proved, and end as the feature does", async () => {
		const { served, feature, writes, recorded } = serving();
		const [first, second, other] = [await writes(SIBLING), await writes(SIBLING), await writes(ANOTHER)];
		expect([second === first, other === first], "a caller's writes name one activity, and another caller's name another").toEqual([true, false]);
		const performers = async () => Object.fromEntries((await recorded()).map((record) => [record[SEQ_PATH_FIELD.id], referencedIds(record[SEQ_PATH_EDGE.performedBy])]));
		expect(await performers()).toEqual({ [first]: [SIBLING], [other]: [ANOTHER] });
		await served.end();
		for (const record of await recorded()) {
			expect(record).toMatchObject({ [SEQ_PATH_FIELD.stepText]: SERVED_WRITES_LINE, [SEQ_PATH_FIELD.actionStatus]: RECORDED_STATUS.completed });
			expect(referencedIds(record[SEQ_PATH_EDGE.isPartOf])).toEqual([actualityRecordOf(feature)]);
		}
		expect(await writes(SIBLING), "a write after the end starts another activity").not.toBe(first);
	});

	it("are apart where a caller makes them in a model's turn, in an activity that links the influence of the turn's model", async () => {
		const { writes, recorded } = serving();
		const [own, inTurn] = [await writes(SIBLING), await writes(SIBLING, aTurn(Access.confidential))];
		const read = Object.fromEntries((await recorded()).map((record) => [record[SEQ_PATH_FIELD.id], referencedIds(record[LinkRelations.QUALIFIED_INFLUENCE.rel])]));
		expect(read).toEqual({ [own]: [], [inTurn]: influencesOf(aTurn(Access.confidential)).map(({ id }) => id) });
		expect(await writes(SIBLING, { ceiling: Access.confidential, agents: ["example:other"] }), "another model's turn").not.toBe(inTurn);
		expect(await writes(SIBLING, aTurn(Access.confidential))).toBe(inTurn);
	});

	it("run within the writes the contract of the caller's own step allows", async () => {
		const { served } = serving();
		const allowed: TStepWrites = { step: "Widgets-make", products: [], changes: [], typeOf: [], unitsGiven: false, refused: [], written: [] };
		const held = await runInCall(callerAt({ held: [EVERY_ACTION], principal: SIBLING }), () => served.run(allowed, () => Promise.resolve(writesInFlight())));
		expect(held).toBe(allowed);
	});

	it("start one activity where a caller's first writes arrive together", async () => {
		const { writes, recorded } = serving();
		const named = await Promise.all([writes(SIBLING), writes(SIBLING)]);
		expect(new Set(named).size).toBe(1);
		expect((await recorded()).map(({ id }) => id)).toEqual([itemAt(named, 0)]);
	});
});
