import { describe, expect, it } from "vitest";
import * as z from "zod";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { createEnumDomainDefinition } from "@haibun/core/lib/domains/domains.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import { runRegistry } from "@haibun/core/lib/steps/pipelines/step-registry.js";
import { AStepper, declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { callStatedStepFrom } from "@haibun/core/lib/call-step.js";
import { runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import { validateStep } from "@haibun/core/lib/pipelines/step-validation.js";
import { failWithDefaults, passWithDefaults } from "@haibun/core/lib/test/lib.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import LogicStepper from "./logic-stepper.js";

const PROBE_KIND = "probe-kind";
const PROBE_SUBJECT = "probe-subject";
const PROBE_COUNT = "probe-count";
const PROBE_MADE = "probe-made";
const CountSchema = z.coerce.number().int();
const MadeSchema = z.object({ made: z.string() }).strict();
/** The case each call of the probe's step ran, with the subject it read. */
const ran: string[] = [];
const ACTION = { make: "ProbeStepper:act.make", end: "ProbeStepper:act.end" } as const;

/** A step with three cases: two that act, each under its own action, and a read at the private level. */
class ProbeStepper extends AStepper {
	description = "A step whose cases each state an action";
	cycles = {
		getConcerns: () => ({
			domains: [
				createEnumDomainDefinition({ name: PROBE_KIND, values: ["make", "end", "count"], description: "A case of the probe's step" }),
				declareDomain({ selectors: [PROBE_SUBJECT], schema: z.string().min(1), description: "What the probe's case acts on" }),
				declareDomain({ selectors: [PROBE_COUNT], schema: CountSchema, description: "A count the probe's case takes" }),
				declareDomain({ selectors: [PROBE_MADE], schema: MadeSchema, description: "What the probe's case made" }),
			],
		}),
	};
	steps = declareSteps({
		act: {
			gwta: `act {kind: ${PROBE_KIND}} on {subject: ${PROBE_SUBJECT}}`,
			description: "Acts on a subject as the case its kind states.",
			cases: {
				by: "kind",
				of: {
					make: {
						description: "Makes the subject.",
						contract: { actionType: OUTSIDE_ACTION.control, products: PROBE_MADE },
						action: ({ subject }) => {
							ran.push(`make ${String(subject)}`);
							return actionOKWithProducts(subject === "wrong" ? { other: "x" } : { made: "it" });
						},
					},
					end: {
						description: "Ends the subject.",
						contract: { actionType: OUTSIDE_ACTION.control },
						action: ({ subject }) => {
							ran.push(`end ${String(subject)}`);
							return { ok: true };
						},
					},
					count: {
						description: "Counts, as the count its subject states.",
						readsAt: Access.private,
						takes: { subject: PROBE_COUNT },
						contract: { changes: [] },
						action: ({ subject }) => {
							ran.push(`count ${(subject as number) + 1}`);
							return { ok: true };
						},
					},
				},
			},
		},
	});
}

const STEPPERS = [Haibun, LogicStepper, AuthorityStepper, ProbeStepper];
const SUBJECT = '"rye"';
const failure = (result: Awaited<ReturnType<typeof failWithDefaults>>) => JSON.stringify(result.failure);

describe("a step with cases", () => {
	it("runs the case its line states", async () => {
		ran.length = 0;
		const result = await passWithDefaults(`act "make" on ${SUBJECT}\nact "end" on ${SUBJECT}`, STEPPERS);
		expect(result.ok, failure(result)).toBe(true);
		expect(ran).toEqual(["make rye", "end rye"]);
	});

	it("runs a case for a caller that holds the case's action, and refuses that caller another case with the action it lacks", async () => {
		ran.length = 0;
		const held = await passWithDefaults(`holding only "${ACTION.make}", act "make" on ${SUBJECT}`, STEPPERS);
		expect(held.ok, failure(held)).toBe(true);
		const lacked = await passWithDefaults(`holding only "${ACTION.make},Read:public", act "end" on ${SUBJECT} is refused lacking "${ACTION.end}"`, STEPPERS);
		expect(lacked.ok, failure(lacked)).toBe(true);
		expect(ran).toEqual(["make rye"]);
	});

	it("refuses a caller that holds the step's name without a case's action", async () => {
		ran.length = 0;
		const result = await passWithDefaults(`holding only "ProbeStepper:act,Read:public", act "make" on ${SUBJECT} is refused lacking "${ACTION.make}"`, STEPPERS);
		expect(result.ok, failure(result)).toBe(true);
		expect(ran).toEqual([]);
	});

	it("requires a read at its level for a case that reads, and reads the case's own domain", async () => {
		ran.length = 0;
		const read = await passWithDefaults(`holding only "Read:private", act "count" on "3"`, STEPPERS);
		expect(read.ok, failure(read)).toBe(true);
		expect(ran).toEqual(["count 4"]);
		const below = await passWithDefaults(`holding only "Read:public", act "count" on "3" is refused lacking "Read:private"`, STEPPERS);
		expect(below.ok, failure(below)).toBe(true);
		const outside = await failWithDefaults(`act "count" on ${SUBJECT}`, STEPPERS);
		expect(outside.ok).toBe(false);
		expect(ran).toEqual(["count 4"]);
	});

	it("checks a case's products against the case's contract", async () => {
		const result = await failWithDefaults(`act "make" on "wrong"`, STEPPERS);
		expect(result.ok).toBe(false);
		expect(failure(result)).toContain("products failed schema validation: made");
	});

	it("fails a line that states a case the step doesn't declare", async () => {
		ran.length = 0;
		const result = await failWithDefaults(`act "burn" on ${SUBJECT}`, STEPPERS);
		expect(result.ok).toBe(false);
		expect(ran).toEqual([]);
	});

	it("runs the case a call's parameters state, under what the caller holds", async () => {
		const result = await passWithDefaults(`act "make" on ${SUBJECT}`, STEPPERS);
		const from = { getWorld: () => result.world, steppers: result.world.runtime.steppers ?? [] };
		const called = (held: string[], kind: string) => runAuthorizedWith(held, () => callStatedStepFrom(from, "ProbeStepper-act", { kind, subject: "oat" }));
		ran.length = 0;
		await called([ACTION.end], "end");
		expect(ran).toEqual(["end oat"]);
		await expect(called([ACTION.end], "make")).rejects.toThrow(ACTION.make);
		await expect(called(["*"], "burn")).rejects.toThrow(/burn/);
		expect(ran).toEqual(["end oat"]);
	});

	it("validates a line for a caller that holds its case, and names the action of a case the caller lacks", () => {
		const steppers = [new ProbeStepper()];
		expect(validateStep(`act "end" on ${SUBJECT}`, steppers, [ACTION.end], true).valid).toBe(true);
		expect(validateStep(`act "make" on ${SUBJECT}`, steppers, [ACTION.end], true)).toMatchObject({ valid: false, lacks: ACTION.make });
		expect(validateStep(`act "make" on ${SUBJECT}`, steppers, ["Read:public"], true)).toMatchObject({ valid: false, lacks: ACTION.make });
	});

	it("shows a caller the step with the cases it holds, each with its action", async () => {
		const result = await passWithDefaults(`act "make" on ${SUBJECT}`, STEPPERS);
		const registry = runRegistry(result.world);
		const cases = (held: string[]) => registry.heldBy(held).find(({ method }) => method === "ProbeStepper-act")?.cases;
		expect(cases(["*"])?.map(({ name, capability }) => [name, capability])).toEqual([
			["make", ACTION.make],
			["end", ACTION.end],
			["count", "Read:private"],
		]);
		expect(cases([ACTION.end])?.map(({ name }) => name)).toEqual(["end"]);
		expect(cases(["Read:public"])).toBeUndefined();
	});

	it("fails at load where a case's name isn't a value of the domain its parameter takes", async () => {
		class Undeclared extends AStepper {
			description = "A step whose case its domain doesn't state";
			cycles = { getConcerns: () => ({ domains: [createEnumDomainDefinition({ name: PROBE_KIND, values: ["make", "burn"], description: "A case" })] }) };
			steps = declareSteps({
				act: {
					gwta: `act {kind: ${PROBE_KIND}}`,
					description: "Acts as its case states.",
					cases: { by: "kind", of: { other: { description: "Another.", contract: { changes: [] }, action: () => ({ ok: true }) } } },
				},
			});
		}
		const loaded = await failWithDefaults('act "make"', [Haibun, Undeclared]).then(failure, (thrown: unknown) => String(thrown));
		expect(loaded).toMatch(/other/);
	});
});
