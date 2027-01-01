import { resolve } from "node:path";
import v8 from "node:v8";
import { runInNewContext } from "node:vm";
import { it, expect, describe } from "vitest";

import { DEF_PROTO_OPTIONS, failWithDefaults, getTestWorldWithOptions, passWithDefaults, reachingFiles, TEST_BASE_OPTIONS } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import VariablesStepper, {
	domainRejectsValueLead,
	notUrlRefusal,
	unorderedDomainRefusal,
	unsetComparedRefusal,
	variableUnsetEnvRefusal,
	VALUE_TAKEN_REMEDY,
} from "./variables-stepper.js";
import { OK, Origin } from "../lib/domains/protocol.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import Haibun from "./haibun-stepper.js";
import WayfareStepper from "./wayfare-stepper.js";
import { OBSCURED_VALUE } from "../lib/steps/domains/secrets.js";
import { STORAGE_FILES } from "../lib/domains/storage-port.js";
import { AStepper, StepperKinds, declareSteps, type IStepperCycles } from "../lib/steps/domains/stepper.js";
import { fieldMissingSaid, notSetRefusal, placeholderUnsetSaid, SHARED_GRAPH } from "../lib/actuality/pipelines/feature-variables.js";
import { invalidFieldLead } from "../lib/domains/refusal.js";
import { createEnumDomainDefinition, DOMAIN_BINDING_VALUE, DOMAIN_JSON, registerDomains, registeredDomain, unregisteredDomainUseRefusal } from "../lib/domains/domains.js";
import { notMembersRefusal, RANDOM_CHARACTERS_REFUSED, unquotedTextRefusal } from "../lib/steps/domains/binding.js";
import { boundAgainRefusal } from "../lib/steps/derivations/block-names.js";
import { TEST_BASE } from "../lib/test/resolver-features.js";
import { environmentVariableUnreadRefusal, namesNothingRefusal, unresolvedArgumentRefusal } from "../lib/steps/pipelines/populate-action-args.js";
import { readInPlace, sourceValueOverCeilingRefusal } from "../lib/domains/source-properties.js";
import { readUpTo, recordWithEdges } from "../lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "../lib/domains/hypermedia.js";
import { Access, EDGE, FACT_LABEL, SEQ_PATH_LABEL, AccessQuery } from "../lib/domains/resources.js";
import { readAction } from "../lib/domains/actions.js";
import { SEQ_PATH_FIELD } from "../lib/actuality/domains/seq-path.js";
import EventCollectorStepper from "../lib/test/EventCollectorStepper.js";
import { dispatchStep } from "../lib/actuality/pipelines/step-dispatch.js";
import { DECLARE_FIELD } from "../lib/actuality/pipelines/declared-types.js";
import { buildFeatureStepForTransport } from "../lib/steps/pipelines/call-step.js";
import { StepRegistry, stepThrewSaid } from "../lib/steps/pipelines/step-registry.js";
import { addStepperConcerns } from "../lib/actuality/pipelines/executor.js";
import { typeCollectionRemedy } from "../lib/domains/references.js";
import { UNREAD_ISSUE } from "../lib/steps/derivations/read-statement.js";
import { stepNotTimeRefusal } from "../lib/actuality/domains/verification-time.js";
import { callerAt, runAuthorizedWith, runInCall } from "../lib/domains/capability-context.js";

const steppers = [VariablesStepper, Haibun, LogicStepper];

/** The heap the process holds after a full collection, so a measure counts what code retains and not garbage a collection
 *  hasn't reached yet, which grows in a loaded parallel run. The collector is exposed for this read alone. */
function retainedHeap(): number {
	v8.setFlagsFromString("--expose-gc");
	const collect: unknown = runInNewContext("gc");
	if (typeof collect !== "function") throw new Error("V8 didn't expose its collector, so the retained heap isn't measured");
	collect();
	return process.memoryUsage().heapUsed;
}

