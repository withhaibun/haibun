/**
 * A step that requires a qualifier resolves where a step of that qualifier encloses it at any depth, and is refused as its line loads
 * where none does, with the cause `invalid` at the qualifier's step and a remedy that calls it.
 *
 * A qualifier around a statement in which no step reads it is likewise refused as its line loads, with the cause `invalid` at the
 * qualifier's step and an edit remedy naming it.
 */
import { READS_NOTHING_ITSELF } from "../../domains/actions.js";
import { describe, expect, it } from "vitest";
import { AStepper, declareSteps } from "../../steps/domains/stepper.js";
import { OK } from "../../domains/protocol.js";
import { asExpandedFeatures } from "../../test/resolver-features.js";
import { Resolver } from "./resolver.js";
import { createSteppers } from "../../domains/util.js";
import Haibun from "../../../steps/haibun-stepper.js";
import VariablesStepper from "../../../steps/variables-stepper.js";
import ResourcesStepper from "../../../steps/resources-stepper.js";
import AuthorityStepper from "../../../steps/authority-stepper.js";
import { TEST_STEP } from "../../test/test-step.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { REMEDY } from "../../transport/domains/rpc-wire.js";
import { refusalOf } from "../../test/refusals.js";
import { QUALIFIER, type TQualifierName } from "../../domains/qualifiers.js";
import { stepMethodName } from "../../steps/domains/step-method.js";
import { qualifiersReadBy } from "../../steps/derivations/qualifier-refusal.js";
import { Access } from "../../domains/access-levels.js";

class Writing extends AStepper {
	description = "A step that writes at the access level a call states";
	steps = declareSteps({
		writeNote: {
			capability: READS_NOTHING_ITSELF,
			description: TEST_STEP,
			gwta: "write the note",
			requiresQualifiers: ["atAccess"],
			readsQualifiers: ["atStore", "asOf"],
			contract: { changes: [] },
			action: () => OK,
		},
		writeOnly: { capability: READS_NOTHING_ITSELF, description: TEST_STEP, gwta: "write only", requiresQualifiers: ["atAccess"], contract: { changes: [] }, action: () => OK },
		plainStep: { capability: READS_NOTHING_ITSELF, description: TEST_STEP, gwta: "plain step", contract: { changes: [] }, action: () => OK },
	});
}

const resolving = (line: string) =>
	new Resolver(createSteppers([Haibun, AuthorityStepper, Writing]), []).resolveStepsFromFeatures(asExpandedFeatures([{ path: "f1", content: line }]));

describe("a step that requires a qualifier", () => {
	it.each([
		`at access ${Access.confidential}, write the note`,
		`at access ${Access.confidential}, at store notes, write the note`,
		`as of 0.1, at access ${Access.unrestricted}, at store notes, write the note`,
	])("resolves `%s`, which states it", (line) => {
		expect(resolving(line)).toBeDefined();
	});

	it.each(["write the note", "at store notes, write the note", "as of 0.1, at store notes, write the note", `at access ${Access.confidential}, on host 2, write the note`])(
		"is refused as `%s` loads, which doesn't state it",
		(line) => {
			const refused = { cause: REFUSAL_CAUSE.invalid, field: QUALIFIER.atAccess.step, issue: "Writing.writeNote requires at access" };
			expect(refusalOf(() => resolving(line))).toEqual({ refused, remedy: { do: REMEDY.call, step: stepMethodName(QUALIFIER.atAccess.stepper, QUALIFIER.atAccess.step) } });
		},
	);
});

describe("a qualifier whose statement has no reader", () => {
	it.each([
		["as of 0.1, plain step", "asOf"],
		[`at access ${Access.unrestricted}, plain step`, "atAccess"],
		["at store notes, plain step", "atStore"],
		['signing as "did:key:z1", plain step', "signingAs"],
		['bearing "a-token", plain step', "bearing"],
		[`as of 0.1, at access ${Access.confidential}, write only`, "asOf"],
		["as of 0.1, as of 0.2, plain step", "asOf"],
		[`at store notes, on host 2, at access ${Access.confidential}, write the note`, "atStore"],
		[`as of 0.1, on host 2, at access ${Access.confidential}, write the note`, "asOf"],
		[`reading at ${Access.unrestricted}, on host 2, plain step`, "readingAt"],
	] as const)("refuses `%s` as unread, naming %s through its typed fields", (line, qualifier: TQualifierName) => {
		const { step, phrase } = QUALIFIER[qualifier];
		const refused = { cause: REFUSAL_CAUSE.invalid, field: step, issue: `no step inside ${phrase} reads it` };
		expect(refusalOf(() => resolving(line))).toEqual({ refused, remedy: { do: REMEDY.edit, field: step } });
	});

	it("resolves when a descendant step reads the qualifier directly or by contract", () => {
		expect(resolving(`at access ${Access.confidential}, write only`)).toBeDefined();
		expect(resolving('signing as "did:key:z1", on host 2, plain step')).toBeDefined();
		expect(resolving(`holding only "Read:${Access.unrestricted}", plain step`)).toBeDefined();
		expect(resolving("on host 2, plain step")).toBeDefined();
		expect(resolving(`on host 2, at store notes, at access ${Access.confidential}, write the note`), "a qualifier the statement sent to the host states").toBeDefined();
		expect(resolving("on host 2, on host 3, plain step")).toBeDefined();
	});
});

describe("core steps declare the qualifiers they read", () => {
	const haibun = new Haibun().steps;
	const variables = new VariablesStepper().steps;
	const resources = new ResourcesStepper().steps;

	it("states signingAs on outbound transport steps and omits unread qualifiers on plain reads", () => {
		expect(qualifiersReadBy(haibun.onHost)).toContain("signingAs");
		expect(qualifiersReadBy(haibun.useStoreAt)).toContain("signingAs");
		expect(qualifiersReadBy(haibun.statesOutcome)).toContain("atStore");
		expect(qualifiersReadBy(haibun.showSteps)).not.toContain("asOf");
		expect(qualifiersReadBy(haibun.showSteps)).not.toContain("atAccess");
		expect(qualifiersReadBy(haibun.showSteps)).not.toContain("atStore");
		expect(qualifiersReadBy(haibun.showSteps)).not.toContain("signingAs");
	});

	it("states atAccess and atStore on writing variable and discourse steps", () => {
		for (const key of ["given", "givenProducts"] as const) {
			expect(qualifiersReadBy(variables[key]), key).toEqual(expect.arrayContaining(["atAccess", "atStore"]));
		}
		expect(qualifiersReadBy(resources.note)).toEqual(expect.arrayContaining(["atAccess", "atStore"]));
		expect(qualifiersReadBy(resources.annotate)).toEqual(expect.arrayContaining(["atAccess", "atStore"]));
	});
});
