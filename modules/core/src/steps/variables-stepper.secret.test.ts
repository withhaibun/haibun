import { OPTION_CATEGORY } from "../lib/domains/base-options.js";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { callOfTest, DEF_PROTO_OPTIONS, getTestWorldWithOptions, testWithWorld, warmSteppers } from "../lib/test/lib.js";
import { EVERY_ACTION, readAction } from "../lib/domains/actions.js";
import { actionNotOK, errorDetail, getStepperOptionName } from "../lib/domains/util.js";
import { attributedCall, callerAt, nestedOf, runInCall } from "../lib/domains/capability-context.js";
import { secretUnfitRefusal } from "../lib/domains/domains.js";
import { fieldRefusal } from "../lib/domains/refusal-terms.js";
import { AStepper, declareSteps, type CStepper } from "../lib/steps/domains/stepper.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { StepCalls } from "../lib/steps/pipelines/call-step.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import VariablesStepper from "./variables-stepper.js";
import WayfareStepper from "./wayfare-stepper.js";
import Haibun from "./haibun-stepper.js";
import { contentHash } from "../lib/domains/content-address.js";
import { sha256, waypointVerdictsDigest } from "../lib/domains/digest.js";
import { SECRET_IN_NAME } from "../lib/steps/domains/value-text.js";
import { wayfareHeading } from "../lib/domains/feature-headings.js";
import { OBSCURED_VALUE, wholeValue } from "../lib/steps/domains/secrets.js";
import { SECRET_ISSUE, SHARED_GRAPH } from "../lib/actuality/pipelines/feature-variables.js";
import { readUpTo } from "../lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "../lib/domains/hypermedia.js";
import { VARIABLE_FIELD } from "../lib/records/domains/variables.js";
import { Access, FACT_LABEL, SEQ_PATH_LABEL, AccessQuery } from "../lib/domains/resources.js";
import { OK, RECORDED_STATUS, VERDICT, type THaibunEvent } from "../lib/domains/protocol.js";
import { SEQ_PATH_FIELD } from "../lib/actuality/domains/seq-path.js";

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

