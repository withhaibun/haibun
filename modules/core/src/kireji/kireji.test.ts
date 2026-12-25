import { describe, it, expect } from "vitest";
import { withAction, stepActions, TActionExecutor, ACTION_WITHOUT_LINE_FORM, missingArgumentRefusal } from "./derivations/withAction.js";
import { toBdd } from "../lib/actuality/adapters/feature-files.js";
import { itemAt } from "../lib/domains/item-at.js";
import { Resolver } from "../lib/actuality/pipelines/resolver.js";
import { AStepper, declareSteps } from "../lib/steps/domains/stepper.js";
import { OK } from "../lib/domains/protocol.js";
import { WayfareStepper } from "../steps/wayfare-stepper.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { FEATURE_HEADING, wayfareHeading } from "../lib/domains/feature-headings.js";
import { EXPR } from "../lib/steps/domains/statement-ast.js";
import { DOMAIN_JSON_OBJECT, DOMAIN_NUMBER, DOMAIN_STATEMENT } from "../lib/domains/domains.js";
import { DOMAIN_DENSITY_QUERY, DOMAIN_GRAPH_QUERY, pageBound } from "../lib/steps/domains/quad-types.js";
import { DOMAIN_INDIVIDUAL_ADDRESS } from "../lib/domains/references.js";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";

/**
 * Convert a BDD-formatted string back into a kireji feature object, resolving each step's prose
 * to a functional action with arguments via the provided steppers.
 */
const fromBdd = (bdd: string, steppers: AStepper[]): Promise<Record<string, TActionExecutor<string>[]>> => {
	const lines = bdd.split("\n");
	const featureName = itemAt(lines, 0).replace("Feature: ", "").trim();
	const steps = lines
		.slice(1)
		.map((l) => l.trim())
		.filter((l) => l.length > 0);

	const resolver = new Resolver(steppers, []);
	const stepperActions = steppers.map(stepActions);

	const kirejiSteps = steps.map((step) => {
		const action = resolver.findSingleStepAction(step);
		const { actionName, stepValuesMap } = action;
		const args: { [key: string]: string } = {};
		if (stepValuesMap) {
			for (const [key, value] of Object.entries(stepValuesMap)) {
				args[key] = value.term;
			}
		}

		const actionFunction = stepperActions.find((actions) => actions[actionName])?.[actionName];

		if (!actionFunction) {
			throw new Error(`Action "${actionName}" not found in provided steppers.`);
		}
		return actionFunction(args);
	});

	return Promise.resolve({ [featureName]: kirejiSteps });
};

// A mock stepper for testing purposes
class TestStepper extends AStepper {
	description = "Steps a kireji feature converts to and from BDD.";
	steps = declareSteps({
		given: { description: TEST_STEP, gwta: "given {what} as {value}", action: () => Promise.resolve(OK) },
		doSomething: { description: TEST_STEP, gwta: "do something", action: () => Promise.resolve(OK) },
		stayUp: { description: TEST_STEP, exact: "this feature stays up", action: () => Promise.resolve(OK) },
		registerOutcome: { description: TEST_STEP, gwta: "outcome {outcome}", action: () => Promise.resolve(OK) },
		not: { description: TEST_STEP, gwta: `not {statement: ${DOMAIN_STATEMENT}}`, action: () => Promise.resolve(OK) },
	});
}

// A stepper with optional patterns to test regex stripping
class OptionalPatternStepper extends AStepper {
	description = "Steps whose patterns have optional parts.";
	steps = declareSteps({
		givenOptional: { description: TEST_STEP, gwta: "given( empty)? {what} as {value}", action: () => Promise.resolve(OK) },
		clickOptional: { description: TEST_STEP, gwta: "click( on)? {target}", action: () => Promise.resolve(OK) },
		saveOptional: { description: TEST_STEP, gwta: "save {what}( as {name})?", action: () => Promise.resolve(OK) },
	});
}

class ProseStepper extends AStepper {
	description = "A step that states prose.";
	steps = declareSteps({ prose: { description: TEST_STEP, gwta: "prose: {prose}", action: () => Promise.resolve(OK) } });
}

const testStepper = new TestStepper();
const optionalPatternStepper = new OptionalPatternStepper();
const proseStepper = new ProseStepper();
const wayfareStepper = new WayfareStepper();

