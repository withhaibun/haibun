import { expect, it } from "vitest";
import { seqPathDomainDefinition } from "../../actuality/domains/seq-path.js";
import { SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { shapesBeforeLevelNames } from "../../test/update-rules.js";
import { updates } from "./reached-types.js";

it("the update of the features' records leads from the shape a store held before, which isn't the one the type declares", () => {
	const from = shapesBeforeLevelNames(updates.map((update) => update.from));
	expect(from).toEqual({ [SEQ_PATH_LABEL]: "fWTHTLtI2dERfyGBWXukjRBJZ32wILExSD8chFGAP1c" });
	expect(from).not.toEqual(shapesBeforeLevelNames([seqPathDomainDefinition]));
});
