/**
 * A step that requires a qualifier resolves where a step of that qualifier encloses it at any depth, and is refused as its line loads
 * where none does, with the cause `invalid` at the qualifier's step and a remedy that calls it.
 */
import { describe, expect, it } from "vitest";
import { AStepper, declareSteps } from "../../steps/domains/stepper.js";
import { OK } from "../../domains/protocol.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { Resolver } from "./resolver.js";
import { createSteppers } from "../../domains/util.js";
import Haibun from "../../../steps/haibun-stepper.js";
import { TEST_STEP } from "../../test/test-step.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { carriedRefusal, REMEDY } from "../../transport/domains/rpc-wire.js";
import { QUALIFIER } from "../../domains/qualifiers.js";
import { stepMethodName } from "../../steps/domains/step-method.js";

class Writing extends AStepper {
	description = "A step that writes at the access level a call states";
	steps = declareSteps({ writeNote: { description: TEST_STEP, gwta: "write the note", requiresQualifiers: ["atAccess"], contract: { changes: [] }, action: () => OK } });
}

const resolving = (line: string) => new Resolver(createSteppers([Haibun, Writing]), []).resolveStepsFromFeatures(asExpandedFeatures([{ path: "f1", content: line }]));
const refusalOf = async (line: string) =>
	carriedRefusal(
		await resolving(line).then(
			() => undefined,
			(err: unknown) => err,
		),
	);

describe("a step that requires a qualifier", () => {
	it.each(["at access private, write the note", "at access private, at store notes, write the note", "as of 0.1, at access public, at store notes, write the note"])(
		"resolves `%s`, which states it",
		async (line) => {
			await expect(resolving(line)).resolves.toBeDefined();
		},
	);

	it.each(["write the note", "at store notes, write the note", "as of 0.1, at store notes, write the note"])("is refused as `%s` loads, which doesn't state it", async (line) => {
		const refused = { cause: REFUSAL_CAUSE.invalid, field: QUALIFIER.atAccess.step, issue: "Writing.writeNote requires at access" };
		expect(await refusalOf(line)).toEqual({ refused, remedy: { do: REMEDY.call, step: stepMethodName(QUALIFIER.atAccess.stepper, QUALIFIER.atAccess.step) } });
	});
});