const steppers = [testStepper, proseStepper, wayfareStepper] as const;

/** What each step of a feature read from BDD executes as, leaving its prose out. */
const executedSteps = (feature: Awaited<ReturnType<typeof fromBdd>>, name: string) => {
	const steps = feature[name];
	if (!steps) throw new Error(`the feature doesn't have "${name}"`);
	return steps
		.filter((step): step is TActionExecutor<string> => typeof step !== "string")
		.map((executor) => {
			const { actionName, args, gwta } = executor();
			return { actionName, args, gwta };
		});
};

describe("withAction", () => {
	const { given, doSomething, stayUp, registerOutcome, not } = withAction(testStepper);
	const { prose } = withAction(proseStepper);
	const { wayfare, ensure } = withAction(wayfareStepper);

	it("should generate curried functions for each step", () => {
		expect([given, doSomething, registerOutcome, not, prose, wayfare, ensure].every((a) => typeof a === "function")).toBe(true);
	});

	it("should throw an error if a required argument is missing", () => {
		const unsafeGiven = given as unknown as (args: Record<string, string>) => ReturnType<typeof given>;
		expect(() => unsafeGiven({ what: "sound" })).toThrow(missingArgumentRefusal("value", "given"));
	});

	it("should enforce compile-time argument names", () => {
		if (false as boolean) {
			// @ts-expect-error given only accepts { what, value }
			given({ nosuchthing: "wobbly" });
		}
	});

	it("should return an action executor", () => {
		const executor = given({ what: "sound", value: "moo" });
		expect(typeof executor).toBe("function");
		const action = executor();
		expect(action.actionName).toBe("given");
		expect(action.args).toEqual({ what: "sound", value: "moo" });
		expect(action.gwta).toBe("given sound as moo");
	});

	it("should handle steps without arguments", () => {
		const executor = doSomething({});
		const action = executor();
		expect(action.actionName).toBe("doSomething");
		expect(action.gwta).toBe("do something");
	});

	it("should handle a step that declares an exact line", () => {
		expect(stayUp({})()).toEqual({ actionName: "stayUp", args: {}, statement: { functor: "TestStepper-stayUp", args: [], options: [] }, gwta: "this feature stays up" });
	});

	it('should handle the "not" step generically', () => {
		const executor = not({ statement: "ensure an outcome" });
		const action = executor();
		expect(action.actionName).toBe("not");
		expect(action.gwta).toBe("not ensure an outcome");
	});

	it("refuses to convert an action to text, so an action interpolated into a line fails as the feature is built", () => {
		const { given, stayUp } = withAction(new TestStepper());
		// The cast states what a feature file that doesn't type its line holds, which the lint rule otherwise refuses.
		const interpolated = (action: unknown) => `limited to 10, ${action as string}`;
		expect(() => interpolated(given({ what: "a", value: "b" }))).toThrow(ACTION_WITHOUT_LINE_FORM);
		expect(() => String(stayUp({}))).toThrow(ACTION_WITHOUT_LINE_FORM);
		expect(given({ what: "a", value: "b" })().gwta, "the action still renders its line where it is called").toBe("given a as b");
	});

	it("should allow nested executors in statement arguments", () => {
		const boobar = given({ what: "boo", value: "bar" });
		const nnestedExecutor = not({ statement: not({ statement: boobar }) });
		const action = nnestedExecutor();
		expect(action.args).toEqual({ statement: "not given boo as bar" });
		expect(action.gwta).toBe("not not given boo as bar");
	});

	it("states the statement of a call, which nests the statement of each action it is given and renders as its line", () => {
		const { statement } = not({ statement: given({ what: "boo", value: '"bar"' }) })();
		const nested = {
			functor: "TestStepper-given",
			args: [
				{ name: "what", expr: { kind: EXPR.term, text: "boo" } },
				{ name: "value", expr: { kind: EXPR.term, text: '"bar"' } },
			],
			options: [],
		};
		expect(statement).toEqual({ functor: "TestStepper-not", args: [{ name: "statement", expr: { kind: EXPR.statement, statement: nested } }], options: [] });
	});

	it("should handle ensure", () => {
		const executor = ensure({ outcome: wayfareHeading("deploy release v1.2.0") });
		const action = executor();
		expect(action.actionName).toBe("ensure");
		expect(action.gwta).toBe(`ensure ${FEATURE_HEADING.wayfare}: deploy release v1.2.0`);
	});
	it('should handle the "prose" step generically', () => {
		const executor = prose({ prose: "this is a test" });
		const action = executor();
		expect(action.actionName).toBe("prose");
		expect(action.gwta).toBe("prose: this is a test");
	});

	it("should handle registerOutcome", () => {
		const executor = registerOutcome({ outcome: "test outcome" });
		const action = executor();
		expect(action.actionName).toBe("registerOutcome");
		expect(action.gwta).toBe("outcome test outcome");
	});

	it("should handle ensure", () => {
		const executor = ensure({ outcome: wayfareHeading("deploy release v1.2.0") });
		const action = executor();
		expect(action.actionName).toBe("ensure");
		expect(action.gwta).toBe(`ensure ${FEATURE_HEADING.wayfare}: deploy release v1.2.0`);
	});
});

