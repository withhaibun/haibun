import { expect, it } from "vitest";
import { SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { shapesBeforeLevelNames } from "../../test/update-rules.js";
import { updates } from "./feature-traces.js";

it("the update of the features' records leads from the shape a store held a step in, whatever the type declares later", () => {
	expect(shapesBeforeLevelNames(updates.map(({ from }) => from))).toEqual({ [SEQ_PATH_LABEL]: "fibHtKKaDr_9NsTsCFOGcnOHNetLltGsZHQuICYSNRg" });
});
