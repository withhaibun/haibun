import type { TAsOf } from "../lib/domains/value-schemas.js";
import { describe, it, expect } from "vitest";

import { unheldStepSaid } from "../lib/pipelines/step-validation.js";
import { DEF_PROTO_OPTIONS, failWithDefaults, getTestWorldWithOptions, passWithDefaults, testWithWorld, callOfTest } from "../lib/test/lib.js";
import { LogicStepper } from "../lib/test/logic-stepper.js";
import { Resolver, lineMatchesNoStepRefusal } from "../lib/actuality/pipelines/resolver.js";
import TestSteps from "../lib/test/TestSteps.js";
import AuthorityStepper from "./authority-stepper.js";
import Haibun from "./haibun-stepper.js";
import VariablesSteppers from "./variables-stepper.js";
import { WayfareStepper } from "./wayfare-stepper.js";
import { AStepper, declareSteps } from "../lib/steps/domains/stepper.js";
import { actionOK, actionOKWithProducts } from "../lib/domains/util.js";
import { ASSUMING_MODE, EARL_LABEL, EARL_OUTCOME, earlDomainDefinitions, TEST_CASE_KIND } from "../lib/domains/earl.js";
import { writeEarlAssertions } from "../lib/records/pipelines/earl-assertions.js";
import { referenceTo } from "../lib/records/domains/unit.js";
import { declaresProducts, UNITS_GIVEN } from "../lib/steps/domains/contract.js";
import { DOMAIN_TEXT } from "../lib/domains/domains.js";
import { REFUSAL_CAUSE } from "../lib/domains/refusal.js";
import { UNREAD_ISSUE } from "../lib/steps/derivations/read-statement.js";
import { DOMAIN_INDIVIDUAL_ADDRESS, individualRemedy } from "../lib/domains/references.js";
import { itemAt } from "../lib/domains/item-at.js";
import { hostScopedMethodName } from "../lib/steps/domains/step-method.js";
import { productsByReadingRefusal, runRegistry, type StepRegistry } from "../lib/steps/pipelines/step-registry.js";
import { listCountRefusal, timedItemsRefusal } from "../lib/domains/lists.js";
import { singleFeatureRefusal } from "../lib/domains/features.js";
import { STEPS_CHANGED, VERDICT, verdictOf, type THaibunEvent } from "../lib/domains/protocol.js";
import {
	readStepDefinitions,
	readStepSummaries,
	SHOW_RESULT_SCHEMAS_LINE,
	SHOW_STEP_DEFINITIONS_LINE,
	SHOW_STEPS_LINE,
	SHOW_STEPS_METHOD,
	ShownResultSchemasSchema,
	type TStepSummaries,
} from "../lib/steps/domains/step-discovery.js";
import type { TStepResult } from "../lib/domains/protocol.js";
import { validateStep } from "../lib/pipelines/step-validation.js";
import { EVERY_ACTION, lackedAction, readAction, requiredAction } from "../lib/domains/actions.js";
import { inTestCallOf } from "../lib/test/declared-types.js";
import { ASSUMING_PLACEHOLDER, callWriteLevel, inCall, RUN_AUTHORITY, runAuthorizedWith, runInCall } from "../lib/domains/capability-context.js";
import { Access } from "../lib/domains/resources.js";
import { TEST_STEP } from "../lib/test/test-step.js";
import { FEATURE_HEADING } from "../lib/domains/feature-headings.js";
import { personCall } from "../lib/test/lib.js";

describe("until", () => {
	it("passes once its statements pass", async () => {
		const feature = { path: "/features/test.feature", content: "until passes within 1 s" };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, LogicStepper]);
		expect(result.ok).toBe(true);
	});
	it("fails when its statements haven't passed within the duration, which the logic engine's refusal states", async () => {
		const feature = { path: "/features/test.feature", content: 'until fails within "50ms"' };
		const result = await failWithDefaults([feature], [Haibun, TestSteps, LogicStepper]);
		expect(result.ok).toBe(false);
		expect(itemAt(result.featureResults, 0).stepResults.at(-1)?.ok).toBe(false);
	});
});