describe("withAction object argument encoding", () => {
	class ObjectArgStepper extends AStepper {
		description = "Steps that take an object argument.";
		steps = declareSteps({
			createIssuer: { description: TEST_STEP, gwta: `create issuer {issuer: ${DOMAIN_JSON_OBJECT}}`, action: () => Promise.resolve(OK) },
			issuePermit: { description: TEST_STEP, gwta: `issue permit {permit: ${DOMAIN_JSON_OBJECT}}`, action: () => Promise.resolve(OK) },
		});
	}
	const { createIssuer, issuePermit } = withAction(new ObjectArgStepper());

	it("plain object argument is encoded as JSON, not the haibun composite-literal form", () => {
		const action = createIssuer({ issuer: { did: "did:example:issuer", name: "Example Issuer" } })();
		expect(action.gwta).toBe('create issuer {"did":"did:example:issuer","name":"Example Issuer"}');
	});

	it("a pre-stringified inner field (e.g. W3C VC claims as z.string()) survives round-trip through JSON.parse on the rendered gwta arg", () => {
		const claims = '{"sector":"unlicensed","commune":"Lux"}';
		const action = issuePermit({ permit: { type: ["Permit"], issuer: "did:x", claims } })();
		const jsonMatch = action.gwta.match(/^issue permit (.+)$/);
		expect(jsonMatch).not.toBeNull();
		const parsed = JSON.parse(jsonMatch?.[1] ?? "") as { claims: string };
		expect(parsed.claims).toBe(claims);
		expect(typeof parsed.claims).toBe("string");
	});

	it("nested object values stay as JSON objects (not strings) so the runtime receives the same shape it would from JSON.parse", () => {
		const action = issuePermit({ permit: { issuer: "did:x", nested: { key: "value" } } })();
		const jsonMatch = action.gwta.match(/^issue permit (.+)$/);
		const parsed = JSON.parse(jsonMatch?.[1] ?? "") as { nested: { key: string } };
		expect(parsed.nested).toEqual({ key: "value" });
	});

	it("object value containing characters that need JSON-escaping (quotes, backslashes, newlines) round-trips cleanly", () => {
		const issuer = { name: 'Has "quotes" and \n newlines and \\ backslash' };
		const action = createIssuer({ issuer })();
		const jsonMatch = action.gwta.match(/^create issuer (.+)$/);
		const parsed = JSON.parse(jsonMatch?.[1] ?? "") as { name: string };
		expect(parsed.name).toBe(issuer.name);
	});
});

describe("withAction with optional patterns", () => {
	const { givenOptional, clickOptional, saveOptional } = withAction(optionalPatternStepper);

	it("takes each placeholder outside the optional groups, and states an optional group whose placeholders it is given", () => {
		const action = saveOptional({ what: "report" })();
		expect(action.args).toEqual({ what: "report" });
		expect(action.gwta).toBe("save report");
		expect(saveOptional({ what: "report", name: "copy" })().gwta).toBe("save report as copy");
	});

	it("should handle steps with optional patterns - extracting correct arguments", () => {
		const executor = givenOptional({ what: "value", value: "test" });
		expect(typeof executor).toBe("function");
		const action = executor();
		expect(action.actionName).toBe("givenOptional");
		expect(action.args).toEqual({ what: "value", value: "test" });
		// Optional pattern '( empty)?' should be stripped from output
		expect(action.gwta).toBe("given value as test");
	});

	it("should handle steps with optional patterns - single argument", () => {
		const executor = clickOptional({ target: "Submit Button" });
		const action = executor();
		expect(action.actionName).toBe("clickOptional");
		expect(action.args).toEqual({ target: "Submit Button" });
		// Optional pattern '( on)?' should be stripped from output
		expect(action.gwta).toBe("click Submit Button");
	});

	it("should enforce correct types even with optional patterns", () => {
		if (false as boolean) {
			// @ts-expect-error givenOptional should only accept { what, value }
			givenOptional({ what: "test" }); // missing value
			// @ts-expect-error givenOptional should only accept { what, value }
			givenOptional({ value: "test" }); // missing what
			// @ts-expect-error givenOptional should only accept { what, value }
			givenOptional({ what: "test", value: "test", extra: "field" });
		}
	});
});

