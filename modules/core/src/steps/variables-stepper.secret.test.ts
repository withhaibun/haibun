import { beforeAll, describe, expect, it } from "vitest";

import { callOfTest, DEF_PROTO_OPTIONS, getTestWorldWithOptions, testWithWorld, warmSteppers } from "../lib/test/lib.js";
import { EVERY_ACTION } from "../lib/domains/actions.js";
import { attributedCall, callerAt, runInCall } from "../lib/domains/capability-context.js";
import { fieldRefusal } from "../lib/domains/refusal-terms.js";
import { AStepper, declareSteps } from "../lib/steps/domains/stepper.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { callStatedStepFrom } from "../lib/steps/pipelines/call-step.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import Haibun from "./haibun-stepper.js";
import { OBSCURED_VALUE } from "../lib/steps/domains/secrets.js";
import { SECRET_ISSUE, SHARED_GRAPH } from "../lib/actuality/pipelines/feature-variables.js";
import { readUpTo } from "../lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "../lib/domains/hypermedia.js";
import { VARIABLE_FIELD } from "../lib/records/domains/variables.js";
import { Access, FACT_LABEL, SEQ_PATH_LABEL, AccessQuery } from "../lib/domains/resources.js";
import { OK, type THaibunEvent } from "../lib/domains/protocol.js";

const SECRET = "pg-pass-456";
const SECRET_ENV = "DB_PASSWORD";
/** A variable named as a secret. */
const NAMED = "dbPassword";
/** A variable that holds a secret through interpolation. */
const HELD = "held";
/** A variable composed from a variable that holds a secret. */
const BUILT = "built";
const SECRET_VARIABLES = [NAMED, HELD, BUILT];
const PER_TYPE_LIMIT = 100;

const SET_SECRETS = [`set ${NAMED} to ${SECRET_ENV}`, `set ${HELD} to "{${NAMED}}"`, `compose ${BUILT} with {${HELD}}`];
const SHOW_SECRETS = SECRET_VARIABLES.map((name) => `show var ${name}`);

const holdsSecret = (read: unknown) => JSON.stringify(read).includes(SECRET);

async function runWithSecrets(lines: string[]) {
	const world = getTestWorldWithOptions({ ...DEF_PROTO_OPTIONS, options: { ...DEF_PROTO_OPTIONS.options, envVariables: { [SECRET_ENV]: SECRET } } });
	const events: THaibunEvent[] = [];
	world.eventLogger.subscribe((event) => events.push(event));
	const ran = await testWithWorld(world, lines.join("\n"), [VariablesStepper, Haibun, LogicStepper]);
	const store = ran.world.shared.getStore();
	const stepRecords = await store.query({ namedGraph: SEQ_PATH_LABEL });
	return { ran, store, events, stepRecords };
}

/** A value the feature that runs sets as a secret, which neither the environment nor an earlier feature holds. */
const SET_IN_THE_FEATURE = "set-here-789";

/** Logs a variable's value, as a step does that states what it connects with. */
class LogsAVariableStepper extends AStepper {
	description = "Logs the value of a secret variable.";
	steps = declareSteps({
		logs: {
			description: TEST_STEP,
			gwta: "log what it connects with",
			action: async () => {
				this.getWorld().eventLogger.info(`connects with ${String(await this.getWorld().shared.get(NAMED, true))}`);
				return OK;
			},
		},
	});
}

beforeAll(() => warmSteppers([VariablesStepper, Haibun, LogicStepper]));

