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
import { NODE_KEY, referencedIds } from "../records/domains/unit.js";
import { influencesOf } from "../records/derivations/stated-influences.js";
import { readUpTo, recordOf } from "../records/pipelines/record-reads.js";
import { ENGINE_WRITE_ISSUE } from "../records/domains/engine-writes.js";
import { aStepRecord } from "../test/actuality-records.js";
import { rejectionOf } from "../test/refusals.js";
import { REFUSAL_CAUSE } from "../domains/refusal.js";
import { typeCollectionRemedy } from "../domains/references.js";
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
			runInCall(callerAt({ held: [EVERY_ACTION], principal, turn }), () =>
				served.run({ nodes: [], removes: [], writes: undefined }, () => Promise.resolve(activityInFlight(feature))),
			);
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
		const [own, inTurn] = [await writes(SIBLING), await writes(SIBLING, aTurn(Access.private))];
		const read = Object.fromEntries((await recorded()).map((record) => [record[SEQ_PATH_FIELD.id], referencedIds(record[LinkRelations.QUALIFIED_INFLUENCE.rel])]));
		expect(read).toEqual({ [own]: [], [inTurn]: influencesOf(aTurn(Access.private)).map(({ id }) => id) });
		expect(await writes(SIBLING, { ceiling: Access.private, agents: ["example:other"] }), "another model's turn").not.toBe(inTurn);
		expect(await writes(SIBLING, aTurn(Access.private))).toBe(inTurn);
	});

	it("run within the writes the contract of the caller's own step allows", async () => {
		const { served } = serving();
		const allowed: TStepWrites = { step: "Widgets-make", products: [], changes: [], typeOf: [], unitsGiven: false, refused: [], written: [] };
		const held = await runInCall(callerAt({ held: [EVERY_ACTION], principal: SIBLING }), () =>
			served.run({ nodes: [], removes: [], writes: allowed }, () => Promise.resolve(writesInFlight())),
		);
		expect(held).toBe(allowed);
	});

	it("start one activity where a caller's first writes arrive together", async () => {
		const { writes, recorded } = serving();
		const named = await Promise.all([writes(SIBLING), writes(SIBLING)]);
		expect(new Set(named).size).toBe(1);
		expect((await recorded()).map(({ id }) => id)).toEqual([itemAt(named, 0)]);
	});

	it("carry the records of the caller's own activities alone, which another caller, an unproved one and a caller naming this instance's actuality can't write", async () => {
		const { served, feature, store } = serving();
		const ELSEWHERE = "1700000000000-1.0.1";
		const as = <T>(principal: string | undefined, write: () => Promise<T>) => runInCall(callerAt({ held: [EVERY_ACTION], principal }), write);
		const record = (id: string, performer: string) => ({ ...aStepRecord(id, 0), [SEQ_PATH_EDGE.performedBy]: performer });
		const merging = (id: string, performer: string) => {
			const node = record(id, performer);
			return served.run({ nodes: [node], removes: [], writes: undefined }, () => store().merge(node));
		};
		const removing = (id: string) => served.run({ nodes: [], removes: [{ label: SEQ_PATH_LABEL, id }], writes: undefined }, () => store().remove({ label: SEQ_PATH_LABEL, id }));
		const refused = { refused: { cause: REFUSAL_CAUSE.invalid, field: NODE_KEY.type, issue: ENGINE_WRITE_ISSUE }, remedy: typeCollectionRemedy(SEQ_PATH_LABEL) };
		const performer = async (id: string) => referencedIds((await recordOf(store(), SEQ_PATH_LABEL, id, AccessQuery.all))?.[SEQ_PATH_EDGE.performedBy]);

		expect(await rejectionOf(() => as(undefined, () => merging(ELSEWHERE, SIBLING))), "a caller that proved no key").toEqual(refused);
		await as(SIBLING, () => merging(ELSEWHERE, SIBLING));
		const work = await as(SIBLING, () => served.run({ nodes: [], removes: [], writes: undefined }, () => Promise.resolve(activityInFlight(feature))));
		for (const own of [work, actualityRecordOf(feature), `${feature}.0.9`]) {
			expect(await rejectionOf(() => as(SIBLING, () => merging(own, ANOTHER))), `a record of this instance's actuality, ${own}`).toEqual(refused);
			expect(await rejectionOf(() => as(SIBLING, () => removing(own))), `a removal of ${own}`).toEqual(refused);
		}
		expect(await performer(work), "the caller's work is performed by the principal it proved").toEqual([SIBLING]);
		expect(await rejectionOf(() => as(ANOTHER, () => merging(ELSEWHERE, ANOTHER))), "another caller's change").toEqual(refused);
		expect(await rejectionOf(() => as(ANOTHER, () => removing(ELSEWHERE))), "another caller's removal").toEqual(refused);
		await served.end();
		await as(SIBLING, () => merging(ELSEWHERE, "did:example:device"));
		expect(await performer(ELSEWHERE), "the caller's change, in its next feature").toEqual(["did:example:device"]);
		await as(SIBLING, () => removing(ELSEWHERE));
		expect(await performer(ELSEWHERE)).toEqual([]);
	});
});