describe("toBdd", () => {
	const { given, doSomething } = withAction(testStepper);

	it("should convert a kireji feature to a BDD string", () => {
		const feature = { "my feature": [given({ what: "sound", value: "moo" }), doSomething({})] };
		const expectedBdd = `Feature: my feature
  given sound as moo
  do something
`;
		expect(toBdd(feature).content).toBe(expectedBdd);
	});

	it("should convert a kireji feature with prose strings to BDD", () => {
		const feature = {
			"feature with prose": [
				"This is a prose step explaining the feature.",
				given({ what: "sound", value: "moo" }),
				"Another prose step for documentation.",
				doSomething({}),
				"Final prose step.",
			],
		};
		const expectedBdd = `Feature: feature with prose
  This is a prose step explaining the feature.
  given sound as moo
  Another prose step for documentation.
  do something
  Final prose step.
`;
		expect(toBdd(feature).content).toBe(expectedBdd);
	});
});

describe("fromBdd", () => {
	it("should convert a BDD string to a kireji feature", async () => {
		const bdd = `Feature: my feature
  given sound as moo
  do something
	not given sound as cow
  prose: this is a test
`;
		const feature = await fromBdd(bdd, [...steppers]);
		const results = executedSteps(feature, "my feature");
		expect(results).toEqual([
			{ actionName: "given", args: { what: "sound", value: "moo" }, gwta: "given sound as moo" },
			{ actionName: "doSomething", args: {}, gwta: "do something" },
			{ actionName: "not", args: { statement: "given sound as cow" }, gwta: "not given sound as cow" },

			{ actionName: "prose", args: { prose: "this is a test" }, gwta: "prose: this is a test" },
		]);
		expect(lineTrimmed(toBdd(feature).content)).toBe(lineTrimmed(bdd));
	});

	it("should convert a complex wayfares and outcomes feature", async () => {
		const { given, not, doSomething } = withAction(testStepper);
		const { prose } = withAction(proseStepper);
		const { wayfare, ensure } = withAction(wayfareStepper);

		if (false as boolean) {
			// @ts-expect-error ensure only accepts { outcome }
			ensure({ basket: wayfareHeading("deploy release v1.2.0") });
		}
		const feature = {
			"Complex wayfares and outcomes": [
				wayfare({ wayfare: "prepare environment for staging" }),
				given({ what: "plan", value: "database migration" }),
				wayfare({ wayfare: "deploy release v1.2.0" }),
				ensure({ outcome: wayfareHeading("deploy release v1.2.0") }),
				not({ statement: wayfareHeading("deploy release v1.2.0") }),
				wayfare({ wayfare: "validate metrics for staging" }),
				prose({ prose: "outcomes orchestrate multi-step wayfares" }),
				doSomething({}),
			],
		};
		const bdd = toBdd(feature);
		expect(lineTrimmed(bdd.content)).toBe(
			lineTrimmed(`Feature: Complex wayfares and outcomes
		  ${FEATURE_HEADING.wayfare}: prepare environment for staging
		  given plan as database migration
		  ${FEATURE_HEADING.wayfare}: deploy release v1.2.0
		  ensure ${FEATURE_HEADING.wayfare}: deploy release v1.2.0
		  not ${FEATURE_HEADING.wayfare}: deploy release v1.2.0
		  ${FEATURE_HEADING.wayfare}: validate metrics for staging
		  prose: outcomes orchestrate multi-step wayfares
		  do something
		`),
		);
		const featureFromBdd = await fromBdd(bdd.content, [...steppers]);
		const results = executedSteps(featureFromBdd, "Complex wayfares and outcomes");
		expect(results).toEqual([
			{ actionName: "wayfare", args: { wayfare: "prepare environment for staging" }, gwta: wayfareHeading("prepare environment for staging") },
			{ actionName: "given", args: { what: "plan", value: "database migration" }, gwta: "given plan as database migration" },
			{ actionName: "wayfare", args: { wayfare: "deploy release v1.2.0" }, gwta: wayfareHeading("deploy release v1.2.0") },
			{ actionName: "ensure", args: { outcome: wayfareHeading("deploy release v1.2.0") }, gwta: `ensure ${FEATURE_HEADING.wayfare}: deploy release v1.2.0` },
			{ actionName: "not", args: { statement: wayfareHeading("deploy release v1.2.0") }, gwta: `not ${FEATURE_HEADING.wayfare}: deploy release v1.2.0` },
			{ actionName: "wayfare", args: { wayfare: "validate metrics for staging" }, gwta: wayfareHeading("validate metrics for staging") },
			{ actionName: "prose", args: { prose: "outcomes orchestrate multi-step wayfares" }, gwta: "prose: outcomes orchestrate multi-step wayfares" },
			{ actionName: "doSomething", args: {}, gwta: "do something" },
		]);
		expect(lineTrimmed(toBdd(featureFromBdd).content)).toBe(lineTrimmed(bdd.content));
	});
});

