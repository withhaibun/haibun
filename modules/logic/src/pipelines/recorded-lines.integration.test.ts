/** The reason of a verdict states a step's line as the step's record states it, so it doesn't state a value the line's domain leaves out of a record, such as an invite's token. */
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { OK, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { failWithDefaults } from "@haibun/core/lib/test/lib.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import LogicStepper from "../logic-stepper.js";
import { lineVerdictSaid } from "../derivations/terms.js";

const DOMAIN_TICKET = "ticket";
const TOKEN = "0b7e";

class Door extends AStepper {
	description = "A step that takes a ticket, whose part after # a record leaves out.";
	steps = declareSteps({ enter: { description: TEST_STEP, gwta: `enter {place: ${DOMAIN_TEXT}} with {ticket: ${DOMAIN_TICKET}}`, action: () => Promise.resolve(OK) } });
	cycles = {
		getConcerns: () => ({
			domains: [declareDomain({ selectors: [DOMAIN_TICKET], schema: z.string(), recordedAs: (value) => itemAt(String(value).split("#"), 0), description: "A ticket" })],
		}),
	};
}

describe("the reason of a verdict", () => {
	it("states each line as its record does", async () => {
		const refuted = (ticket: string) => `not that enter "hall" with "${ticket}"`;
		const { failure, featureResults } = await failWithDefaults([{ path: "/features/door.feature", content: refuted(`/door#${TOKEN}`) }], [Haibun, LogicStepper, Door]);
		expect(failure?.error.message).toContain(lineVerdictSaid(refuted("/door"), VERDICT.refuted));
		expect(JSON.stringify(itemAt(featureResults, 0).stepResults)).not.toContain(TOKEN);
	});
});