describe("vars", () => {
	it("assigns", async () => {
		const content = `given x as "1"\nshow var x\nvariable x is "1"`;
		const res = await passWithDefaults(content, steppers);

		expect(res.ok).toBe(true);
	});
	it("holds a value as a variable", async () => {
		const res = await passWithDefaults('given x as "1"', steppers);
		expect((await res.world.shared.all()).x?.origin).toBe(Origin.var);
	});
	it("binds a name once in a block, and a scenario after it binds the name again", async () => {
		const first = 'given x as "1"';
		const refused = await failWithDefaults(`${first}\nif variable x exists then given x as "2"`, steppers);
		expect(refused.failure?.error.message).toContain(boundAgainRefusal("x", { in: first, source: { path: `${TEST_BASE}/features/test`, lineNumber: 1 } }));
		expect((await passWithDefaults(`${first}\nScenario: Again\ngiven x as "2"\nvariable x is "2"`, steppers)).ok).toBe(true);
	});
	it("a set variable exists", async () => {
		const content = `given x as "y"\nvariable x exists`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});

	it('does not obscure variable by name when only its value contains "secret"', async () => {
		const content = 'given snake value as "ISECRET_snake"\nshow var snake value';
		const envVariables = { SNAKE_CASE_PASSWORD: "ISECRET_snake" };
		const res = await passWithDefaults(content, [EventCollectorStepper, ...steppers], { options: { ...TEST_BASE_OPTIONS, envVariables }, moduleOptions: {} });
		expect(res.ok).toBe(true);
		const showStep = res.featureResults[0]?.stepResults.find((s) => s.in.includes("show var"));
		expect(showStep?.products?._summary).toContain("ISECRET_snake");
		expect(showStep?.products?._summary).not.toContain(OBSCURED_VALUE);
	});

	it('does not obscure variable when only its value contains "password"', async () => {
		const content = `given login hint as "Enter password"\nshow var login hint`;
		const envVariables = { DATABASE_PASSWORD: "db-secret-123" };
		const res = await passWithDefaults(content, [EventCollectorStepper, ...steppers], { options: { ...TEST_BASE_OPTIONS, envVariables }, moduleOptions: {} });
		expect(res.ok).toBe(true);
		const showStep = res.featureResults[0]?.stepResults.find((s) => s.in.includes("show var"));
		expect(showStep?.products?._summary).toContain("Enter password");
		expect(showStep?.products?._summary).not.toContain(OBSCURED_VALUE);
	});

	it("does not treat complex names as literals for exists", async () => {
		const content = "variable feature/path value-1 exists";
		const res = await failWithDefaults(content, steppers);
		expect(res.ok).toBe(false);
		expect(res.failure?.error.message).toContain(variableUnsetEnvRefusal("feature/path value-1"));
	});
});

describe("random vars", () => {
	it("auto-detects password in variable name as secret", async () => {
		const content = 'given dbPassword as "pg-pass-456"';
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
		expect(res.world.shared.isSecret("dbPassword")).toBe(true);
	});

	it("masks stored variable copied from env secret name unless secure flag is used", async () => {
		const content = `given apiPassword as API_PASSWORD\nvariable apiPassword is API_PASSWORD`;
		const envVariables = { API_PASSWORD: "secret-123" };
		const res = await passWithDefaults(content, steppers, { options: { ...TEST_BASE_OPTIONS, envVariables }, moduleOptions: {} });
		expect(res.ok).toBe(true);
		expect(await res.world.shared.get("apiPassword", true)).toBe("secret-123");
		expect(await res.world.shared.get("apiPassword")).toBe(OBSCURED_VALUE);
	});

	it("marks a value that a template builds from a secret as a secret", async () => {
		const content = `given apiPassword as API_PASSWORD\ngiven token as "{apiPassword}"\nshow var token`;
		const envVariables = { API_PASSWORD: "secret-123" };
		const res = await passWithDefaults(content, [EventCollectorStepper, ...steppers], { options: { ...TEST_BASE_OPTIONS, envVariables }, moduleOptions: {} });
		expect(res.ok).toBe(true);
		expect(await res.world.shared.get("token", true)).toBe("secret-123");
		expect(await res.world.shared.get("token")).toBe(OBSCURED_VALUE);
		const showStep = res.featureResults[0]?.stepResults.find((s) => s.in.includes("show var"));
		expect(showStep?.products?._summary).toContain(OBSCURED_VALUE);
		expect(showStep?.products?._summary).not.toContain("secret-123");
	});

	it("assigns random", async () => {
		const content = "given r as 70 random characters";
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
		const v = await res.world.shared.get("r");
		expect(v).toBeDefined();
		expect((v as string).length).toBe(70);
	});
	it("refuses a count of characters out of range", async () => {
		const res = await failWithDefaults("given r as 101 random characters", steppers);
		expect(res.failure?.error.message).toContain(RANDOM_CHARACTERS_REFUSED);
	});
});

describe("variable name literal handling", () => {
	it("refuses to bind a name the environment holds", async () => {
		const content = 'given what as "value"';
		const envVariables = { what: "ENV" };
		const { ok } = await failWithDefaults(content, steppers, { options: { ...TEST_BASE_OPTIONS, envVariables }, moduleOptions: {} });
		expect(ok).toBe(false);
	});
	it("refuses to bind a name the environment holds to a text of other names", async () => {
		const content = `given a as "A"\ngiven b as "B"\ngiven what as "{a}{b}"`;
		const envVariables = { what: "ENV" };
		const { ok } = await failWithDefaults(content, steppers, { options: { ...TEST_BASE_OPTIONS, envVariables }, moduleOptions: {} });
		expect(ok).toBe(false);
	});
});

