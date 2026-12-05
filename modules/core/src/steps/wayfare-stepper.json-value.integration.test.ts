/**
 * A parameterized wayfare that composes a typed composite from its argument into the variable the argument
 * names, then passes that variable to a typed step.
 * Mirrors the shu-web feature's parameterized issuer wayfare but with a minimal typed
 * domain to keep the test self-contained.
 */
import { describe, it, expect } from "vitest";
import * as z from "zod";
import { WayfareStepper } from "./wayfare-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";
import { AStepper, type IStepperCycles, declareSteps } from "../lib/steps/domains/stepper.js";
import { actionOK } from "../lib/domains/util.js";
import { fromJsonText } from "../lib/domains/json-text.js";
import { passWithDefaults } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { FEATURE_HEADING } from "../lib/domains/feature-headings.js";
import { declareDomain } from "../lib/domains/declared-at.js";

const PersonSchema = z.object({ did: z.url(), name: z.string() }).strict();

/** The domain of a person given as JSON. */
const DOMAIN_PERSON_INPUT = "person-input";
declare module "../lib/domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_PERSON_INPUT]: z.output<typeof PersonSchema>;
	}
}

let lastReceived: { did: string; name: string } | undefined;

class PersonStepper extends AStepper {
	description = "Takes a person given as JSON.";
	cycles: IStepperCycles = {
		getConcerns: () => ({
			domains: [declareDomain({ selectors: [DOMAIN_PERSON_INPUT], schema: fromJsonText(PersonSchema), description: "A person identified by DID with a display name." })],
		}),
	};
	steps = declareSteps({
		registerPerson: {
			description: TEST_STEP,
			gwta: `register person {person: ${DOMAIN_PERSON_INPUT}}`,
			action: ({ person }) => {
				lastReceived = person;
				return actionOK();
			},
		},
	});
}

describe("parameterized wayfare composes a typed composite from its argument", () => {
	it("invokes the typed step with the composite the wayfare built from the slot value", async () => {
		const feature = {
			path: "/features/parameterized-composite.feature",
			content: `${FEATURE_HEADING.wayfare}: Person registered {name}
compose {name} as person-input with {"did":"did:example:{name}","name":"{name}"}
register person \`{name}\`
waypoint Person registered {name} with variable {name} exists

Scenario: Register a person via the parameterized wayfare (bare slot value)
Person registered "Alice"`,
		};
		lastReceived = undefined;
		const result = await passWithDefaults([feature], [VariablesStepper, WayfareStepper, Haibun, PersonStepper, LogicStepper]);
		if (!result.ok) {
			throw result.failure?.error ?? new Error(`wayfare failed: ${JSON.stringify(result)}`);
		}
		expect(result.ok).toBe(true);
		expect(lastReceived).toEqual({ did: "did:example:Alice", name: "Alice" });
	});
});