const lineTrimmed = (s: string) =>
	s
		.split("\n")
		.map((l) => l.trim())
		.join("\n");

describe("withAction argument types", () => {
	class TypedArgStepper extends AStepper {
		description = "Steps whose placeholders name object and scalar domains.";
		steps = declareSteps({
			readRecords: { description: TEST_STEP, gwta: `read records {query: ${DOMAIN_GRAPH_QUERY}}`, action: () => Promise.resolve(OK) },
			countRecords: { description: TEST_STEP, gwta: `count records {query: ${DOMAIN_DENSITY_QUERY}}`, action: () => Promise.resolve(OK) },
			openIndividual: { description: TEST_STEP, gwta: `open individual {address: ${DOMAIN_INDIVIDUAL_ADDRESS}}`, action: () => Promise.resolve(OK) },
			countTo: { description: TEST_STEP, gwta: `count to {count: ${DOMAIN_NUMBER}}`, action: () => Promise.resolve(OK) },
		});
	}
	const { readRecords, countRecords, openIndividual, countTo } = withAction(new TypedArgStepper());

	it("takes a graph query as its schema reads it, or as text", () => {
		expect(readRecords({ query: { label: "Email", accessLevel: AccessQuery.all, bound: pageBound(10) } })().gwta).toBe(
			'read records {"label":"Email","accessLevel":"all","bound":{"limit":10,"per":"page"}}',
		);
		expect(readRecords({ query: "query" })().gwta).toBe("read records query");
		// @ts-expect-error A graph query states its bound as `bound`, and RecordQuerySchema refuses `limit`.
		readRecords({ query: { label: "Email", limit: 10 } });
		// @ts-expect-error A graph query states its bound.
		readRecords({ query: { label: "Email" } });
	});

	it("takes a density query as its schema reads it", () => {
		const query = { label: "Email", accessLevel: AccessQuery.all, span: { timeField: "dateSent", from: "2026-01-01", to: "2026-02-01", buckets: 4 }, groupBy: "status" };
		expect(countRecords({ query })().gwta).toBe(`count records ${JSON.stringify(query)}`);
		// @ts-expect-error A density query states its divisions as its span's `buckets`, and DensityRequestSchema refuses `limit`.
		countRecords({ query: { ...query, limit: 10 } });
	});

	it("takes an individual's address as text alone, since its schema doesn't read JSON text", () => {
		expect(openIndividual({ address: "address" })().gwta).toBe("open individual address");
		// @ts-expect-error IndividualAddressSchema doesn't read an address from a line's JSON text.
		openIndividual({ address: { persistedAs: "Email", id: "a@b" } });
	});

	it("takes a number domain's value as a number or as text, so a variable's name is taken", () => {
		expect(countTo({ count: 3 })().gwta).toBe("count to 3");
		expect(countTo({ count: "total" })().gwta).toBe("count to total");
		// @ts-expect-error A number domain doesn't take an object.
		countTo({ count: { value: 3 } });
	});
});
