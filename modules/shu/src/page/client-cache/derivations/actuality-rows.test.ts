// A record of actuality is read the same from what the site served and from what the device holds: the site states an edge as the id it
// reaches, and the device states it as the reference a read states for an edge. Each is one step's position.
import { aLogMessage, aStepRecord, anArtifactRecord } from "@haibun/core/lib/test/actuality-records.js";
import { describe, it, expect } from "vitest";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { LOG_MESSAGE_FIELD, LOG_MESSAGE_LABEL } from "@haibun/core/lib/domains/log-message.js";
import { RUN_ARTIFACT_FIELD, RUN_ARTIFACT_LABEL } from "@haibun/core/lib/domains/run-artifact.js";
import { recordTimeRefusal, rowOfRecord } from "./actuality-rows.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { CachedRecordRefused } from "../../domains/refusal.js";

const RUN = "1700000000000-1";
const AT = 1700000000000;
const STEP = aStepRecord(`${RUN}.0.1.5.3`, AT);
const LOGGED = aLogMessage(`${RUN}.0.1.5.3@7`, AT);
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

	it.each([
		[SEQ_PATH_LABEL, served, [SEQ_PATH_FIELD.actuality, SEQ_PATH_FIELD.recordedAtTime, SEQ_PATH_FIELD.actualityLevel]],
		[LOG_MESSAGE_LABEL, LOGGED, [LOG_MESSAGE_FIELD.actuality, LOG_MESSAGE_FIELD.recordedAtTime]],
		[RUN_ARTIFACT_LABEL, anArtifactRecord(`${RUN}.0.1.5.3@8`, AT), [RUN_ARTIFACT_FIELD.actuality, RUN_ARTIFACT_FIELD.recordedAtTime]],
	])("a %s record is refused, naming the field, where it doesn't state a field each writer states", (label, record, required) => {
		for (const field of required) expect(() => rowOfRecord(label, { ...record, [field]: undefined }), field).toThrow(field);
	});

	it("is refused, as a time it happened at is, where the time it was recorded at doesn't read as an instant", () => {
		expect(() => rowOfRecord(SEQ_PATH_LABEL, { ...served, recordedAtTime: "yesterday" })).toThrow(recordTimeRefusal(served.id, "yesterday"));
	});
});