const SET_SECRETS = [`given ${NAMED} as ${SECRET_ENV}`, `given ${HELD} as "{${NAMED}}"`, `given ${BUILT} as {${HELD}}`];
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

		const sample = await store.getClusteredQuads({ perTypeLimit: PER_TYPE_LIMIT, accessLevel: Access.confidential, records: "whole" });
		expect(new Set(sample.quads.filter((q) => q.namedGraph === SHARED_GRAPH).map((q) => q.subject))).toEqual(new Set(SECRET_VARIABLES));
		expect.soft(holdsSecret(sample), "the clustered sample at the confidential level holds the obscured value").toBe(false);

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
			`given ${NAMED} as "${SET_IN_THE_FEATURE}"`,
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

	it("doesn't reach the failure an actuality reports, of a step whose service states it or of a phase before its features", async () => {
		const failing = `doesn't reach the service at https://user:${SECRET}@service.invalid`;
		/** Fails with the address of its service, as a client that states what it connects with does. */
		class ConnectsStepper extends AStepper {
			description = "Connects to a service.";
			steps = declareSteps({ connects: { description: TEST_STEP, gwta: "connect to the service", action: async () => await Promise.resolve(actionNotOK(failing)) } });
		}
		class FailsToStartStepper extends ConnectsStepper {
			override setWorld = () => Promise.reject(new Error(failing));
		}
		for (const stepper of [ConnectsStepper, FailsToStartStepper]) {
			const world = getTestWorldWithOptions({ ...DEF_PROTO_OPTIONS, options: { ...DEF_PROTO_OPTIONS.options, envVariables: { [SECRET_ENV]: SECRET } } });
			const printed = vi.spyOn(console, "error").mockImplementation(() => undefined);
			const { failure } = await testWithWorld(world, "connect to the service", [Haibun, stepper]);
			expect(holdsSecret(printed.mock.calls.map((args) => args.map(errorDetail))), `the console of ${stepper.name}`).toBe(false);
			printed.mockRestore();
			expect(failure?.error.message).toContain(`https://user:${OBSCURED_VALUE}@service.invalid`);
			expect(holdsSecret(failure?.error), stepper.name).toBe(false);
		}
	});

	it("doesn't reach the refusal of a text that a domain doesn't take, in whole or in part, nor its issue", async () => {
		// Each text places the secret where the parser's reason, or the part of the text that a refusal quotes, would cut it.
		for (const before of ["", "x".repeat(112)]) {
			const { ran, events, stepRecords } = await runWithSecrets([`given pair as json:"${before}{${SECRET_ENV}}"`]);
			expect(ran.ok).toBe(false);
			expect(ran.failure?.error.message).toContain(secretUnfitRefusal("pair", "json"));
			for (const part of [SECRET.slice(0, 5), SECRET.slice(-5)]) expect(JSON.stringify([ran.failure, ran.featureResults, events, stepRecords]), part).not.toContain(part);
		}
	});

	it.each([
		["the name of a variable that a line sets", `given x{${SECRET_ENV}} as "1"`],
		["the name of a variable that a line sets, from a variable that holds the secret", `given x{${HELD}} as "1"`],
		["the name of a variable that a line reads", `variable x{${SECRET_ENV}} exists`],
		["a member of a set", `declare set people as "{${SECRET_ENV}}"`],
	])("doesn't fill %s, which is refused, so no record is stored or shown under it", async (_, line) => {
		const { ran, events, stepRecords, store } = await runWithSecrets([...SET_SECRETS, line]);
		expect(ran.ok).toBe(false);
		expect(ran.failure?.error.message).toContain(SECRET_IN_NAME);
		expect(holdsSecret([ran.failure, ran.featureResults, events, stepRecords, await store.query({})])).toBe(false);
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

describe("a secret a line states literally", () => {
	/** The secret the lines state, which holds the spaces and the words a phrase does. */
	const LITERAL = "low tide at the pier";
	const TAKEN = "taken";
	/** Signs in with a password, which its parameter's name marks as one. */
	class SignsInStepper extends AStepper {
		description = "Signs in with a password.";
		steps = declareSteps({ signsIn: { description: TEST_STEP, gwta: "sign in with {password: text}", action: async () => await Promise.resolve(OK) } });
	}
	const STEPPERS = [VariablesStepper, Haibun, LogicStepper, WayfareStepper, SignsInStepper];

	/** The path of each text of `held` that states `text`. */
	const statedIn = (held: unknown, text: string, path = ""): string[] => {
		if (typeof held === "string") return held.includes(text) ? [path] : [];
		return typeof held === "object" && held !== null ? Object.entries(held).flatMap(([field, value]) => statedIn(value, text, `${path}.${field}`)) : [];
	};

	/** Runs `lines`, and returns each field of an event and of a record that states `text`. */
	async function statedBy(lines: string[], text: string, moduleOptions = DEF_PROTO_OPTIONS.moduleOptions, more: CStepper[] = []) {
		const world = getTestWorldWithOptions({ ...DEF_PROTO_OPTIONS, moduleOptions });
		const events: THaibunEvent[] = [];
		world.eventLogger.subscribe((event) => events.push(event));
		const ran = await testWithWorld(world, lines.join("\n"), [...STEPPERS, ...more]);
		const records = () => ran.world.shared.getStore().query({});
		const places = async () => [
			...events.flatMap((event) => statedIn(event, text, `${event.kind} ${event.id}`)),
			...(await records()).flatMap(({ namedGraph, predicate, object }) => statedIn(object, text, `${namedGraph} ${predicate}`)),
		];
		return { ran, places, held: async () => [events, await records()] };
	}

	it.each([
		["a line that sets it", `given ${NAMED} as "${LITERAL}"`],
		["a line that sets it in a domain", `given ${NAMED} as string:"${LITERAL}"`],
		["a line that sets a list that holds it", `given ${NAMED} as "${LITERAL}" and "other"`],
		["a line that sets JSON that holds it", `given ${NAMED} as {"user": "ann", "keys": ["${LITERAL}"]}`],
		["a line whose proof sets it", `not that not that given ${NAMED} as "${LITERAL}"`],
		["a line that gives it as a password", `sign in with "${LITERAL}"`],
	])("isn't stated by an event or a record of its feature, for %s", async (_line, line) => {
		const { ran, places } = await statedBy([line], LITERAL);
		expect(ran.ok, ran.failure?.error.message).toBe(true);
		expect(await places()).toEqual([]);
	});

	it("isn't stated by the failure of the line that sets it, nor by an event or a record of a line before it", async () => {
		const { ran, places } = await statedBy([`"at ${LITERAL}" is not "other"`, `given ${NAMED} as number:"${LITERAL}"`], LITERAL);
		expect(ran.ok).toBe(false);
		expect(await places()).toEqual([]);
	});

	it.each([
		["a line before it sets", [`given ${NAMED} as "7319"`], []],
		["the wayfare of the waypoint it is stated in sets", [], [`given ${NAMED} as code`]],
	])("isn't found by trying each short password against the digests its records state, where %s it", async (_, before, wayfare) => {
		const given = [wayfareHeading("Take a password"), ...wayfare, `waypoint {code: text} is taken with variable ${NAMED} is code`, ""];
		const lines = ["Scenario: Sign in", ...before, 'ensure "7319" is taken'];
		const { ran, held } = await statedBy([...given, ...lines], "7319");
		expect(ran.ok, ran.failure?.error.message).toBe(true);
		const stated = JSON.stringify(await held());
		const digestsOf = (secret: string) => {
			const [scenario, ...stating] = [lines.join("\n"), ...lines.filter((line) => line.includes("7319"))].map((text) => text.replaceAll("7319", secret));
			const verdicts = stating.map((key) => waypointVerdictsDigest([{ key, verdict: VERDICT.proved }]));
			return [sha256(String(scenario)), ...verdicts, ...stating.flatMap((text) => [sha256(text), contentHash(text)])];
		};
		const foundBy = (secret: string) => digestsOf(secret).filter((digest) => stated.includes(digest)).length;
		expect(Array.from({ length: 100 }, (_, n) => String(7300 + n)).filter((guess) => foundBy(guess) > 0)).toEqual([]);
		expect(foundBy(OBSCURED_VALUE), "the digests of the scenario's lines, its waypoint's verdict and the text of each line that states it").toBe(before.length + 3);
	});

	it("is obscured in every event and record where an option states it, whose declaration names it", async () => {
		class ServiceStepper extends AStepper {
			description = "Signs in to a service with the key its option states.";
			options = { KEY: { base: OPTION_CATEGORY.endpoints, desc: "The API key of the service", parse: (result: string) => ({ result }), secrets: wholeValue } };
			steps = declareSteps({
				refuse: {
					description: TEST_STEP,
					exact: "the service refuses",
					action: async () => await Promise.resolve(actionNotOK(`the service refused ${this.getWorld().moduleOptions[KEY]}`)),
				},
			});
		}
		const KEY = getStepperOptionName(ServiceStepper, "KEY");
		const { ran, places } = await statedBy(["the service refuses"], LITERAL, { [KEY]: LITERAL }, [ServiceStepper]);
		expect(ran.failure?.error.message).toContain(`the service refused ${OBSCURED_VALUE}`);
		expect(await places()).toEqual([]);
	});

	it("leaves the record of a step whole where the secret is the word of a status", async () => {
		const { ran } = await statedBy([`given ${NAMED} as "completed"`, `given ${TAKEN} as "other"`], LITERAL);
		expect(ran.ok, ran.failure?.error.message).toBe(true);
		const statuses = await ran.world.shared.getStore().query({ namedGraph: SEQ_PATH_LABEL, predicate: SEQ_PATH_FIELD.actionStatus });
		expect(new Set(statuses.map(({ object }) => object))).toEqual(new Set([RECORDED_STATUS.completed]));
	});

	it("is obscured where a text holds one field of a structured value, which a run filled", async () => {
		const lines = [`given ${TAKEN} as "at the pier"`, `given ${NAMED} as {"key": "low tide {${TAKEN}}"}`];
		const { ran } = await statedBy(lines, LITERAL);
		expect(ran.ok, ran.failure?.error.message).toBe(true);
		expect(ran.world.shared.obscured(`signs in with ${LITERAL}`)).toBe(`signs in with ${OBSCURED_VALUE}`);
	});

	it("isn't a value a line compares a secret with, since a comparison doesn't set one", async () => {
		const { ran, places } = await statedBy([`given ${NAMED} as "other"`, `not that variable ${NAMED} is "${LITERAL}"`], LITERAL);
		expect(ran.ok, ran.failure?.error.message).toBe(true);
		expect(await places()).not.toEqual([]);
	});

	describe("in a caller's own call", () => {
		const SET: [string, Record<string, string>] = [`${VariablesStepper.name}-given`, { what: NAMED, value: LITERAL }];
		const PROVES: [string, Record<string, string>] = [`${Haibun.name}-atAccess`, { accessLevel: Access.confidential, statement: `given ${NAMED} as "${LITERAL}"` }];
		/** Calls `method` as a caller that holds `held`, after a run that doesn't state the secret, and returns how the call ended. */
		const callOf = async (held: string[], [method, input]: [string, Record<string, unknown>]) => {
			const { ran, places } = await statedBy([`given ${TAKEN} as "other"`], LITERAL);
			const calls = StepCalls.of(ran.world, ran.steppers as AStepper[]);
			const called = runInCall(callerAt({ held, principal: "did:key:zCaller" }), () => calls.stated(method, input));
			const refused = (err: unknown) => ({ ok: false, errorMessage: errorDetail(err) });
			return { ran, places, ended: await called.then(({ result }) => result, refused) };
		};

		it.each([
			["sets it", SET],
			["sets a structured value that holds it", [SET[0], { what: NAMED, value: { user: "ann", key: LITERAL } }] as [string, Record<string, unknown>]],
			["states a line that sets it", PROVES],
		])("isn't stated by the events or the records of a call that %s", async (_does, call) => {
			const { places, ended } = await callOf([EVERY_ACTION], call);
			expect(ended.ok).toBe(true);
			expect(await places()).toEqual([]);
		});

		it.each([
			["is refused", [], SET],
			["states a line that is refused", [readAction(Access.confidential)], PROVES],
		])("isn't stated by the events or the records of a call that %s, whose text stays readable in the events of others", async (_does, held, call) => {
			const { ran, places, ended } = await callOf(held, call);
			expect(ended.ok).toBe(false);
			expect(ended.ok ? "" : ended.errorMessage).not.toContain(LITERAL);
			expect(await places()).toEqual([]);
			expect(ran.world.shared.secretTexts()).not.toContain(LITERAL);
		});
	});
});

describe("a secret a caller names", () => {
	/** The instance's own feature, which holds every action. */
	const OWN = { ...callOfTest(), held: [EVERY_ACTION], capabilityAction: [EVERY_ACTION] };
	const HOLDS_ALL = { held: [EVERY_ACTION], principal: "did:key:zCaller" };
	const CALLERS = { "an agent that holds every action": callerAt(HOLDS_ALL), "a model's turn in the instance's own feature": attributedCall(OWN, "urn:agent:model") };
	/** A call that states the line `statement`, whose terms are read as a feature's line reads them. */
	const stating = (statement: string): [string, Record<string, string>] => [`${Haibun.name}-atAccess`, { accessLevel: Access.confidential, statement }];
	const calling = (step: string, input: Record<string, string>): [string, Record<string, string>] => [`${VariablesStepper.name}-${step}`, input];
	/** Each way a call names a secret: what it does, the call, and the parameter that names the secret. */
	const NAMINGS: [string, [string, Record<string, string>], string][] = [
		["takes an environment variable's value", stating(`given taken as ${SECRET_ENV}`), "value"],
		["takes the value of a variable built from a secret", stating(`given taken as ${HELD}`), "value"],
		["computes from a secret", stating(`given taken as ${NAMED} + 1`), "value"],
		["fills a template from a secret", stating(`given taken as "login {${SECRET_ENV}}"`), "value"],
		["sets a variable whose name holds the secret's name", stating(`given ${SECRET_ENV}_note as "login {${SECRET_ENV}}"`), "value"],
		["compares a secret with a guess", calling("is", { what: SECRET_ENV, value: "a guess" }), "what"],
		["looks for text in a secret", calling("contains", { what: HELD, text: "a guess" }), "what"],
		["matches a pattern filled from a secret", stating(`given taken as matches "a guess" with "login {${SECRET_ENV}}"`), "pattern"],
		["shows a secret", calling("showVar", { what: NAMED }), "what"],
	];

	describe.each(Object.entries(CALLERS))("%s", (_caller, call) => {
		it.each(NAMINGS)("is refused a call that %s, with the parameter to correct", async (_does, [method, input], field) => {
			const { ran } = await runWithSecrets(SET_SECRETS);
			expect(ran.ok, "the instance's own feature takes the secret").toBe(true);
			const calls = StepCalls.of(ran.world, ran.steppers as AStepper[]);
			const { result } = await runInCall(call, () => calls.stated(method, input));
			expect(result).toMatchObject({ ok: false, ...fieldRefusal(field, SECRET_ISSUE) });
			expect(holdsSecret(result), "the refusal doesn't hold the secret").toBe(false);
		});

		it("is refuted a call whose own pattern holds the secret's name in braces, which is data, so a right guess reads as a wrong one", async () => {
			const { ran, store, events } = await runWithSecrets(SET_SECRETS);
			const calls = StepCalls.of(ran.world, ran.steppers as AStepper[]);
			const pattern = `{${SECRET_ENV}}`;
			const before = events.length;
			const lineOf = (stated: string) => `matches "${stated}" with "\\${pattern}"`;
			const recorded = async () =>
				(await store.query({ namedGraph: SEQ_PATH_LABEL, predicate: SEQ_PATH_FIELD.stepText })).map(({ object }) => String(object)).filter((line) => line.startsWith("matches"));
			// A call alone is a read, which actuality doesn't record. A call that a step carries, as a model's turn does, is recorded.
			for (const [within, lines] of [
				[call, []],
				[nestedOf(call, { seqPath: "1", reportsAt: "info" }), [lineOf(OBSCURED_VALUE), lineOf("a guess")]],
			] as const) {
				for (const value of [SECRET, "a guess"]) {
					const { result } = await runInCall(within, () => calls.stated(...calling("matches", { value, pattern })));
					expect(result, value).toMatchObject({ ok: false, verdict: VERDICT.refuted });
				}
				expect((await recorded()).sort(), "a record states the pattern as the call sent it, and not the guess that is right").toEqual([...lines].sort());
			}
			expect(JSON.stringify(events.slice(before)), "the events state the pattern as the call sent it").toContain(pattern);
			expect(holdsSecret([events, await store.query({ namedGraph: SEQ_PATH_LABEL })]), "neither the events nor the records hold the secret").toBe(false);
		});
	});
});
