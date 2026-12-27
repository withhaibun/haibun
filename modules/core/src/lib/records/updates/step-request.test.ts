import { expect, it } from "vitest";
import { seqPathDomainDefinition } from "../../actuality/domains/seq-path.js";
import { SEQ_PATH_LABEL } from "../../domains/record-labels.js";
import { storedShapes } from "../domains/stored-shapes.js";
import { updates } from "./step-request.js";

it("the update of the steps leads from the shape a store held before, which isn't the one the type declares", () => {
	const from = storedShapes(updates.map((update) => update.from));
	expect(from).toEqual({ [SEQ_PATH_LABEL]: "dCIQKoV_gtitvp0IVp1Ajv3vWGBD7fiplc7DNnMeYRo" });
	expect(from).not.toEqual(storedShapes([seqPathDomainDefinition]));
});
