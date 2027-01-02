/**
 * A requirement's derivation, read through its step: a row of a plan, a requirement by its class, conforms to a waypoint's test case, and
 * the step derives its verdict from the test case's latest assertion, refusing a row that conforms to no test.
 */
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { Access, GeneratedAtTimeSchema, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { DOMAIN_EARL_OUTCOME, EARL_LABEL, EarlOutcomeSchema, EARL_OUTCOME, TEST_CASE_KIND, waypointTestCase } from "@haibun/core/lib/domains/earl.js";
import { writeEarlAssertions } from "@haibun/core/lib/records/pipelines/earl-assertions.js";
import { EARL_TEST_REQUIREMENT, HAIBUN_URN } from "@haibun/core/lib/domains/vocabularies.js";
import { actionOK } from "@haibun/core/lib/domains/util.js";
import { runAsInstance } from "@haibun/core/lib/domains/capability-context.js";
import { NODE_KEY, referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { recordChange } from "@haibun/core/lib/steps/domains/contract.js";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import LogicStepper from "../logic-stepper.js";
import { untestedSaid } from "./requirements.js";

const ROW = "Row";
const OUTCOME = "Visits are counted";
/** The domains of the row step's parameters: a row's id, and the outcome of the waypoint whose test case it conforms to. */
const [ROW_ID, WAYPOINT_OUTCOME] = ["row-id", "waypoint-outcome"];
/** The text a test-local domain's value is, which its step's arguments don't type. */
const Text = z.string();

/** A plan whose rows are test requirements, and the step that writes a row that conforms to a waypoint's test case or to none. */
class PlanStepper extends AStepper {
	description = "Writes the rows of a plan";
	cycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({ selectors: [ROW_ID], schema: z.string(), description: "The id of a row of a plan." }),
				declareDomain({ selectors: [WAYPOINT_OUTCOME], schema: z.string(), description: "The outcome of a waypoint, which names its test case, or nothing." }),
				declareDomain({
					selectors: ["row"],
					schema: z.object({ id: z.string(), name: z.string(), generatedAtTime: GeneratedAtTimeSchema, conformsTo: z.unknown().optional() }),
					description: "A row of a plan, a requirement whose verdict its tests state.",
					topology: {
						persistedAs: ROW,
						identity: MADE_HERE,
						id: "id",
						subClassOf: EARL_TEST_REQUIREMENT,
						accessLevel: Access.confidential,
						displayLabel: "name",
						properties: { id: LinkRelations.IDENTIFIER.rel, name: LinkRelations.NAME.rel },
						edges: { [LinkRelations.CONFORMS_TO.rel]: { rel: LinkRelations.CONFORMS_TO.rel, range: EARL_LABEL.testCase, reference: true } },
					},
				}),
			],
		}),
	};
	steps = declareSteps({
		row: {
			gwta: `row {id: ${ROW_ID}} conforms to waypoint {outcome: ${WAYPOINT_OUTCOME}}`,
			description: "Writes a row of the plan that conforms to the test case of the waypoint `outcome`, or to none where it is empty.",
			contract: { changes: [recordChange(ROW)] },
			action: async (args) => {
				const [id, outcome] = [Text.parse(args.id), Text.parse(args.outcome)];
				const conformsTo = outcome === "" ? {} : { [LinkRelations.CONFORMS_TO.rel]: referenceTo(EARL_LABEL.testCase, waypointTestCase(outcome).id) };
				const at = new Date(this.getWorld().clock.now()).toISOString();
				await runAsInstance(() =>
					this.getWorld()
						.shared.getStore()
						.merge({ [NODE_KEY.type]: ROW, id, name: id, generatedAtTime: at, accessLevel: Access.confidential, ...conformsTo }),
				);
				return actionOK();
			},
		},
		asserted: {
			gwta: `the test case of {outcome: ${WAYPOINT_OUTCOME}} is asserted {earl: ${DOMAIN_EARL_OUTCOME}}`,
			description: "Writes the EARL assertion of the waypoint `outcome`'s test case with the outcome `earl`, as a run's records state it.",
			contract: { changes: [recordChange(EARL_LABEL.assertion)] },
			action: async (args) => {
				const [outcome, earl] = [Text.parse(args.outcome), EarlOutcomeSchema.parse(args.earl)];
				const at = new Date(this.getWorld().clock.now()).toISOString();
				const test = { id: waypointTestCase(outcome).id, name: outcome, kind: TEST_CASE_KIND.waypoint };
				const assertor = { id: HAIBUN_URN.actuality, name: "the test's actuality" };
				const assertions = { accessLevel: Access.confidential, assertor, subject: { id: "urn:test:config" }, step: "1", results: [{ test, result: { outcome: earl } }] };
				await runAsInstance(() => writeEarlAssertions(this.getWorld().shared.getStore(), assertions, at));
				return actionOK();
			},
		},
	});
}

/** A row's address as a line states it: its JSON text. */
const address = (id: string): string => JSON.stringify({ persistedAs: ROW, id });
const STEPPERS = [Haibun, VariablesStepper, LogicStepper, PlanStepper];
const feature = (lines: string[]) => [{ path: "/features/derivation.feature", content: [`${FEATURE_HEADING.feature}: a requirement's derivation`, ...lines].join("\n") }];
const PROVED = [`the test case of "${OUTCOME}" is asserted ${EARL_OUTCOME.passed}`, `row "counted" conforms to waypoint "${OUTCOME}"`];

describe("the step that derives a requirement's verdict", () => {
	it("derives the verdict of a row from the latest assertion of the waypoint it conforms to", async () => {
		const result = await passWithDefaults(
			feature([...PROVED, `given derived as derivation of requirement ${address("counted")}`, 'variable derived.verdict is "proved"']),
			STEPPERS,
		);
		expect(result.ok, result.failure?.error.message).toBe(true);
	});

	it("derives that a row which conforms to no test is unknown, and states why", async () => {
		const lines = [
			'row "bare" conforms to waypoint ""',
			`given derived as derivation of requirement ${address("bare")}`,
			'variable derived.verdict is "unknown"',
			`variable derived.reason is ${JSON.stringify(untestedSaid(`${ROW}:bare`))}`,
		];
		const result = await passWithDefaults(feature(lines), STEPPERS);
		expect(result.ok, result.failure?.error.message).toBe(true);
	});
});