describe("on host", () => {
	it("requires its own action, which a caller holding only an unrestricted read lacks", () => {
		const { onHost } = new Haibun().steps;
		const capability = requiredAction("Haibun", "onHost", onHost);
		expect(capability).toBe("Haibun:onHost");
		expect(lackedAction(readAction(Access.unrestricted), { capability })).toBe("Haibun:onHost");
		expect(lackedAction("Haibun:onHost", { capability })).toBeUndefined();
	});

	it("routes a step to a hostId-prefixed registry entry", async () => {
		let remoteCalled = false;
		class RemoteMarker extends AStepper {
			description = "Injects a host-scoped copy of TestSteps-passes that records it was called.";
			attach(registry: StepRegistry) {
				const local = registry.get("TestSteps-passes");
				if (!local) return;
				registry.inject([
					{
						...local,
						descriptor: { ...local.descriptor, method: hostScopedMethodName(2, "TestSteps-passes") },
						handler: () => {
							remoteCalled = true;
							return Promise.resolve(actionOK());
						},
					},
				]);
			}
			detach() {
				// required by attachTransportsToRegistry duck-type check
			}
			steps = declareSteps({});
		}

		const feature = { path: "/features/test.feature", content: "passes\non host 2, passes" };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, RemoteMarker, LogicStepper]);
		expect(result.ok).toBe(true);
		const ins = itemAt(result.featureResults, 0).stepResults.map((r) => r.in);
		// The substep's record precedes the result of the `on host` step that wraps it.
		expect(ins).toEqual(["passes", "passes", "on host 2, passes"]);
		expect(remoteCalled, "the host-scoped entry ran").toBe(true);
	});

	it("fails and names the host-scoped method when a registry entry doesn't exist for the target hostId", async () => {
		const feature = { path: "/features/test.feature", content: "on host 9, passes" };
		const result = await failWithDefaults([feature], [Haibun, TestSteps, LogicStepper]);
		expect(result.ok).toBe(false);
		const errors = itemAt(result.featureResults, 0).stepResults.flatMap((r) => (r.ok ? [] : [r.errorMessage]));
		expect(errors.some((e) => typeof e === "string" && e.includes(hostScopedMethodName(9, "TestSteps-passes")))).toBe(true);
	});
});

describe("seqPath ordering", () => {
	// seqPath format: [hostId, featureNum, scenarioNum, ...stepPath]
	// hostId: 0 by default; distinct per haibun instance for multi-host uniqueness
	// featureNum: 1-based feature number
	// scenarioNum: the scenario's ordinal among the feature's scenarios, 0 before the first scenario
	// stepPath: a line's number, followed by each position of its proof

	it("linear steps increment the last element of the seqPath", async () => {
		const feature = { path: "/features/test.feature", content: "passes\npasses\npasses" };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, LogicStepper]);
		expect(result.ok).toBe(true);
		const seqs = itemAt(result.featureResults, 0).stepResults.map((r) => r.seqPath);
		expect(seqs).toEqual([
			[0, 1, 0, 1],
			[0, 1, 0, 2],
			[0, 1, 0, 3],
		]);
	});
});

describe("line comment", () => {
	const NOTE = ";;unsetVariable is the text of a note";
	it("resolves a `;;` statement to the comment step instead of prose, and passes without resolving the variable that its text names", async () => {
		expect(new Resolver([new Haibun()], []).findSingleStepAction(NOTE).actionName).toBe("comment");
		expect((await passWithDefaults(NOTE, [Haibun, LogicStepper])).ok).toBe(true);
	});
});

describe("prose", () => {
	it("mixed prose", async () => {
		const feature = {
			path: "/features/test.feature",
			content: `Haibun prose allows mixing text descriptions with a functional test.
have a test
passes
Prose sections are indicated by the presence of punctuation at the end of paragraphs.`,
		};
		const result = await passWithDefaults([feature], [Haibun, TestSteps, LogicStepper]);

		expect(result.ok).toBe(true);

		expect(result.featureResults.length).toBe(1);
	});
});

describe("the steps actuality holds", () => {
	it("are announced to actuality's subscribers with STEPS_CHANGED when a transport adds a step", async () => {
		const signals: string[] = [];
		class AddsAStep extends AStepper {
			description = "Adds a step to actuality's registry, as a transport adds another host's steps, and records actuality's signals.";
			cycles = { onEvent: (event: THaibunEvent) => void (event.kind === "control" && signals.push(event.signal)) };
			steps = declareSteps({
				addsAStep: {
					description: TEST_STEP,
					gwta: "transport adds a step",
					action: () => {
						const registry = runRegistry(this.getWorld());
						const passes = registry.get("TestSteps-passes");
						if (!passes) throw new Error("TestSteps-passes is not registered");
						registry.inject([{ ...passes, descriptor: { ...passes.descriptor, method: hostScopedMethodName(9, "TestSteps-passes") } }]);
						return Promise.resolve(actionOK());
					},
				},
			});
		}
		const result = await passWithDefaults([{ path: "/features/test.feature", content: "passes\ntransport adds a step" }], [Haibun, TestSteps, AddsAStep, LogicStepper]);
		expect(result.ok).toBe(true);
		expect(signals).toEqual([STEPS_CHANGED]);
	});
});

/** The products of the step a feature's line ran. */
function productsOfLine(result: { world: { runtime: { stepResults?: unknown } } }, line: string): Record<string, unknown> {
	const products = (result.world.runtime.stepResults as TStepResult[]).find((stepResult) => stepResult.in === line)?.products;
	if (products === undefined) throw new Error(`the line ${line} didn't return products`);
	return products;
}

