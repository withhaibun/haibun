// A record of actuality is read the same from what the site served and from what the device holds: the site states an edge as the id it
// reaches, and the device states it as the reference a read states for an edge. Each is one step's position.
import { describe, it, expect } from "vitest";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { LOG_MESSAGE_LABEL } from "@haibun/core/lib/domains/log-message.js";
import { recordTimeRefusal, rowOfRecord } from "./actuality-rows.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { CachedRecordRefused } from "../../domains/refusal.js";

const RUN = "1700000000000-1";
const AT = "2023-11-14T22:13:20.000Z";
const STEP = { id: `${RUN}.0.1.5.3`, stepText: "a step", actionStatus: "passed", accessLevel: "private", level: "info", generatedAtTime: AT, endedAtTime: AT };
const LOGGED = { id: `${RUN}.0.1.5.3@7`, message: "said", level: "info", accessLevel: "private", generatedAtTime: AT };
/** What a row shows of a record, and the record it holds. */
const shown = (label: string, record: Record<string, unknown>) => rowOfRecord(label, record);
const [PARENT, BEFORE] = [`${RUN}.0.1.5`, `${RUN}.0.1.5.2`];

describe("a record of actuality read from what the site served and from what the device holds", () => {
	const served = { ...STEP, isPartOf: PARENT, precededBy: BEFORE };
	const held = { ...STEP, isPartOf: [referenceTo(SEQ_PATH_LABEL, PARENT)], precededBy: [referenceTo(SEQ_PATH_LABEL, BEFORE)] };

	it("is the same step whether its edges are stated as ids or as references", () => {
		expect(shown(SEQ_PATH_LABEL, held)).toEqual(shown(SEQ_PATH_LABEL, served));
	});

	it("is the same logged message whether the step it is part of is stated as an id or as a reference", () => {
		expect(shown(LOG_MESSAGE_LABEL, { ...LOGGED, isPartOf: [referenceTo(SEQ_PATH_LABEL, STEP.id)] })).toEqual(shown(LOG_MESSAGE_LABEL, { ...LOGGED, isPartOf: STEP.id }));
	});

	it("is refused, with the remedy that deletes the device's cache, where an edge reaches more than one record", () => {
		const two = { ...STEP, isPartOf: [referenceTo(SEQ_PATH_LABEL, PARENT), referenceTo(SEQ_PATH_LABEL, BEFORE)] };
		expect(() => rowOfRecord(SEQ_PATH_LABEL, two)).toThrow(CachedRecordRefused);
	});

	it("is refused, naming the field the schema refuses, where a field isn't what the type states", () => {
		expect(() => rowOfRecord(SEQ_PATH_LABEL, { ...served, actionStatus: "nonsense" })).toThrow(SEQ_PATH_FIELD.actionStatus);
	});

	it("is refused, as a time it happened at is, where the time it was recorded at doesn't read as an instant", () => {
		expect(() => rowOfRecord(SEQ_PATH_LABEL, { ...served, recordedAtTime: "yesterday" })).toThrow(recordTimeRefusal(served.id, "yesterday"));
	});
});