describe("a secret variable's value", () => {
	it("doesn't reach the variables graph, the clustered sample, the events, the facts or the step records", async () => {
		const { ran, store, events, stepRecords } = await runWithSecrets([...SET_SECRETS, ...SHOW_SECRETS]);
		expect(ran.ok).toBe(true);

		const variables = await readUpTo(store, { accessLevel: AccessQuery.all, label: SHARED_GRAPH }, MAX_PAGE_ROWS);
		expect(variables.map((record) => [record[VARIABLE_FIELD.name], record[VARIABLE_FIELD.value], record[VARIABLE_FIELD.secret]]).sort()).toEqual(
			SECRET_VARIABLES.map((name) => [name, OBSCURED_VALUE, true]).sort(),
		);
		expect.soft(holdsSecret(variables), "the variables graph holds the obscured value").toBe(false);

		const sample = await store.getClusteredQuads({ perTypeLimit: PER_TYPE_LIMIT, accessLevel: Access.private, records: "whole" });
		expect(new Set(sample.quads.filter((q) => q.namedGraph === SHARED_GRAPH).map((q) => q.subject))).toEqual(new Set(SECRET_VARIABLES));
		expect.soft(holdsSecret(sample), "the clustered sample at the private level holds the obscured value").toBe(false);

		expect(events.length).toBeGreaterThan(0);
		expect.soft(holdsSecret(events), "the emitted observations and lifecycle events hold the obscured value").toBe(false);

		const facts = await readUpTo(store, { accessLevel: AccessQuery.all, label: FACT_LABEL }, MAX_PAGE_ROWS);
		expect(facts).toHaveLength(SHOW_SECRETS.length);
		expect.soft(holdsSecret(facts), "the facts of show var hold the obscured value").toBe(false);

		expect.soft(holdsSecret(stepRecords), "the step records hold the obscured value").toBe(false);
	});

	it("doesn't reach a log or the line of a later step in the feature that sets it, nor after a later scenario drops the variable", async () => {
		const world = getTestWorldWithOptions(DEF_PROTO_OPTIONS);
		const said: string[] = [];
		world.eventLogger.subscribe((event) => void (event.kind === "log" ? said.push(event.message) : event.kind === "lifecycle" && event.type === "step" && said.push(event.in)));
		const lines = [
			"Scenario: set it",
			`set ${NAMED} to "${SET_IN_THE_FEATURE}"`,
			"log what it connects with",
			`variable ${NAMED} is "${SET_IN_THE_FEATURE}"`,
			"Scenario: name it again",
			`"${SET_IN_THE_FEATURE}" is not "other"`,
		];
		await testWithWorld(world, lines.join("\n"), [VariablesStepper, Haibun, LogicStepper, LogsAVariableStepper]);
		expect(said).toContain(`connects with ${OBSCURED_VALUE}`);
		const starts = said.findIndex((line) => line.startsWith("connects with"));
		expect(said.slice(starts).filter((line) => line.includes(SET_IN_THE_FEATURE))).toEqual([]);
	});

	it("show var returns the obscured value", async () => {
		const { ran } = await runWithSecrets([...SET_SECRETS, ...SHOW_SECRETS]);
		const shown = ran.featureResults[0]?.stepResults.filter((s) => s.in.startsWith("show var")).map((s) => s.products?.value);
		expect(shown).toEqual(SECRET_VARIABLES.map(() => OBSCURED_VALUE));
	});

	it("variable … is compares the value", async () => {
		const { ran } = await runWithSecrets([...SET_SECRETS, ...SECRET_VARIABLES.map((name) => `variable ${name} is ${SECRET_ENV}`)]);
		expect(ran.ok).toBe(true);
	});

	it("a scenario reads the value a secret held in the scenario before it", async () => {
		const { ran } = await runWithSecrets([
			"Scenario: set the secrets",
			...SET_SECRETS,
			"Scenario: compare the secrets",
			...SECRET_VARIABLES.map((name) => `variable ${name} is ${SECRET_ENV}`),
		]);
		expect(ran.ok).toBe(true);
	});

	it("a failed comparison's step end holds the obscured value", async () => {
		const { ran, events, stepRecords } = await runWithSecrets([...SET_SECRETS, `variable ${BUILT} is "other"`]);
		expect(ran.ok).toBe(false);
		expect.soft(ran.failure?.error.message).toContain(OBSCURED_VALUE);
		expect.soft(holdsSecret(ran.failure), "the failure holds the obscured value").toBe(false);
		expect.soft(holdsSecret(events), "the step's end event holds the obscured value").toBe(false);
		expect.soft(holdsSecret(stepRecords), "the step's end record holds the obscured value").toBe(false);
	});
});

describe("a secret a caller names", () => {
	/** The instance's own feature, which holds every action. */
	const OWN = { ...callOfTest(), held: [EVERY_ACTION], capabilityAction: [EVERY_ACTION] };
	const HOLDS_ALL = { held: [EVERY_ACTION], principal: "did:key:zCaller" };
	const CALLERS = { "an agent that holds every action": callerAt(HOLDS_ALL), "a model's turn in the instance's own feature": attributedCall(OWN, "urn:agent:model") };
	/** A call that states the line `statement`, whose terms are read as a feature's line reads them. */
	const stating = (statement: string): [string, Record<string, string>] => [`${Haibun.name}-atAccess`, { accessLevel: Access.private, statement }];
	const calling = (step: string, input: Record<string, string>): [string, Record<string, string>] => [`${VariablesStepper.name}-${step}`, input];
	/** Each way a call names a secret: what it does, the call, and the parameter that names the secret. */
	const NAMINGS: [string, [string, Record<string, string>], string][] = [
		["takes an environment variable's value", stating(`set taken to ${SECRET_ENV}`), "value"],
		["takes the value of a variable built from a secret", stating(`set taken to ${HELD}`), "value"],
		["computes from a secret", stating(`set taken to ${NAMED} + 1`), "value"],
		["fills a template from a secret", calling("compose", { what: "taken", template: `login {${SECRET_ENV}}` }), "template"],
		["sets a variable whose name holds the secret's name", calling("compose", { what: `${SECRET_ENV}_note`, template: `login {${SECRET_ENV}}` }), "template"],
		["compares a secret with a guess", calling("is", { what: SECRET_ENV, value: "a guess" }), "what"],
		["looks for text in a secret", calling("contains", { what: HELD, text: "a guess" }), "what"],
		["matches a pattern filled from a secret", calling("matches", { value: "a guess", pattern: `{${SECRET_ENV}}` }), "pattern"],
		["shows a secret", calling("showVar", { what: NAMED }), "what"],
	];

	describe.each(Object.entries(CALLERS))("%s", (_caller, call) => {
		it.each(NAMINGS)("is refused a call that %s, with the parameter to correct", async (_does, [method, input], field) => {
			const { ran } = await runWithSecrets(SET_SECRETS);
			expect(ran.ok, "the instance's own feature takes the secret").toBe(true);
			const from = { getWorld: () => ran.world, steppers: ran.steppers as AStepper[] };
			const { result } = await runInCall(call, () => callStatedStepFrom(from, method, input));
			expect(result).toMatchObject({ ok: false, ...fieldRefusal(field, SECRET_ISSUE) });
			expect(holdsSecret(result), "the refusal doesn't hold the secret").toBe(false);
		});
	});
});