describe("vars between scenarios", () => {
	it("persists variables between scenarios", async () => {
		const content = `
Scenario: Scenario 1
given a as 1
variable a is "1"
Scenario: Scenario 2
variable a is "1"
`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
});

describe("the records of variables and facts", () => {
	const SET_FIRST = 'given a as "1"';
	const SET_SECOND = 'given a as "2"';
	const NEXT = "Scenario: Next";
	const SHOW = "show var a";
	/** The text of each step a record's `rel` edges reach. */
	const stepsBy = (rel: string, read: Awaited<ReturnType<typeof recordWithEdges>>) =>
		(read?.edges ?? []).filter(({ type }) => type === rel).map(({ target }) => [target["@type"], target[SEQ_PATH_FIELD.stepText]]);

	it("link a variable's record to each step that set it, and a fact's record to the step that produced it", async () => {
		const res = await passWithDefaults([SET_FIRST, NEXT, SET_SECOND, SHOW].join("\n"), steppers);
		expect(res.ok).toBe(true);
		const store = res.world.shared.getStore();
		expect(stepsBy(EDGE.wasStatedBy, await recordWithEdges(store, SHARED_GRAPH, "a", AccessQuery.all))).toEqual([
			[SEQ_PATH_LABEL, SET_FIRST],
			[SEQ_PATH_LABEL, SET_SECOND],
		]);
		const [fact, ...others] = await readUpTo(store, { accessLevel: AccessQuery.all, label: FACT_LABEL }, MAX_PAGE_ROWS);
		if (!fact) throw new Error("the store doesn't hold the fact of show var");
		expect(others).toEqual([]);
		expect(stepsBy(EDGE.wasGeneratedBy, await recordWithEdges(store, FACT_LABEL, String(fact.id), AccessQuery.all))).toEqual([[SEQ_PATH_LABEL, SHOW]]);
	});
});

describe("vars between features", () => {
	it("clears variables between features", async () => {
		const feature = { path: "/features/test.feature", content: 'given x as "y"' };
		const anotherFeature = { path: "/features/verify.feature", content: "not that variable x exists" };
		const res = await passWithDefaults([feature, anotherFeature], steppers);

		expect(res.ok).toBe(true);
	});
	it("sees env vars between features", async () => {
		const content = 'variable b is "1"\nvariable b is "1"';
		const envVariables = { b: "1" };
		const res = await passWithDefaults(content, steppers, { options: { ...TEST_BASE_OPTIONS, envVariables }, moduleOptions: {} });
		expect(res.ok).toBe(true);
	});
});

describe("feature variables", () => {
	it("keeps pre-scenario feature variables", async () => {
		const content = `given x as "y"\nScenario: Checks x\nvariable x is "y"`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
	it("persists scenario variable changes to next scenario", async () => {
		const content = `given x as "y"\nScenario: Sets x\nvariable x is "y"\ngiven x as "z"\nScenario: Checks x\nvariable x is "z"`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
});

describe("vars between scenarios", () => {
	it("should persist variables across scenarios", async () => {
		const content = `given feature variable as "something"

Scenario: Check the variable and set it

variable feature variable is "something"

given feature variable as "something else"

Scenario: Make sure it persisted from previous scenario

variable feature variable is "something else"
`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
});

describe("a value a dot path reads from JSON", () => {
	const HELD = `given read as ${JSON.stringify({ total: 3, names: ["alpha", "beta"] })}`;
	const run = (lines: string[]) => ({ path: "/features/test.feature", content: [HELD, ...lines].join("\n") });
	const steppers = [Haibun, VariablesStepper, LogicStepper];

	it("compares a number as a number", async () => {
		expect((await passWithDefaults([run(["variable read.total is 3", "variable read.total is more than 2"])], steppers)).ok).toBe(true);
	});
	it("matches a list where one of its items matches, and doesn't equal one of its items", async () => {
		expect((await passWithDefaults([run(['matches read.names with "beta"', 'matches read.names with "*lph*"'])], steppers)).ok).toBe(true);
		expect((await failWithDefaults([run(['matches read.names with "gamma"'])], steppers)).ok).toBe(false);
		expect((await failWithDefaults([run(['matches read.names with "*alpha,beta*"'])], steppers)).ok).toBe(false);
		expect((await failWithDefaults([run(['variable read.names is "beta"'])], steppers)).ok).toBe(false);
	});
});

describe("less than comparisons", () => {
	it("compares numeric variables", async () => {
		const content = `given counter as 5
variable counter is less than 7
not that variable counter is less than 5
`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
	it("fails for invalid numeric comparisons", async () => {
		const content = `given counter as 10
variable counter is less than 5`;
		const res = await failWithDefaults(content, steppers);
		expect(res.ok).toBe(false);
	});
	it("does not compare string variables lexically", async () => {
		const content = `given name as "Alice"
variable name is less than "Bob"`;
		const res = await failWithDefaults(content, steppers);
		expect(res.ok).toBe(false);
	});
});

describe("comparisons with the time of verification", () => {
	/** The lines that compare a period from the start of September 2025 as of `time`, each proved or the feature fails. */
	const comparedAsOf = (time: string, ...lines: string[]) =>
		['given began as "2025-09-01T00:00:00.000Z"', ...lines.map((line) => line.replace("AS OF", `as of "${time}"`))].join("\n");

	it("proves that a time has passed, with a length of time before it, once it has", async () => {
		const lines = comparedAsOf(
			"2025-09-16T00:00:00Z",
			"AS OF, variable began is less than the time of verification",
			"AS OF, variable began is less than P14D before the time of verification",
			"AS OF, not that variable began is more than P14D before the time of verification",
			'given period as "P14D"',
			"AS OF, variable began is less than {period} before the time of verification",
			"variable began is less than P14D before the time of verification",
		);
		const result = await passWithDefaults(lines, steppers);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
	});

	it("is unknown while the time is still to come, naming when it ends, and its negation is unknown too", async () => {
		const compared = "variable began is less than P14D before the time of verification";
		const lines = comparedAsOf(
			"2025-09-10T00:00:00Z",
			`given open as unknown whether as of "2025-09-10T00:00:00Z", ${compared}`,
			'variable open.cause is "unelapsed"',
			'variable open.ends is "2025-09-15T00:00:00.000Z"',
			'variable open.verifiedAt is "2025-09-10T00:00:00.000Z"',
			'variable open.remedy.until is "2025-09-15T00:00:00.000Z"',
			`AS OF, unknown whether not that ${compared}`,
			"AS OF, variable began is more than P14D before the time of verification",
		);
		const result = await passWithDefaults(lines, steppers);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
	});

	it("is unknown where the value isn't set or isn't a time", async () => {
		const lines = [
			'given name as "Alice"',
			"unknown whether variable name is less than the time of verification",
			"unknown whether variable unsaid is less than the time of verification",
			"unknown whether not that variable unsaid is less than the time of verification",
			'unknown whether not that variable name is less than "Bob"',
		];
		const result = await passWithDefaults(lines.join("\n"), steppers);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
	});

	it("states on the record of each step until when its verdict holds, the end of a period it or a step beneath it compared, unless it states the time of verification", async () => {
		const open = "unknown whether variable began is less than P14D before the time of verification";
		const stated = 'as of "2099-01-02T00:00:00Z", variable began is less than the time of verification';
		const result = await passWithDefaults(`given began as "2099-01-01T00:00:00.000Z"\n${open}\n${stated}`, steppers);
		const steps = await readUpTo(result.world.shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL }, MAX_PAGE_ROWS);
		const untilOf = (line: string) => steps.filter((step) => step[SEQ_PATH_FIELD.stepText] === line).map((step) => step[SEQ_PATH_FIELD.validUntil]);
		expect(untilOf(open)).toEqual(["2099-01-15T00:00:00.000Z"]);
		expect(untilOf(stated)).toEqual([undefined]);
	});

	it("reads the time of verification of a line in the proof of a waypoint the line names", async () => {
		const rule = "Wayfare: Calls\nwaypoint a call from {start: text} has ended with variable start is less than P14D before the time of verification\nScenario: One call\n";
		const result = await passWithDefaults(
			`${rule}as of "2025-09-16T00:00:00Z", a call from "2025-09-01T00:00:00.000Z" has ended\nunknown whether as of "2025-09-10T00:00:00Z", a call from "2025-09-01T00:00:00.000Z" has ended`,
			[...steppers, WayfareStepper],
		);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
	});

	it("refuses to write under a stated time, and to read a step's path as a time", async () => {
		const written = await failWithDefaults(
			comparedAsOf("2099-01-01T00:00:00Z", "AS OF, given due as unknown whether variable began is less than the time of verification"),
			steppers,
		);
		expect(written.failure?.error.message, JSON.stringify(written.failure)).toContain(UNREAD_ISSUE.notRead);
		const stepped = await failWithDefaults(comparedAsOf("0.1", "AS OF, variable began is less than the time of verification"), steppers);
		expect(stepped.failure?.error.message).toContain(stepNotTimeRefusal);
	});
});

describe("more than comparisons", () => {
	it("compares numeric variables", async () => {
		const content = `given counter as 5
variable counter is more than 3
not that variable counter is more than 15`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
	it("fails for invalid numeric comparisons", async () => {
		const content = `given counter as 10
variable counter is more than 15`;
		const res = await failWithDefaults(content, steppers);
		expect(res.ok).toBe(false);
	});
	it("does not compare string variables lexically", async () => {
		const content = `given name as "Alice"
variable name is more than "Bob"`;
		const res = await failWithDefaults(content, steppers);
		expect(res.ok).toBe(false);
	});
	it("compares using ordered domains", async () => {
		const content = `declare ordered set phase as "required" and "started" and "finished"
given point as phase:"started"
variable point is more than "required"
not that variable point is more than "started"`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
});

describe("magnitude domains and comparisons", () => {
	it("supports defining magnitude domains for less than", async () => {
		const content = `declare ordered set priority as "low" and "medium" and "high"
given priority as priority:"low"
variable priority is less than "high"`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
	it("supports defining magnitude domains for not less than", async () => {
		const content = `declare ordered set priority as "low" and "medium" and "high"
given priority as priority:"low"
not that variable priority is less than "low"`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
	it("supports defining magnitude domains for more than", async () => {
		const content = `declare ordered set priority as "low" and "medium" and "high"
given priority as priority:"medium"
variable priority is more than "low"`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
	it("supports defining magnitude domains for not more than", async () => {
		const content = `declare ordered set priority as "low" and "medium" and "high"
given priority as priority:"medium"
not that variable priority is more than "medium"`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
	it("fails for invalid magnitude comparisons", async () => {
		const content = `declare ordered set priority as "low" and "medium" and "high"
given priority as priority:"low"
not that variable priority is more than "low"`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
	it("fails for invalid magnitude comparisons", async () => {
		const content = `declare ordered set phase as "required" and "started" and "finished"
given point as phase:"finished"
variable point is less than "finished"`;
		const res = await failWithDefaults(content, steppers);
		expect(res.ok).toBe(false);
	});
	it("refuses to compare a variable whose domain doesn't order its values, and names the domains that do", async () => {
		const res = await failWithDefaults(`declare set phase as "required" and "started"\ngiven point as phase:"started"\nvariable point is less than "required"`, steppers);
		expect(res.failure?.error.message).toContain(unorderedDomainRefusal("phase", "point"));
	});
});

describe("enum domains", () => {
	it("registers enum domains and coerces values", async () => {
		const content = `declare set traffic as "red" and "yellow" and "green"
given light as traffic:"red"
variable light is "red"`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});

	it("prevents less than comparisons on unordered enums", async () => {
		const content = `declare set decision as "yes" and "no"
given choice as decision:"yes"
variable choice is less than no`;
		const res = await failWithDefaults(content, steppers);
		expect(res.ok).toBe(false);
	});
});

describe("a set of other sets", () => {
	it("holds the members of each set it names, once", async () => {
		const content = `declare set berries as "currant" and "sloe"
declare set seasonal as "sloe" and "quince"
declare set smoothie as berries and seasonal
given fruit as smoothie:"quince"
"currant" is in smoothie`;
		const res = await passWithDefaults(content, steppers);
		expect(registeredDomain(res.world.domains, "smoothie", "the test").values).toEqual(["currant", "sloe", "quince"]);
	});
	it("refuses a set that isn't declared, and a domain that doesn't list its values", async () => {
		const refusedFor = async (set: string) => (await failWithDefaults(`declare set derived as ${set}`, steppers)).failure?.error.message;
		expect(await refusedFor("missing")).toContain(`${invalidFieldLead(DECLARE_FIELD.members)}${unregisteredDomainUseRefusal("the set derived", "missing")}`);
		expect(await refusedFor("string")).toContain(`${invalidFieldLead(DECLARE_FIELD.members)}${notSetRefusal("string")}`);
	});
});

describe("a declaration's refusal", () => {
	it("refuses a set whose members are neither texts and numbers nor the names of sets", async () => {
		for (const written of ["[]", '"a" b', "a, b"])
			expect((await failWithDefaults(`declare set unread as ${written}`, steppers)).failure?.error.message, written).toContain(notMembersRefusal(written));
	});

	it("refuses a hypermedia declaration that its schema rejects, and states what failed and why", async () => {
		const res = await failWithDefaults(`declare type Recipe by ${JSON.stringify({ "@context": 3 })}`, steppers);
		expect(res.ok).toBe(false);
		expect(res.failure?.error.message).toContain(invalidFieldLead("spec.@context"));
	});

	it("refuses a value that its domain rejects, with the domain to open as its remedy", async () => {
		const world = getTestWorldWithOptions(DEF_PROTO_OPTIONS);
		const variables = new VariablesStepper();
		const callers = [variables];
		await variables.setWorld(world, callers);
		addStepperConcerns(world, callers);
		const registry = new StepRegistry(callers, world);
		const tool = registry.get(`${VariablesStepper.name}-given`);
		if (!tool) throw new Error("given isn't registered");
		registerDomains(world, [[createEnumDomainDefinition({ name: "size", values: ["small", "large"] })]]);
		const { stepValuesMap } = buildFeatureStepForTransport(tool, { what: "count", value: "many" }, [0, 1]).action;
		const call = buildFeatureStepForTransport(tool, { what: "count", value: "many" }, [0, 1]);
		call.action.stepValuesMap = { ...stepValuesMap, value: { term: 'size:"many"', domain: DOMAIN_BINDING_VALUE, origin: Origin.defined } };
		const result = await runAuthorizedWith([tool.descriptor.capability, readAction(Access.unrestricted)], () => dispatchStep({ registry, world, steppers: callers }, call));
		expect(result).toMatchObject({ ok: false, remedy: typeCollectionRemedy("size") });
		expect(result.errorMessage).toContain(domainRejectsValueLead("size", "count"));
		expect(result.errorMessage).toContain(VALUE_TAKEN_REMEDY);
	});
	it("refuses an environment variable to a call that reads unrestricted records alone, and states the level the value is read at", async () => {
		const world = getTestWorldWithOptions({ options: { ...TEST_BASE_OPTIONS, envVariables: { MAIL_HOST: "mail.example" } }, moduleOptions: {} });
		const variables = new VariablesStepper();
		const callers = [variables];
		await variables.setWorld(world, callers);
		addStepperConcerns(world, callers);
		const registry = new StepRegistry(callers, world);
		const tool = registry.get(`${VariablesStepper.name}-given`);
		if (!tool) throw new Error("given isn't registered");
		const call = buildFeatureStepForTransport(tool, { what: "host", value: "MAIL_HOST" }, [0, 1]);
		call.action.stepValuesMap = { ...call.action.stepValuesMap, value: { term: "MAIL_HOST", domain: DOMAIN_BINDING_VALUE, origin: Origin.env } };
		const dispatched = () => dispatchStep({ registry, world, steppers: callers }, call);
		const agent = callerAt({ held: [tool.descriptor.capability, readAction(Access.unrestricted)], principal: "did:key:zAgent" });
		const refused = await runInCall(agent, dispatched);
		expect(refused.errorMessage).toContain(environmentVariableUnreadRefusal("MAIL_HOST"));
		expect(refused.errorMessage, "the refusal states the name alone").not.toContain("mail.example");
		const undeclared = buildFeatureStepForTransport(tool, { what: "port", value: "MAIL_PORT" }, [0, 2]);
		undeclared.action.stepValuesMap = { ...undeclared.action.stepValuesMap, value: { term: "MAIL_PORT", domain: DOMAIN_BINDING_VALUE, origin: Origin.env } };
		const unnamed = await runInCall(agent, () => dispatchStep({ registry, world, steppers: callers }, undeclared));
		expect(unnamed.errorMessage).toContain(namesNothingRefusal("MAIL_PORT"));
	});
});

describe("isSet", () => {
	it("passes when variable exists", async () => {
		const content = `given setVar as "value"
variable setVar exists`;
		const res = await passWithDefaults(content, steppers);
		expect(res.ok).toBe(true);
	});
	it("fails when variable is not set", async () => {
		const content = `variable unsetVar exists`;
		const res = await failWithDefaults(content, steppers);
		expect(res.ok).toBe(false);
	});
	it("names the fields a value has where a dot path names one it doesn't have", async () => {
		const content = `given snap as {"highlighted": 1, "follow": false}
variable snap.hilighted is "1"`;
		const res = await failWithDefaults(content, steppers);
		expect(res.failure?.error.message).toBe(unsetComparedRefusal("snap.hilighted", fieldMissingSaid("snap", "hilighted", ["highlighted", "follow"])));
	});
	it("refuses an argument that reads a field a variable doesn't have, and states the fields it has", async () => {
		const content = `given snap as {"highlighted": 1, "follow": false}
given copy as snap.hilighted`;
		const res = await failWithDefaults(content, steppers);
		expect(res.failure?.error.message).toBe(unresolvedArgumentRefusal("step VariablesStepper.given: {value}", fieldMissingSaid("snap", "hilighted", ["highlighted", "follow"])));
	});
	it("takes a dotted term as a literal where it is quoted", async () => {
		const content = `given snap as {"highlighted": 1}
given quoted as "snap.hilighted"
variable quoted is "snap.hilighted"`;
		expect((await passWithDefaults(content, steppers)).ok).toBe(true);
	});
	it.each(["file.json", "did:web:example.com"])("refuses an unquoted %s, which starts as a variable's name and doesn't name one", async (term) => {
		const res = await failWithDefaults(`given named as ${term}`, steppers);
		expect(res.failure?.error.message).toContain(unresolvedArgumentRefusal("step VariablesStepper.given: {value}", namesNothingRefusal(term)));
	});
	it.each(["https://example.com/a", "/api/items", "#alerts", ".item.active", "[data-id=a.b]"])(
		"refuses an unquoted %s, which holds a symbol no name holds, and says to state a text in quotes",
		async (term) => {
			expect((await failWithDefaults(`given named as ${term}`, steppers)).failure?.error.message).toContain(unquotedTextRefusal(term));
		},
	);
	it("passes when variable is in env", async () => {
		const content = `variable "fromenv" exists`;
		const envVariables = { fromenv: "1" };
		const res = await passWithDefaults(content, steppers, { options: { ...TEST_BASE_OPTIONS, envVariables }, moduleOptions: {} });
		expect(res.ok).toBe(true);
	});
	it("binds a name to the environment's value of another", async () => {
		const content = `given x as fromenv
variable x is "1"`;
		const envVariables = { fromenv: "1" };
		const res = await passWithDefaults(content, steppers, { options: { ...TEST_BASE_OPTIONS, envVariables }, moduleOptions: {} });
		expect(res.ok).toBe(true);
	});
});

describe("a text in quotes", () => {
	const SET = 'given who as "Ada"\ngiven x as "hello Ada"';
	/** Each comparison of the variable `x` with a text, which holds for `hello Ada`. */
	const COMPARISONS = {
		is: (text: string) => `variable x is "${text}"`,
		contains: (text: string) => `variable x contains "${text}"`,
		matches: (text: string) => `matches x with "${text}"`,
		"matches a text": (text: string) => `matches "${text}" with x`,
		"is in": (text: string) => `"${text}" is in greetings`,
	};
	const GREETINGS = 'declare set greetings as "hello Ada" and "bye"';
	const lines = (...after: string[]) => [GREETINGS, SET, ...after].join("\n");

	it.each(Object.entries(COMPARISONS))("has each name in braces filled before `%s` compares it", async (_name, comparing) => {
		expect((await passWithDefaults(lines(comparing("hello {who}")), steppers)).ok).toBe(true);
		expect((await failWithDefaults(lines(`not that ${comparing("hello {who}")}`), steppers)).ok, "its negation is false").toBe(false);
	});

	it.each(Object.entries(COMPARISONS))("that holds a name which isn't set leaves `%s` unknown, and so its negation", async (_name, comparing) => {
		for (const line of [comparing("hello {nobody}"), `not that ${comparing("hello {nobody}")}`]) {
			const { failure } = await failWithDefaults(lines(line), steppers);
			expect(failure?.error.message, line).toContain(placeholderUnsetSaid("nobody"));
		}
	});

	it("states a name in braces after a backslash, and holds braces around anything else as text", async () => {
		const text = "at \\{who} \\d{3}";
		const after = [`given y as "${text}"`, `variable y is "${text}"`, `variable y contains "\\{who}"`, `matches y with "* \\d{3}"`, `not that variable y contains "{who}"`];
		expect((await passWithDefaults(lines(...after), steppers)).ok).toBe(true);
	});

	it("that is one name in braces is refused as any other text whose name isn't set", async () => {
		const said = async (text: string) => String((await failWithDefaults(lines(`matches x with "${text}"`), steppers)).failure?.error.message);
		expect((await said("{nobody}")).replaceAll('"{nobody}"', "")).toBe((await said("a {nobody}")).replaceAll('"a {nobody}"', "").replaceAll("a {nobody}", "{nobody}"));
		expect(await said("{nobody}")).toContain(placeholderUnsetSaid("nobody"));
	});

	it("has a set's members filled as the line that declares the set runs", async () => {
		const declared = 'declare set people as "{who}" and "Grace"';
		expect((await passWithDefaults(lines(declared, "who is in people"), steppers)).ok).toBe(true);
		expect((await failWithDefaults(lines('declare set people as "{nobody}"'), steppers)).ok).toBe(false);
	});

	it("takes a value's own braces as the value states them, since a value is data", async () => {
		const after = ['given y as "\\{who}"', 'variable y is "\\{who}"', 'given z as "of {y}"', 'variable z is "of \\{who}"', "matches y with y"];
		expect((await passWithDefaults(lines(...after), steppers)).ok).toBe(true);
	});
});

describe("the JSON that a line states for a parameter", () => {
	let taken: unknown[] = [];
	class TakesJson extends AStepper {
		description = TEST_STEP;
		steps = declareSteps({ takes: { description: TEST_STEP, gwta: `take {held: ${DOMAIN_JSON}}`, action: ({ held }) => Promise.resolve((taken.push(held), OK)) } });
	}

	it.each([
		["a text that states another field", 'given x as "1, \\"b\\": 2"', 'take {"a": {x}}', { a: '1, "b": 2' }],
		["a text within a string", 'given x as "t\\", \\"b\\": \\"2"', 'take {"a": "{x}"}', { a: 't", "b": "2' }],
		["a text in a list", 'given x as "2, 3"', "take [{x}]", ["2, 3"]],
		["a number", "given x as 5", 'take {"a": {x}}', { a: 5 }],
		["a record", 'given x as {"q": 1}', 'take {"a": {x}}', { a: { q: 1 } }],
	])("holds the value of a name in braces as the one value of its place, for %s", async (_name, given, takes, held) => {
		taken = [];
		const { ok, failure } = await passWithDefaults(`${given}\n${takes}`, [...steppers, TakesJson]);
		expect(ok, failure?.error.message).toBe(true);
		expect(taken).toEqual([held]);
	});
});

describe("a comparison with a value that the variable's domain rejects", () => {
	it.each(["is", "is less than", "is more than"])("is unknown for `%s`, with the refusal a binding of the value has", async (compares) => {
		const declared = 'declare ordered set size as "small" and "large"\ngiven s as size:"small"';
		for (const line of [`variable s ${compares} "many"`, `not that variable s ${compares} "many"`]) {
			const { failure } = await failWithDefaults(`${declared}\n${line}`, steppers);
			expect(failure?.error.message, line).toContain(domainRejectsValueLead("size", "s"));
			expect(failure?.error.message, line).not.toContain(stepThrewSaid(""));
		}
	});
});

describe("a transport's call", () => {
	it("binds a name to the value in the call's input, as it does from a line", async () => {
		const world = getTestWorldWithOptions(DEF_PROTO_OPTIONS);
		const variables = new VariablesStepper();
		const callers = [variables];
		await variables.setWorld(world, callers);
		addStepperConcerns(world, callers);
		const registry = new StepRegistry(callers, world);
		const tool = registry.get(`${VariablesStepper.name}-given`);
		if (!tool) throw new Error("given isn't registered");
		const call = buildFeatureStepForTransport(tool, { what: "greeting", value: "hi" }, [0, 1]);
		const result = await runAuthorizedWith([tool.descriptor.capability, readAction(Access.unrestricted)], () => dispatchStep({ registry, world, steppers: callers }, call));
		expect(result.ok, result.errorMessage).toBe(true);
		expect(await world.shared.get("greeting")).toBe("hi");
	});
});

describe("a source property compared at the source", () => {
	const files: Record<string, string> = { "a.txt": "ααααα", "big.txt": "x".repeat(4 * 1024 * 1024 + 1) };
	const bytes = new Map(Object.entries(files).map(([path, text]) => [path, new TextEncoder().encode(text)]));
	const port = {
		readFile: (path: string) => (bytes.has(path) ? new TextDecoder().decode(bytes.get(path)) : "") as string,
		lstatToIFile: async (path: string) => ({ size: new TextEncoder().encode(files[path] ?? "").length }),
		exists: (path: string) => path in files,
	};
	class FakeStorage extends AStepper {
		description = "Holds test files.";
		kind = StepperKinds.STORAGE;
		steps = declareSteps({});
		cycles: IStepperCycles = {
			startFeature: () => {
				this.getWorld().runtime[STORAGE_FILES] = port;
			},
		};
	}
	const withStorage = [...steppers, FakeStorage];
	const reaching = { options: reachingFiles({ read: [resolve()] }), moduleOptions: {} };

	it("checks a property through the domain's evaluator, without copying it", async () => {
		const res = await passWithDefaults(`given f as file-path:"a.txt"\nvariable f.text contains "ααα"`, withStorage, reaching);
		expect(res.ok).toBe(true);
	});

	it("matches a text in quotes as the text it is, and not as the path to a property", async () => {
		const res = await passWithDefaults(`given f as file-path:"a.txt"\nmatches "f.text" with "f.*"\nnot that matches "f.text" with "*α*"`, withStorage);
		expect(res.ok, JSON.stringify(res.failure)).toBe(true);
	});

	it("matches a property's text through the evaluator, without copying it", async () => {
		const res = await passWithDefaults(`given f as file-path:"a.txt"\nmatches f.text with "*α*"`, withStorage, reaching);
		expect(res.ok).toBe(true);
		const miss = await failWithDefaults(`given f as file-path:"a.txt"\nmatches f.text with "*β*"`, withStorage, reaching);
		expect(miss.ok).toBe(false);
		expect(JSON.stringify(miss.featureResults), "the refusal states the in-place read").toMatch(readInPlace({ matches: false, byteLength: 10 }));
	});

	it("checks a property of a CURIE through the domain's evaluator, without copying it", async () => {
		expect((await passWithDefaults('variable FilePath:"a.txt".text contains "ααα"', withStorage, reaching)).ok).toBe(true);
		const miss = await failWithDefaults('variable FilePath:"a.txt".text contains "β"', withStorage, reaching);
		expect(JSON.stringify(miss.featureResults), "the refusal states the in-place read").toMatch(readInPlace({ matches: false, byteLength: 10 }));
	});

	it("reads a source property named by a CURIE, whose capitalized label matches through the kebab-case domain", async () => {
		const res = await passWithDefaults(`given t as FilePath:"a.txt".text\nvariable t contains "ααα"\nvariable FilePath:"a.txt".exists is "true"`, withStorage, reaching);
		const failed = res.featureResults[0]?.stepResults.find((step) => !step.ok);
		expect(failed?.in, JSON.stringify(failed ?? null)).toBeUndefined();
		expect(res.ok).toBe(true);
	});

	it("refuses a comparison whose verdict is false", async () => {
		const res = await failWithDefaults(`given f as file-path:"a.txt"\nvariable f.text is "β"`, withStorage, reaching);
		expect(res.ok).toBe(false);
	});

	it("copies a property value within its ceiling on set", async () => {
		const res = await passWithDefaults(`given f as file-path:"a.txt"\ngiven t as f.text\nvariable t is "ααααα"`, withStorage, reaching);
		expect(res.ok).toBe(true);
	});

	it("refuses a copy over the ceiling, stating both counts", async () => {
		const res = await failWithDefaults(`given f as file-path:"big.txt"\ngiven t as f.text`, withStorage, reaching);
		expect(JSON.stringify(res.featureResults)).toMatch(sourceValueOverCeilingRefusal(4 * 1024 * 1024 + 1, 4 * 1024 * 1024));
	});

	it("keeps the heap flat over a thousand reads of a large property", { timeout: 120_000 }, async () => {
		const read = 'variable f.text contains "x"';
		const feature = [{ path: "/features/heap.feature", content: `given f as file-path:"big.txt"\n${`${read}\n`.repeat(1_001)}` }];
		await passWithDefaults(feature, withStorage, reaching);
		const before = retainedHeap();
		const res = await passWithDefaults(feature, withStorage, reaching);
		expect(res.ok).toBe(true);
		const growth = retainedHeap() - before;
		expect(growth, "a thousand reads of a four-megabyte text hold its bytes at most a few times over").toBeLessThan(64 * 1024 * 1024);
	});
});

describe("parse URL", () => {
	const steppers = [VariablesStepper, Haibun];
	it("reads a URL into its parts, which a binding holds, so a line reads a query parameter a redirect carries", async () => {
		const content = [
			'given authorized as parse URL "http://127.0.0.1:8090/oauth/oob?code=ABC123&state=s#done"',
			'variable authorized.searchParams.code is "ABC123"',
			'variable authorized.origin is "http://127.0.0.1:8090"',
			'variable authorized.pathname is "/oauth/oob"',
			'variable authorized.hash is "#done"',
		].join("\n");
		const res = await passWithDefaults(content, steppers);
		expect(res.ok, res.failure?.error.message).toBe(true);
	});

	it("refuses text that isn't a URL", async () => {
		const res = await failWithDefaults('given authorized as parse URL "not a url"', steppers);
		expect(res.failure?.error.message).toContain(notUrlRefusal("not a url"));
	});
});
