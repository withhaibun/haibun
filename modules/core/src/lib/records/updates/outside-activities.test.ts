import { expect, it } from "vitest";
import { SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { shapesBeforeLevelNames } from "../../test/update-rules.js";
import { updates } from "./outside-activities.js";

it("the update of the activities another instance recorded leads from the shape a store held a step in, whatever the type declares later", () => {
	expect(shapesBeforeLevelNames(updates.map(({ from }) => from))).toEqual({ [SEQ_PATH_LABEL]: "_5oQWpJr9PbTwWPXD_8_0wLzsk2_DXUO8PiaZ3ApZF0" });
});
