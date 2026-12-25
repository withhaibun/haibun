/**
 * The statements a call states as text or as data, which parse as a feature line's do: each resolves to one step before the call runs, and a
 * background is one step that holds its lines.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { StepCalls } from "@haibun/core/lib/call-step.js";
import { RUN_AUTHORITY, runAuthorizedWith } from "@haibun/core/lib/domains/capability-context.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import { DEF_PROTO_OPTIONS, passWithDefaults } from "@haibun/core/lib/test/lib.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal-terms.js";
import type { TWorld } from "@haibun/core/lib/actuality/domains/world.js";
import {
	featureStepOfStatement,
	joinsNoStatementRefusal,
	lineMatchesNoStepRefusal,
	notJoinedRefusal,
	proofOnlyRefusal,
	readsOtherwiseRefusal,
	severalReadingsRefusal,
	statementDoesNotResolve,
} from "@haibun/core/lib/actuality/pipelines/resolver.js";
import { joinedWithinRefusal } from "@haibun/core/lib/steps/derivations/statement-ast.js";
import { invalidInputLead } from "@haibun/core/lib/steps/derivations/tool-validation.js";
import { REMEDY } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { allocateSyntheticSeqPath } from "@haibun/core/lib/domains/host-id.js";
import { proveStep, stepperContext } from "@haibun/core/lib/actuality/pipelines/step-dispatch.js";
import { StatementLines } from "@haibun/core/lib/steps/pipelines/statement-asts.js";
import { EXPR, type TExpr } from "@haibun/core/lib/steps/domains/statement-ast.js";
import TestSteps from "@haibun/core/lib/test/TestSteps.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import LogicStepper from "./logic-stepper.js";

const FIELD = "statements";
const UNPROVED = "Is unproved";
/** The backgrounds a statement names, one of which ends with a line that fails. */
const NAMED = [
	{ path: "/failing.feature", content: "passes\nfails" },
	{ path: "/passing.feature", content: "passes\npasses" },
];

describe("a call's statements", () => {
	let world: TWorld;
	beforeAll(async () => {
		const rule = `${FEATURE_HEADING.wayfare}: Unproved\npasses\nwaypoint ${UNPROVED}\n`;
		const ran = await passWithDefaults(`${rule}passes`, [Haibun, TestSteps, VariablesStepper, WayfareStepper, LogicStepper], DEF_PROTO_OPTIONS, NAMED);
		expect(ran.ok, JSON.stringify(ran.failure)).toBe(true);
		({ world } = ran);
	});
	const calls = async (method: string, input: Record<string, unknown>) => {
		return (await runAuthorizedWith(RUN_AUTHORITY, () => StepCalls.of(world, world.runtime.steppers ?? []).stated(method, input))).result;
	};

	/** The refusal of a call's statements, with why as its issue. */
	const invalid = (issue: string) => ({ refused: { cause: REFUSAL_CAUSE.invalid, field: FIELD, issue }, remedy: { do: REMEDY.edit, field: FIELD } });
	const UNREAD = ["no such step", "The page shows the total."];
	it.each([
		["a negation", "LogicStepper-notThat", {}],
		["a wait", "Haibun-until", { duration: "30s" }],
	])("refuses %s of a statement that matches no step as the call arrives, prose among them", async (_, method, more) => {
		for (const line of UNREAD)
			await expect(calls(method, { [FIELD]: line, ...more }), line).rejects.toMatchObject(invalid(statementDoesNotResolve(line, lineMatchesNoStepRefusal(line))));
	});

	it("refuses a conjunction where a text `and` joins matches no step, and one whose text doesn't join statements by `and`", async () => {
		for (const line of UNREAD) {
			const joined = `passes and ${line}`;
			const issue = joinsNoStatementRefusal(joined, statementDoesNotResolve(line, lineMatchesNoStepRefusal(line)));
			await expect(calls("LogicStepper-allOf", { [FIELD]: joined }), joined).rejects.toMatchObject(invalid(issue));
		}
		for (const line of ["passes", "passes or fails"])
			await expect(calls("LogicStepper-allOf", { [FIELD]: line }), line).rejects.toMatchObject(invalid(notJoinedRefusal(line, "and")));
	});

	it("refuses a call whose line would read as another statement than the call states", async () => {
		const [line, statement] = ["on host 51, passes and passes", "passes and passes"];
		await expect(calls("Haibun-onHost", { hostId: 51, statement })).rejects.toThrow(
			severalReadingsRefusal(line, ['on host "51", [passes and passes]', "[on host 51, passes] and [passes]"]),
		);
		await expect(calls("LogicStepper-notThat", { [FIELD]: statement })).rejects.toThrow(joinedWithinRefusal(statement));
	});

	it("refuses a call whose line reads as another step's, whose statement closes with the words of the call's step", async () => {
		const reading = "not that [passes is refused]";
		const issue = readsOtherwiseRefusal("not that passes is refused", reading);
		await expect(calls("LogicStepper-refused", { [FIELD]: "not that passes" })).rejects.toMatchObject(invalid(issue));
		const nested = { method: "LogicStepper-refused", params: { [FIELD]: "not that passes" } };
		await expect(calls("LogicStepper-unknownWhether", { [FIELD]: nested }), "as a statement of another call").rejects.toThrow(invalidInputLead("LogicStepper-unknownWhether"));
		expect(await calls("LogicStepper-notThat", { [FIELD]: "passes is refused" }), "the statement the line reads as").toMatchObject({ ok: true });
	});

	it("doesn't prove a stored negation of a statement whose step isn't in scope", async () => {
		const steppers = world.runtime.steppers ?? [];
		const held = new StatementLines(world, steppers).astOf("not that fails");
		const absent = { kind: EXPR.statement, statement: { functor: "Unloaded-reads", args: [], options: [] } } satisfies TExpr;
		const stated = { statement: { ...held, args: held.args.map((arg) => ({ ...arg, expr: absent })) }, line: "not that it reads" };
		const step = featureStepOfStatement(stated, steppers, world.domains, undefined, allocateSyntheticSeqPath(world));
		const result = await runAuthorizedWith(RUN_AUTHORITY, () => proveStep(stepperContext(world, steppers), step));
		expect(result).toMatchObject({ ok: false, errorMessage: expect.stringContaining("Unloaded-reads") });
	});

	it("refuses a negation of a waypoint that doesn't state a proof, as its line is refused", async () => {
		await expect(calls("LogicStepper-notThat", { [FIELD]: UNPROVED })).rejects.toThrow(proofOnlyRefusal(`not that ${UNPROVED}`, [UNPROVED]));
	});

	it("reads a background a statement names as one step that holds its lines, at any depth", async () => {
		for (const line of ["Backgrounds: passing", "not that not that Backgrounds: passing", "not that Backgrounds: failing"])
			expect(await calls("LogicStepper-allOf", { [FIELD]: `passes and ${line}` }), line).toMatchObject({ ok: true });
	});
});