describe("show steps", () => {
	it("shows the definitions of actuality's steps, which the matching combinator narrows to the steps that hold its text", async () => {
		const feature = { path: "/features/test.feature", content: 'matching "testsTEPS-passes", show step definitions' };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, LogicStepper]);
		expect(result.ok).toBe(true);
		const discovery = readStepDefinitions(productsOfLine(result, feature.content));
		expect(discovery.steps.map((step) => step.method)).toEqual(["TestSteps-passes"]);
		expect(discovery.total, "counted as narrowed").toBe(1);
		expect(itemAt(discovery.steps, 0)._links.call).toEqual({ method: "TestSteps-passes" });
		expect(
			discovery.steppers.map(({ stepper, steps }) => ({ stepper, steps })),
			"the steppers, domains, concerns and predicates narrow to what the kept step names",
		).toEqual([{ stepper: "TestSteps", steps: 1 }]);
		expect(discovery.domains).toEqual({});
		expect(discovery.concerns).toEqual({ persisted: {}, references: {} });
		expect(discovery.predicates, "a step's method names the predicate it proves, so the list doesn't state it again").toEqual([]);
	});

	it("leaves each result's schema out of its step's definition, which links it, and a count of the definitions states their version", async () => {
		const [definitions, schemas, counting] = [SHOW_STEP_DEFINITIONS_LINE, SHOW_RESULT_SCHEMAS_LINE, `counting ${SHOW_STEP_DEFINITIONS_LINE}`];
		const result = await passWithDefaults([{ path: "/features/test.feature", content: [definitions, schemas, counting].join("\n") }], [Haibun, TestSteps, LogicStepper]);
		const { steps, version } = readStepDefinitions(productsOfLine(result, definitions));
		const held = ShownResultSchemasSchema.parse(productsOfLine(result, schemas)).steps.map(({ method }) => method);
		expect(held).toContain(SHOW_STEPS_METHOD);
		expect(steps.filter((step) => "outputSchema" in step)).toEqual([]);
		const linked = steps.flatMap(({ method, _links }) => (_links.resultSchema === undefined ? [] : [{ method, read: _links.resultSchema.params }]));
		expect(linked).toEqual(held.map((method) => ({ method, read: { text: method, statement: schemas } })));
		const declaring = steps.filter(declaresProducts).map(({ method }) => method);
		expect(declaring, "the steps whose contracts declare their products").toEqual(held);
		expect(readStepDefinitions(productsOfLine(result, counting))).toMatchObject({ version, steps: [], total: steps.length });
	});

	it("lists every step's summary with the steppers of the steps", async () => {
		const feature = { path: "/features/test.feature", content: "show steps" };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, LogicStepper]);
		expect(result.ok).toBe(true);
		const summaries = readStepSummaries(productsOfLine(result, "show steps"));
		expect(summaries.steps.map((step) => step.method)).toContain("TestSteps-passes");
		expect(summaries.total).toBe(summaries.steps.length);
		expect(summaries.steppers.map(({ stepper }) => stepper)).toEqual(expect.arrayContaining(["TestSteps", "Haibun"]));
	});

	it("counts, limits and orders a statement's list, and refuses to bound by time a list whose items don't state one", async () => {
		const lines = ['counting matching "TestSteps-", show steps', 'limited to 1, ordered by "method", matching "TestSteps-", show steps', 'since "2026-01-01", show steps'];
		const result = await failWithDefaults([{ path: "/features/test.feature", content: lines.join("\n") }], [Haibun, TestSteps, LogicStepper]);
		const counted = readStepSummaries(productsOfLine(result, itemAt(lines, 0)));
		expect({ steps: counted.steps, total: counted.total }, "a count without the items").toEqual({ steps: [], total: Object.keys(new TestSteps().steps).length });
		const limited = readStepSummaries(productsOfLine(result, itemAt(lines, 1)));
		const methods = Object.keys(new TestSteps().steps)
			.map((key) => `TestSteps-${key}`)
			.sort();
		expect(
			limited.steps.map((step) => step.method),
			"the first of the ordered list, with the count of the whole",
		).toEqual([methods[0]]);
		expect(limited.total).toBe(methods.length);
		expect(result.failure?.error.message).toContain(timedItemsRefusal("since"));
	});

	it("skips, orders descending, keeps by a field's value and limits each value of a field of a statement's list", async () => {
		const methods = Object.keys(new TestSteps().steps)
			.map((key) => `TestSteps-${key}`)
			.sort();
		/** The method in the middle of the order, which is less than the methods before it and more than those after it. */
		const pivot = itemAt(methods, Math.floor(methods.length / 2));
		const lines = [
			'skipping 1, ordered by "method", matching "TestSteps-", show steps',
			'limited to 1, ordered by "method" descending, matching "TestSteps-", show steps',
			'whose "stepperName" matches "testst", show steps',
			'limited to 1 per "stepperName", show steps',
			`whose "stepperName" is "TestSteps", whose "method" is less than "${pivot}", show steps`,
			`whose "stepperName" is "TestSteps", whose "method" is more than "${pivot}", show steps`,
		];
		const result = await passWithDefaults([{ path: "/features/test.feature", content: lines.join("\n") }], [Haibun, TestSteps, LogicStepper]);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		const listed = (line: string) => readStepSummaries(productsOfLine(result, line)).steps.map((step) => step.method);
		expect(listed(itemAt(lines, 0))).toEqual(methods.slice(1));
		expect(listed(itemAt(lines, 1))).toEqual([methods.at(-1)]);
		expect(listed(itemAt(lines, 2)).sort()).toEqual(methods);
		const perStepper = listed(itemAt(lines, 3));
		expect(new Set(perStepper.map((method) => method.split("-")[0])).size, "one step of each stepper").toBe(perStepper.length);
		expect(listed(itemAt(lines, 4)).sort(), "is less than orders by text").toEqual(methods.filter((method) => method < pivot));
		expect(listed(itemAt(lines, 5)).sort(), "is more than keeps those after it").toEqual(methods.filter((method) => method > pivot));
	});

	it("passes where a statement's list holds exactly or at least a count, waits for it under until, and is refused with the count it holds", async () => {
		const count = Object.keys(new TestSteps().steps).length;
		const holding = [
			`exactly ${count}, matching "TestSteps-", show steps`,
			'at least 1, matching "TestSteps-", show steps',
			'until at least 1, matching "TestSteps-", show steps within "1s"',
		];
		expect((await passWithDefaults(holding.join("\n"), [Haibun, TestSteps, LogicStepper])).ok).toBe(true);
		const refused = await failWithDefaults(`exactly ${count + 1}, matching "TestSteps-", show steps`, [Haibun, TestSteps, LogicStepper]);
		expect(refused.failure?.error.message).toContain(listCountRefusal(count, count + 1));
	});

	it("proves a statement as of a step, which a read at a step reads", async () => {
		const read: Array<TAsOf | undefined> = [];
		class ReadsAsOf extends AStepper {
			description = "Records the step whose actuality a read reads.";
			steps = declareSteps({
				readsAsOf: {
					description: TEST_STEP,
					gwta: "read as of the step",
					readsQualifiers: ["asOf"],
					action: () => (read.push(inCall()?.qualified?.asOf), Promise.resolve(actionOK())),
				},
			});
		}
		const result = await passWithDefaults("as of 0.1, read as of the step\nread as of the step", [Haibun, ReadsAsOf, LogicStepper]);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		expect(read).toEqual([[0, 1], undefined]);
	});

	it("proves a statement at an access level, which each write of it reads, and refuses a level a record isn't stored at", async () => {
		const levels: Array<string | undefined> = [];
		class WritesAtLevel extends AStepper {
			description = "Records the level a write of the call reads.";
			steps = declareSteps({
				writesAtLevel: {
					description: TEST_STEP,
					gwta: "write at the call's level",
					readsQualifiers: ["atAccess"],
					action: () => (levels.push(callWriteLevel()), Promise.resolve(actionOK())),
				},
			});
		}
		const result = await passWithDefaults(`at access ${Access.disclosed}, write at the call's level\nwrite at the call's level`, [Haibun, WritesAtLevel, LogicStepper]);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		expect(levels).toEqual([Access.disclosed, undefined]);
		const refused = await failWithDefaults("at access all, write at the call's level", [Haibun, WritesAtLevel, LogicStepper]);
		expect(refused.ok).toBe(false);
	});

	it("proves a statement for each item of a statement's list, with the item and its values bound, and refuses the products of a reading", async () => {
		const noted: string[] = [];
		class Notes extends AStepper {
			description = "Records what a statement notes.";
			steps = declareSteps({ note: { description: TEST_STEP, gwta: "note {value: text}", action: ({ value }) => (noted.push(value), Promise.resolve(actionOK())) } });
		}
		const result = await passWithDefaults('for each step of whose "method" matches "-pass", show steps: note step.method', [Haibun, TestSteps, Notes, LogicStepper]);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		const kept = readStepSummaries(productsOfLine(result, "show steps")).steps.flatMap(({ method }) => (method.toLowerCase().includes("-pass") ? [method] : []));
		expect(noted, "once for each step the list's combinator keeps").toEqual(kept);
		expect(noted).toContain("TestSteps-passes");
		const refused = await failWithDefaults(`counting holding only "Read:${Access.unrestricted}", show steps`, [Haibun, AuthorityStepper, TestSteps, LogicStepper]);
		expect(refused.failure?.error.message).toContain(productsByReadingRefusal(`holding only "Read:${Access.unrestricted}", show steps`));
	});

	it("states which steps a caller may call, as the principal it acts for holds them, and lists the steps it can't call with the action each requires", async () => {
		const shown: TStepSummaries[] = [];
		class ActsForAnother extends AStepper {
			description = "Lists steps as a caller holding only an unrestricted read, alone and acting for one holding every action.";
			steps = declareSteps({
				actsForAnother: {
					description: TEST_STEP,
					gwta: "list steps for another",
					action: async () => {
						const haibun = this.getWorld().runtime.steppers?.find((stepper) => stepper instanceof Haibun) as Haibun;
						const list = async () => readStepSummaries((await haibun.steps.showSteps.action()).products);
						shown.push(
							await runAuthorizedWith([`Read:${Access.unrestricted}`], list),
							await runInCall({ ...callOfTest(), shown: RUN_AUTHORITY }, () => runAuthorizedWith([`Read:${Access.unrestricted}`], list)),
						);
						return actionOK();
					},
				},
			});
		}
		const result = await passWithDefaults(
			[{ path: "/features/test.feature", content: `list steps for another\n${SHOW_STEPS_LINE}` }],
			[Haibun, TestSteps, ActsForAnother, LogicStepper],
		);
		expect(result.ok).toBe(true);
		const [asReader, asPrincipal] = shown;
		const named = (listed: TStepSummaries | undefined, method: string) => listed?.steps.find((step) => step.method === method);
		expect(named(asReader, "TestSteps-passes"), "a step the reader doesn't hold, listed with the action it requires").toMatchObject({
			capability: "TestSteps:passes",
			callable: false,
		});
		expect(named(asReader, SHOW_STEPS_METHOD)).toMatchObject({ callable: true });
		expect(named(asPrincipal, "TestSteps-passes"), "and callable as the principal holds it").toMatchObject({ callable: true });
		const asRun = readStepSummaries(productsOfLine(result, SHOW_STEPS_LINE));
		expect(asRun.steps.map((step) => step.method)).toEqual(asReader?.steps.map((step) => step.method));
		expect(
			asRun.steps.every((step) => step.callable),
			"actuality holds every action",
		).toBe(true);
	});

	it("states whether a line resolves to one step, and which", async () => {
		const feature = { path: "/features/test.feature", content: 'validate step "passes"\nvalidate step "no step reads this"\nvalidate step "given greeting as hello"' };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, VariablesSteppers, LogicStepper]);
		expect(result.ok).toBe(true);
		const validations = (result.world.runtime.stepResults as TStepResult[]).map((stepResult) => stepResult.products).filter((products) => products?.valid !== undefined);
		expect(validations[0]).toMatchObject({ valid: true, method: "TestSteps-passes", values: {} });
		expect(validations[1]).toMatchObject({ valid: false });
		expect(validations[2], "each parameter's term as the line states it").toMatchObject({
			valid: true,
			method: "VariablesStepper-given",
			values: { what: "greeting", value: "hello" },
		});
	});

	it("treats a line naming a step its unproven caller doesn't hold as one that doesn't name a step, so validating doesn't map a step it may not call", () => {
		const steppers = [new TestSteps()];
		expect(validateStep("passes", steppers, RUN_AUTHORITY, true)).toMatchObject({ valid: true });
		expect(validateStep("passes", steppers, [`Read:${Access.unrestricted}`], false), "a step it doesn't hold").toEqual({ valid: false, error: lineMatchesNoStepRefusal("passes") });
		expect(validateStep("no step reads this", steppers, [`Read:${Access.unrestricted}`], false), "treated as a line that doesn't name a step").toEqual({
			valid: false,
			error: lineMatchesNoStepRefusal("no step reads this"),
		});
	});

	it("names the action a proven caller lacks for the one step a line states, and states a line that doesn't name a step alike for a proven and an unproven caller", () => {
		const steppers = [new TestSteps()];
		const action = requiredAction("TestSteps", "passes", new TestSteps().steps.passes);
		expect(validateStep("passes", steppers, [`Read:${Access.unrestricted}`], true)).toEqual({ valid: false, error: unheldStepSaid("passes", action), lacks: action });
		expect(validateStep("no step reads this", steppers, [`Read:${Access.unrestricted}`], true)).toEqual(
			validateStep("no step reads this", steppers, [`Read:${Access.unrestricted}`], false),
		);
	});

	it("reads a proven caller's line as a feature reads it, and not as another step the caller may call", () => {
		const { given, givenProducts } = new VariablesSteppers().steps;
		const line = "given probe as variable unset probe exists";
		const held = [`Read:${Access.confidential}`, requiredAction("VariablesStepper", "given", given)];
		const lacks = requiredAction("VariablesStepper", "givenProducts", givenProducts);
		expect(validateStep(line, [new VariablesSteppers()], held, true)).toEqual({ valid: false, error: unheldStepSaid(line, lacks), lacks });
		expect(validateStep(line, [new VariablesSteppers()], [...held, lacks], true)).toMatchObject({ valid: true, action: { actionName: "givenProducts" } });
	});
});

