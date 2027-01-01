/**
 * What a caller that doesn't read every record can prove of the records it reads. A record it can't read could make a statement that none makes true hold, and one that each
 * record holds fail, so for it such a statement is unknown, in the same words whether or not there is such a record. A statement that a record it reads decides has its verdict.
 */
import { MADE_HERE } from "@haibun/core/lib/domains/record-identity.js";
import { beforeAll, describe, expect, it } from "vitest";
import * as z from "zod";
import { passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { AStepper, declareSteps, type IHasCycles } from "@haibun/core/lib/steps/domains/stepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { listOf } from "@haibun/core/lib/domains/lists.js";
import { counted, CountedFields } from "@haibun/core/lib/domains/hypermedia.js";
import { Access, AccessLevelSchema, AccessQuery } from "@haibun/core/lib/domains/access-levels.js";
import { actionOKWithProducts, actionRefuted } from "@haibun/core/lib/domains/util.js";
import { DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { NODE_KEY } from "@haibun/core/lib/records/domains/unit.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import LogicStepper from "./logic-stepper.js";

const MARK = "Mark";
const MARK_LIST = "mark-list";
const MarkSchema = z.object({ id: z.string() });
const MarkListSchema = z.object({ marks: z.array(MarkSchema), ...CountedFields });

/** Lists the marks its caller reads, and states two things that no record it reads makes true: one doesn't declare that what it read refutes it, as one that looks for a record
 *  does, and one declares it. */
class MarkStepper extends AStepper implements IHasCycles {
	description = "Marks, each at its level";
	cycles = {
		getConcerns: () => ({
			domains: [
				declareDomain({
					selectors: ["mark"],
					schema: MarkSchema,
					description: "A mark.",
					topology: { persistedAs: MARK, identity: MADE_HERE, id: "id", accessLevel: [Access.confidential, Access.unrestricted], properties: { id: "identifier" } },
				}),
				declareDomain({ selectors: [MARK_LIST], schema: MarkListSchema, list: listOf(MarkListSchema, "marks"), description: "Marks." }),
			],
		}),
	};
	steps = declareSteps({
		makeMark: {
			description: TEST_STEP,
			gwta: `make the mark {id: ${DOMAIN_TEXT}} at {level: ${DOMAIN_TEXT}}`,
			contract: { changes: [{ persistedAs: MARK }] },
			action: async ({ id, level }) => {
				await this.getWorld()
					.shared.getStore()
					.create({ [NODE_KEY.type]: MARK, id, accessLevel: AccessLevelSchema.parse(level) });
				return OK;
			},
		},
		listMarks: {
			description: TEST_STEP,
			gwta: "list the marks",
			readsAt: Access.unrestricted,
			contract: { products: MARK_LIST },
			action: async () => {
				const { vertices } = await this.getWorld()
					.shared.getStore()
					.readRecords({ label: MARK, accessLevel: AccessQuery.all, bound: { limit: 9, per: "page" } });
				return actionOKWithProducts({ marks: vertices.map(({ id }) => ({ id: String(id) })), ...counted(vertices.length) });
			},
		},
		isRevoked: {
			description: TEST_STEP,
			gwta: "a mark is revoked",
			readsAt: Access.unrestricted,
			contract: {},
			action: () => Promise.resolve(actionRefuted("no mark is revoked")),
		},
		isNamed: {
			description: TEST_STEP,
			gwta: `mark {id: ${DOMAIN_TEXT}} is named {name: ${DOMAIN_TEXT}}`,
			readsAt: Access.unrestricted,
			refutedByRead: true,
			contract: {},
			action: ({ id, name }) => Promise.resolve(id === name ? OK : actionRefuted(`the mark is named ${id}`)),
		},
		isBlue: {
			description: TEST_STEP,
			gwta: "the ink is blue",
			readsAt: Access.unrestricted,
			refutedByRead: true,
			contract: {},
			action: () => Promise.resolve(actionRefuted("the ink is red")),
		},
	});
}
const STEPPERS = [Haibun, VariablesStepper, LogicStepper, AuthorityStepper, MarkStepper];

const SHOWN = `make the mark "shown" at "${Access.unrestricted}"\n`;
const HIDDEN = `make the mark "hidden" at "${Access.confidential}"\n`;
const prove = (made: string, line: string) => passWithDefaults(`${FEATURE_HEADING.scenario}: Prove\n${made}${line}`, STEPPERS);

const UNDECIDED: Record<string, string> = {
	"a statement no record makes true": "a mark is revoked",
	"a count above the records read": "at least 2, list the marks",
	"an exact count": "exactly 1, list the marks",
	"an existence no record read makes true": 'some m in mark is mark m is named "other"',
	"a universal each record read makes true": 'every m in mark is mark m is named "shown"',
};
const DECIDED: Record<string, string> = {
	"a count the records read reach": "at least 1, list the marks",
	"an exact count below the records read": "not that exactly 0, list the marks",
	"an existence a record read makes true": 'some m in mark is mark m is named "shown"',
	"a universal a record read makes false": 'not that every m in mark is mark m is named "other"',
	"a statement refuted by what its step read": "not that the ink is blue",
};

// The first proof loads the reasoner, which isn't part of what a case times.
beforeAll(() => prove(SHOWN, "list the marks"));

describe("a caller that doesn't read every record", () => {
	it.each(Object.entries(UNDECIDED))("leaves unknown %s, and its negation, alike with and without a record it can't read", async (_what, statement) => {
		const said: unknown[] = [];
		for (const made of [SHOWN, `${SHOWN}${HIDDEN}`])
			for (const line of [statement, `not that ${statement}`]) {
				const { ok, failure } = await prove(made, `reading at ${Access.unrestricted}, unknown whether ${line}`);
				expect(ok, `${line}: ${JSON.stringify(failure)}`).toBe(true);
			}
		for (const made of [SHOWN, `${SHOWN}${HIDDEN}`]) said.push((await prove(made, `reading at ${Access.unrestricted}, ${statement}`)).failure?.error.message);
		expect(said[0]).toBe(said[1]);
	});

	it.each(Object.entries(DECIDED))("decides %s", async (_what, statement) => {
		const { ok, failure } = await prove(`${SHOWN}${HIDDEN}`, `reading at ${Access.unrestricted}, ${statement}`);
		expect(ok, JSON.stringify(failure)).toBe(true);
	});
});

describe("a caller that reads every record", () => {
	it.each([
		"not that a mark is revoked",
		"not that at least 2, list the marks",
		"exactly 1, list the marks",
		'not that some m in mark is mark m is named "other"',
		'every m in mark is mark m is named "shown"',
	])("proves `%s`", async (line) => {
		const { ok, failure } = await prove(SHOWN, line);
		expect(ok, JSON.stringify(failure)).toBe(true);
	});
});
