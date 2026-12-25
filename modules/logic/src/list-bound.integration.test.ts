import { READS_NOTHING_ITSELF } from "@haibun/core/lib/domains/actions.js";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { CountedFields } from "@haibun/core/lib/domains/counted-pages.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { listOf, type TListQuery } from "@haibun/core/lib/domains/lists.js";
import { REFUSAL_CAUSE, REMEDY } from "@haibun/core/lib/domains/refusal-terms.js";
import { actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { LIST_LIMIT_FIELD } from "@haibun/core/lib/steps/domains/query-bound.js";
import { LIMITED_TO_METHOD } from "@haibun/core/lib/steps/domains/step-discovery.js";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { StepCalls } from "@haibun/core/lib/call-step.js";
import { RUN_AUTHORITY, runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import { failWithDefaults, getTestWorldWithOptions, passWithDefaults, testWithWorld } from "@haibun/core/lib/test/lib.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import LogicStepper from "./logic-stepper.js";

const PROBE_ROWS = "probe-rows";
const ROWS = ["a", "b", "c", "d", "e"].map((name) => ({ name }));
const RowsSchema = z.object({ rows: z.array(z.object({ name: z.string() })), ...CountedFields });
/** The bound each call of the probe's step read under. */
const bounds: number[] = [];

/** A step that lists rows from a source that holds more than one read returns, so it reads under the limit a list states. */
class ProbeStepper extends AStepper {
	description = "A step that lists rows under a limit";
	cycles = {
		getConcerns: () => ({ domains: [declareDomain({ selectors: [PROBE_ROWS], schema: RowsSchema, list: listOf(RowsSchema, "rows"), description: "A page of the probe's rows" })] }),
	};
	steps = declareSteps({
		listed: {
			capability: READS_NOTHING_ITSELF,
			exact: "list the rows",
			description: "Lists the probe's rows, up to the limit a list states",
			requiresListLimit: true,
			contract: { products: PROBE_ROWS, changes: [] },
			takesListQuery: (_args: Record<string, never>, { limit, skip, order, filters }: TListQuery) =>
				limit === undefined || order !== undefined || filters !== undefined ? undefined : { bound: limit, offset: skip === undefined ? 0 : skip },
			action: ({ bound, offset }) => {
				if (bound === undefined || offset === undefined) throw new Error("the probe was called without a limit");
				bounds.push(bound);
				return actionOKWithProducts({ rows: ROWS.slice(offset, offset + bound), total: ROWS.length, saturated: false });
			},
		},
	});
}

const STEPPERS = [Haibun, LogicStepper, ProbeStepper];
const lastStep = (ran: Awaited<ReturnType<typeof failWithDefaults>>) => ran.featureResults[0]?.stepResults.at(-1);
const UNBOUNDED = { ok: false, refused: { cause: REFUSAL_CAUSE.invalid, field: LIST_LIMIT_FIELD }, remedy: { do: REMEDY.call, step: LIMITED_TO_METHOD } };

describe("a step that lists under a limit", () => {
	it("reads under the limit `limited to` states, and returns the count of the whole list", async () => {
		bounds.length = 0;
		const ran = await passWithDefaults("limited to 2, list the rows", STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		expect(bounds).toEqual([2]);
		expect(lastStep(ran)?.products).toMatchObject({ rows: ROWS.slice(0, 2), total: ROWS.length });
	});

	it("reads from the offset `skipping` states under the limit", async () => {
		bounds.length = 0;
		const ran = await passWithDefaults("limited to 2, skipping 1, list the rows", STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		expect(lastStep(ran)?.products).toMatchObject({ rows: ROWS.slice(1, 3) });
	});

	it.each(["list the rows", "counting list the rows", "skipping 1, list the rows"])("is refused as the line `%s` loads, since no `limited to` states its limit", async (line) => {
		bounds.length = 0;
		const ran = await failWithDefaults(line, STEPPERS);
		expect(JSON.stringify(ran.failure)).toMatch(/limited to/);
		expect(bounds).toEqual([]);
	});

	it("is refused where the limit a line states doesn't reach its read, and isn't called", async () => {
		bounds.length = 0;
		const ran = await failWithDefaults('limited to 2, matching "a", list the rows', STEPPERS);
		expect(lastStep(ran)).toMatchObject(UNBOUNDED);
		expect(bounds).toEqual([]);
	});

	it("isn't judged where no limit reaches its read, so its negation doesn't hold either", async () => {
		const unbounded = 'limited to 2, matching "a", list the rows';
		const ran = await passWithDefaults(`unknown whether ${unbounded}\nunknown whether not that ${unbounded}`, STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
	});

	it.each([
		["a line", "list the rows"],
		["a call", { method: "ProbeStepper-listed", params: {} }],
	])("reads under the limit a call of `limited to` states, with its statement as %s", async (_form, statement) => {
		const ran = await testWithWorld(getTestWorldWithOptions(), "limited to 1, list the rows", STEPPERS);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		bounds.length = 0;
		const called = await runAuthorizedWith(RUN_AUTHORITY, () => StepCalls.of(ran.world, ran.world.runtime.steppers ?? []).stated(LIMITED_TO_METHOD, { count: 2, statement }));
		expect(called.result.ok, JSON.stringify(called.result)).toBe(true);
		expect(bounds).toEqual([2]);
	});

	it("is refused as a call that states no limit, and isn't called", async () => {
		const ran = await testWithWorld(getTestWorldWithOptions(), "limited to 1, list the rows", STEPPERS);
		bounds.length = 0;
		const called = await runAuthorizedWith(RUN_AUTHORITY, () => StepCalls.of(ran.world, ran.world.runtime.steppers ?? []).stated("ProbeStepper-listed", {}));
		expect(called.result).toMatchObject(UNBOUNDED);
		expect(bounds).toEqual([]);
	});
});