describe("nothing", () => {
	it("an empty line passes without acting", async () => {
		const feature = { path: "/features/test.feature", content: "" };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, LogicStepper]);
		expect(result.ok).toBe(true);
	});
});

describe("ends with", () => {
	it("ends with ok", async () => {
		const feature = { path: "/features/test.feature", content: 'ends with "OK"\nIs not reached.' };
		const result = await passWithDefaults([feature], [Haibun, LogicStepper]);
		expect(result.ok).toBe(true);
		expect(result.featureResults.length).toBe(1);
	});

	it("ends with not ok", async () => {
		const feature = { path: "/features/test.feature", content: 'ends with "not OK"\nIs not reached.' };
		const result = await failWithDefaults([feature], [Haibun, LogicStepper]);
		expect(result.ok).toBe(false);
		expect(result.featureResults.length).toBe(1);
	});
});

describe("backgrounds", () => {
	it("an implication whose action is Backgrounds shows condition, directive, background steps, then parent", async () => {
		const feature = { path: "/features/test.feature", content: "if passes then Backgrounds: bg" };
		const background = { path: "/backgrounds/bg.feature", content: `given arrived as "true"\nends with "OK"` };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);
		expect(result.ok).toBe(true);
		const seqs = itemAt(result.featureResults, 0).stepResults.map((r) => r.seqPath);
		// The condition [0,1,0,1,1], the background's steps [0,1,0,1,2,1] and [0,1,0,1,2,2] under the Backgrounds step [0,1,0,1,2], and the line [0,1,0,1]
		expect(seqs).toEqual([
			[0, 1, 0, 1, 1],
			[0, 1, 0, 1, 2, 1],
			[0, 1, 0, 1, 2, 2],
			[0, 1, 0, 1, 2],
			[0, 1, 0, 1],
		]);
	});

	it("not that with Backgrounds fails", async () => {
		const feature = { path: "/features/test.feature", content: "not that Backgrounds: bg" };
		const background = { path: "/backgrounds/bg.feature", content: "fails" };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);
		expect(result.ok).toBe(true);
	});

	it("not that with Backgrounds passes", async () => {
		const feature = { path: "/features/test.feature", content: "not that Backgrounds: bg" };
		const background = { path: "/backgrounds/bg.feature", content: "passes" };
		const result = await failWithDefaults([feature], [Haibun, TestSteps, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);
		expect(result.ok).toBe(false);
	});

	it("simple Backgrounds fails during Expand", async () => {
		const feature = { path: "/features/test.feature", content: "Backgrounds: missing" };
		const result = await failWithDefaults([feature], [Haibun, TestSteps, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, []);
		expect(result.ok).toBe(false);
		expect(result.failure?.stage).toBe("Expand");
		expect(result.failure?.error.message).toMatch(singleFeatureRefusal("missing", []));
	});

	it("not that with invalid Backgrounds fails during Resolve", async () => {
		const feature = { path: "/features/test.feature", content: "not that Backgrounds: nowhere" };
		const result = await failWithDefaults([feature], [Haibun, TestSteps, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, []);
		expect(result.ok).toBe(false);
		expect(result.failure?.stage).toBe("Resolve");
		expect(result.failure?.error.message).toMatch(singleFeatureRefusal("nowhere", []));
	});

	it("background steps have correct file path", async () => {
		const feature = { path: "/features/test.feature", content: `given ran as "false"\nif variable "ran" is "false" then Backgrounds: bg` };
		const background = { path: "/backgrounds/bg.feature", content: `given arrived as "true"\nends with "OK"` };
		const result = await passWithDefaults([feature], [Haibun, TestSteps, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);
		expect(result.ok).toBe(true);

		const paths = itemAt(result.featureResults, 0).stepResults.map((r) => r.path);
		expect(paths).toEqual([
			"test_base/features/test.feature", // binds ran
			"test_base/features/test.feature", // condition
			"test_base/backgrounds/bg.feature", // background step
			"test_base/backgrounds/bg.feature", // background step
			"test_base/features/test.feature", // Backgrounds step
			"test_base/features/test.feature", // the implication
		]);
	});

	it("feature steps have correct lineNumber", async () => {
		const feature = { path: "/features/test.feature", content: `given x as "1"\ngiven y as "2"\ngiven z as "3"` };
		const result = await passWithDefaults([feature], [VariablesSteppers, LogicStepper]);
		expect(result.ok).toBe(true);

		const lineNumbers = itemAt(result.featureResults, 0).stepResults.map((r) => r.lineNumber);
		expect(lineNumbers).toEqual([1, 2, 3]);
	});

	it("background steps have correct lineNumber from background file", async () => {
		const feature = { path: "/features/test.feature", content: "Backgrounds: bg" };
		const background = { path: "/backgrounds/bg.feature", content: `given ran as "true"\ngiven more as "value"` };
		const result = await passWithDefaults([feature], [Haibun, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);
		expect(result.ok).toBe(true);

		const bgSteps = itemAt(result.featureResults, 0).stepResults.filter((r) => r.path?.includes("backgrounds/"));
		expect(bgSteps.length).toBe(2);

		const bgLineNumbers = bgSteps.map((r) => r.lineNumber);
		expect(bgLineNumbers).toEqual([1, 2]);
	});

	it("wayfare steps have correct lineNumber and folder path", async () => {
		const background = {
			path: "/backgrounds/bg.feature",
			content: `${FEATURE_HEADING.wayfare}: Test Wayfare\n    given x as "1"\n    waypoint Test Wayfare with variable x is "1"`,
		};
		const feature = { path: "/features/test.feature", content: "Backgrounds: bg\nScenario: Run Wayfare\n    ensure Test Wayfare" };

		const result = await passWithDefaults([feature], [Haibun, WayfareStepper, VariablesSteppers, LogicStepper], DEF_PROTO_OPTIONS, [background]);
		expect(result.ok).toBe(true);

		const wayfareStep = itemAt(result.featureResults, 0).stepResults.find((r) => r.in === 'given x as "1"');
		expect(wayfareStep).toBeDefined();
		expect(wayfareStep?.lineNumber, "a wayfare's line states its own line").toBe(2);
		expect(wayfareStep?.path).toBe("test_base/backgrounds/bg.feature");

		const waypointStep = itemAt(result.featureResults, 0).stepResults.find((r) => r.in === "Test Wayfare");
		expect(waypointStep?.lineNumber, "the record of the outcome an ensure line states names that line").toBe(3);
		expect(waypointStep?.path).toBe("test_base/features/test.feature");
	});
});

describe("assuming", () => {
	const PAGE = "urn:example:page";
	const CRITERION = "urn:example:criterion";
	const ASSERTOR = { id: "urn:example:assertor", name: "an example assertor" };
	const PERSON = "did:example:person";
	const AT = "2026-12-06T00:00:00.000Z";
	/** The variable that holds the hypothesis's address. */
	const SET = "hypothesis";
	/** Who states a hypothesis: the instance, whose assertions are automatic, or a person, whose assertions are manual. */
	const MAKER = { instance: "the instance", person: "a person" } as const;
	/** Holds the instance's assertion that the page passed the criterion, and a hypothesis of a maker that it failed. */
	class Hypotheses extends AStepper {
		description = "Holds an assertion of a page and a hypothesis of it.";
		cycles = { getConcerns: () => ({ domains: earlDomainDefinitions }) };
		steps = declareSteps({
			holds: {
				description: TEST_STEP,
				gwta: `the page passed the criterion, and {maker: ${DOMAIN_TEXT}} assumes {mode: ${DOMAIN_TEXT}} it failed`,
				contract: { changes: [UNITS_GIVEN], products: DOMAIN_INDIVIDUAL_ADDRESS },
				action: async ({ maker, mode }) => {
					const store = this.getWorld().shared.getStore();
					const results = [{ test: { id: CRITERION, name: CRITERION, kind: TEST_CASE_KIND.check, accessLevel: Access.unrestricted }, result: { outcome: EARL_OUTCOME.passed } }];
					await writeEarlAssertions(
						store,
						{ accessLevel: Access.unrestricted, assertor: ASSERTOR, subject: { id: PAGE, accessLevel: Access.unrestricted }, step: "0.1", results },
						AT,
					);
					const members = [{ subject: PAGE, test: CRITERION, outcome: EARL_OUTCOME.failed, info: "assumed" }];
					const set = { "@type": EARL_LABEL.assertionSet, name: "fails", mode, members, generatedAtTime: AT, accessLevel: Access.unrestricted };
					const id =
						maker === MAKER.person
							? await inTestCallOf(personCall(PERSON, [EVERY_ACTION]), () => store.create(set))
							: await store.create({ ...set, attributedTo: referenceTo(EARL_LABEL.assertor, ASSERTOR.id) });
					return actionOKWithProducts({ persistedAs: EARL_LABEL.assertionSet, id });
				},
			},
		});
	}
	const STEPPERS = [Haibun, VariablesSteppers, WayfareStepper, Hypotheses, LogicStepper];
	/** The statement that the page's assertions of `test` state `outcome`. */
	const states = (outcome: string, test = CRITERION) => `"${PAGE}" states ${outcome} against "${test}"`;
	const WAYPOINT = { passed: "The page passed the criterion", failed: "The page failed the criterion", unstated: "The page passed an unstated test" } as const;
	/** The verdict and the result of the last line of a feature whose waypoints read the page's outcomes, after `lines`. */
	const lastOf = async (lines: string[]) => {
		const content = [
			"Feature: Hypotheses of a page",
			`${FEATURE_HEADING.wayfare}: Read the page's outcomes`,
			`waypoint ${WAYPOINT.passed} with ${states(EARL_OUTCOME.passed)}`,
			`waypoint ${WAYPOINT.failed} with ${states(EARL_OUTCOME.failed)}`,
			`waypoint ${WAYPOINT.unstated} with ${states(EARL_OUTCOME.passed, "urn:example:unstated")}`,
			"Scenario: Read the page under a hypothesis",
			...lines,
		];
		const result = await testWithWorld(getTestWorldWithOptions(), [{ path: "/features/assuming.feature", content: content.join("\n") }], STEPPERS);
		if (result.featureResults.length === 0) throw new Error(JSON.stringify(result.failure));
		const last = itemAt(result.featureResults, 0).stepResults.at(-1);
		if (last === undefined) throw new Error("the feature ran no line");
		return { verdict: verdictOf(last), last };
	};
	const holding = (maker: string, mode: string) => `given ${SET} as the page passed the criterion, and "${maker}" assumes "${mode}" it failed`;
	/** The verdict of `waypoint` under the hypothesis `maker` states by `mode`. */
	const verdictUnder = async (maker: string, mode: string, waypoint: string) => (await lastOf([holding(maker, mode), `assuming ${SET}, ${waypoint}`])).verdict;

	it("reads an automatic member against an automatic stored assertion of another outcome as a contradiction, and the stored one outside the set", async () => {
		expect(await verdictUnder(MAKER.instance, ASSUMING_MODE.inAdditionTo, WAYPOINT.passed)).toBe(VERDICT.contradiction);
		expect(await verdictUnder(MAKER.instance, ASSUMING_MODE.inAdditionTo, WAYPOINT.failed)).toBe(VERDICT.contradiction);
		expect((await lastOf([holding(MAKER.instance, ASSUMING_MODE.inAdditionTo), WAYPOINT.passed])).verdict, "outside the set").toBe(VERDICT.proved);
	});

	it("reads a manual member over an automatic stored assertion as the member's outcome, as a correction holds", async () => {
		expect(await verdictUnder(MAKER.person, ASSUMING_MODE.inAdditionTo, WAYPOINT.failed)).toBe(VERDICT.proved);
		expect(await verdictUnder(MAKER.person, ASSUMING_MODE.inAdditionTo, WAYPOINT.passed)).toBe(VERDICT.refuted);
	});

	it("reads a member of a set inPlaceOf alone, and a test neither the set nor the store states as unknown", async () => {
		expect(await verdictUnder(MAKER.instance, ASSUMING_MODE.inPlaceOf, WAYPOINT.failed)).toBe(VERDICT.proved);
		expect(await verdictUnder(MAKER.instance, ASSUMING_MODE.inPlaceOf, WAYPOINT.passed)).toBe(VERDICT.refuted);
		expect(await verdictUnder(MAKER.instance, ASSUMING_MODE.inPlaceOf, WAYPOINT.unstated)).toBe(VERDICT.unknown);
	});

	it("refuses a statement that isn't a read, and an assuming inside another, as the context opens", async () => {
		const holds = holding(MAKER.instance, ASSUMING_MODE.inPlaceOf);
		const writes = await lastOf([holds, `assuming ${SET}, the page passed the criterion, and "${MAKER.instance}" assumes "${ASSUMING_MODE.inPlaceOf}" it failed`]);
		expect(writes.last).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.invalid, field: ASSUMING_PLACEHOLDER.statements, issue: UNREAD_ISSUE.notRead } });
		const nested = await lastOf([holds, `assuming ${SET}, assuming ${SET}, ${states(EARL_OUTCOME.passed)}`]);
		expect(nested.last).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.invalid, field: ASSUMING_PLACEHOLDER.statements, issue: UNREAD_ISSUE.assumes } });
	});

	it("refuses a set the store doesn't hold as unheld, with the remedy that opens it", async () => {
		const unheld = { persistedAs: EARL_LABEL.assertionSet, id: "unheld" };
		const { last } = await lastOf([`given ${SET} as ${JSON.stringify(unheld)}`, `assuming ${SET}, ${states(EARL_OUTCOME.passed)}`]);
		expect(last).toMatchObject({ ok: false, refused: { cause: REFUSAL_CAUSE.unheld, ref: unheld }, remedy: individualRemedy(unheld) });
	});
});
