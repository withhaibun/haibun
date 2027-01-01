/** What a record states of the models that took part in it where the store that holds it doesn't hold what it links, as a store whose rows were removed outside haibun does. */
import { describe, expect, it } from "vitest";
import { VERDICT } from "../../domains/protocol.js";
import { INFLUENCE_LABEL, LinkRelations, NOTE_LABEL } from "../../domains/resources.js";
import { recordIri } from "../derivations/record-iri.js";
import { DERIVATION_UNREAD } from "../domains/individual-with-edges.js";
import { NODE_KEY, referenceTo, type TRecordName } from "../domains/unit.js";
import { Influences } from "./influences.js";
import type { TRecordReader } from "./record-reads.js";

const LINKING = { "@id": recordIri(NOTE_LABEL, "n-1"), [NODE_KEY.type]: NOTE_LABEL, id: "n-1", [LinkRelations.QUALIFIED_INFLUENCE.rel]: referenceTo(INFLUENCE_LABEL, "lost") };
/** A store that holds the one note, whose influence it doesn't hold. */
const store: TRecordReader = {
	readRecords: ({ label, named }) => {
		const vertices = [LINKING].filter((record) => record[NODE_KEY.type] === label && named?.includes(record.id));
		return Promise.resolve({ vertices, total: vertices.length, saturated: false, order: [] });
	},
};
const named = (id: string): TRecordName => ({ label: NOTE_LABEL, id });

describe("a record whose influence, or which itself, the store doesn't hold", () => {
	it("is one that it isn't known whether a model took part in, and counts as one that a turn that reads above unrestricted wrote", async () => {
		const influences = new Influences(store);
		for (const id of ["n-1", "n-unheld"]) {
			expect(await influences.of([named(id)]), id).toEqual([{ verdict: VERDICT.unknown, unread: DERIVATION_UNREAD.unreadable }]);
			expect(await influences.ofTurnAboveOutside([named(id)]), id).toBe(true);
		}
	});
});
