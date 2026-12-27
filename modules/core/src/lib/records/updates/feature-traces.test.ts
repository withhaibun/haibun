import { expect, it } from "vitest";
import { SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { storedShapes } from "../domains/stored-shapes.js";
import { updates } from "./feature-traces.js";

it("the update of the features' records leads from the shape a store held a step in, whatever the type declares later", () => {
	expect(storedShapes(updates.map(({ from }) => from))).toEqual({ [SEQ_PATH_LABEL]: "fibHtKKaDr_9NsTsCFOGcnOHNetLltGsZHQuICYSNRg" });
});
