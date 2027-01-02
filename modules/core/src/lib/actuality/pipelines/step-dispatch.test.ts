import { ENTRY_KIND } from "../../steps/domains/waypoint-call.js";
import { MADE_HERE } from "../../domains/record-identity.js";
import { recordOf } from "../../records/pipelines/record-reads.js";
import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import * as z from "zod";

import { dispatchStep, nextSeqPath, proveStatements, releaseSeqPaths, stepperContext } from "./step-dispatch.js";
import { retainedProducts } from "../derivations/step-results.js";
import { buildStepRegistry, createStepHandler, StepRegistry, stepThrewSaid, type StepTool } from "../../steps/pipelines/step-registry.js";
import { stepMethodName } from "../../steps/domains/step-method.js";
import { previewNotReadRefusal, DeclaredSteps } from "../../steps/pipelines/discover-steps.js";
import { buildFeatureStepForTransport, validatedFeatureStep } from "../../steps/pipelines/call-step.js";
import { authorizeToolCapability } from "../../steps/pipelines/gate.js";
import { DeclaredQuorumSchema, type TDeclaredQuorum } from "../../domains/quorum.js";
import { REFUSAL_CAUSE, lacksActionSaid } from "../../domains/refusal.js";
import { carriedRefusal, PROVE_KEY, REMEDY } from "../../transport/domains/rpc-wire.js";
import { HOLDER_KIND } from "../../domains/caveats.js";
import {
	invalidInputRefusal,
	passingOnSaid,
	PRODUCTS_FAILED_SCHEMA_SAID,
	productsWithoutDomainRefusal,
	refusedParameterLead,
	refusedParameterSaid,
	InvalidInput,
	REQUIRED_ISSUE,
	requiredParameterSaid,
	undeclaredIssue,
	undeclaredParameterSaid,
	validateToolInput,
} from "../../steps/derivations/tool-validation.js";
import { productsOfNotStatementRefusal, recordDataNotTakenRefusal, stepArgsRefusal, typePairingRefusal, unpairedRecordIdRefusal } from "../../steps/derivations/step-tools.js";
import { NOT_JSON_TEXT_SAID } from "../../domains/json-text.js";
import { parsedStatement } from "../../steps/pipelines/populate-action-args.js";
import { AStepper, type IHasCycles, type TFeatureStep, type TStepperStep } from "../../steps/domains/stepper.js";
import { OK, OPERATOR_HOSTS, RECORDED_STATUS } from "../../domains/protocol.js";
import { itemAt } from "../../domains/item-at.js";
import { actionOK, actionOKWithProducts, actionNotOK, errorDetail, getStepperOptionName, stringOrError } from "../../domains/util.js";
import { OPTION_CATEGORY, endpointHost } from "../../domains/base-options.js";
import { getDefaultWorld, testWithWorld, callOfTest, warmPipeline, aTurn, TURN_MODEL } from "../../test/lib.js";
import { LogicStepper } from "../../test/logic-stepper.js";
import { TEST_DOMAIN, declaresTestDomains, testDomainDefinitions } from "../../test/test-domains.js";
import {
	DOMAIN_DOMAIN_KEY,
	DOMAIN_JSON,
	DOMAIN_NUMBER,
	DOMAIN_RECORD_ID,
	DOMAIN_STATEMENT,
	DOMAIN_STRING,
	individualRefDomain,
	registeredDomain,
	registerDomains,
	unregisteredDomainUseRefusal,
} from "../../domains/domains.js";
import { noteDomainDefinition } from "../../domains/note-domain.js";
import type { TWorld } from "../domains/world.js";
import {
	Access,
	type AccessLevel,
	narrowerCeiling,
	NOTE_LABEL,
	DOMAIN_PERSISTED_TYPE,
	FACT_LABEL,
	LinkRelations,
	PersistedVertexSchema,
	SEQ_PATH_LABEL,
	AccessQuery,
	type Visibility,
} from "../../domains/resources.js";
import { recordTime } from "../domains/record-time.js";
import { SEQ_PATH_EDGE, SEQ_PATH_FIELD, actualityFeatureOf, factIdOf, formatRecordName } from "../domains/seq-path.js";
import { readUpTo, equalTo } from "../../records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS, type TStepLink } from "../../domains/hypermedia.js";
import { factDomainDefinition } from "../../records/domains/facts.js";
import { streamContext, streamOver } from "../../transport/domains/step-stream-context.js";
import { actionsRequired, capabilityAllows, READS_NOTHING_ITSELF } from "../../domains/actions.js";
import { WRITE_FILES_ACTION } from "../../domains/storage-port.js";
import {
	attributedCall,
	CALLER_KIND,
	inCall,
	inStep,
	operatorRuns,
	readingAt,
	RUN_AUTHORITY,
	runAuthorizedWith,
	runInTurn,
	runInCall,
	runReadingAt,
	stepAttributedTo,
	verifiedCallerAt,
	WITHOUT_READ_REFUSAL,
	type TCallContext,
} from "../../domains/capability-context.js";
import { ActionSchema, readAction } from "../../domains/actions.js";
import { DomainKeySchema } from "../../domains/domains.js";
import { StepMethodSchema } from "../../steps/domains/step-method.js";
import { TEST_STEP } from "../../test/test-step.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import { referencedIds, WRITE_VERB } from "../../records/domains/unit.js";
import { influencesOf } from "../../records/derivations/stated-influences.js";
import { bodyByMediaType } from "../../records/pipelines/body-reads.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { declareSteps } from "../../steps/domains/stepper.js";
import { RECORDED_READ_SAID, recordChange, typeOfChange } from "../../steps/domains/contract.js";
import { declareDomain } from "../../domains/declared-at.js";
import { OUTSIDE_ACTION, type TOutsideAction } from "../../domains/vocabularies.js";

/** The contract part of a test step that acts outside the store, so it is a write that dispatch records and a caller calls by its name. */
const ACTS_OUTSIDE = { actionType: OUTSIDE_ACTION.update } as const;

// --- Test Steppers ---

class PlainStepper extends AStepper {
	description = "A step that takes a name and returns OK.";
	steps = declareSteps({
		greet: {
			description: TEST_STEP,
			gwta: "say hello to {name}",
			action: ({ name }) => {
				return OK;
			},
		},
	});
}

class ProductStepper extends AStepper {
	description = "Steps that return a count, fail and throw, for the dispatch tests.";
	cycles = declaresTestDomains();
	steps = declareSteps({
		getCount: {
			description: TEST_STEP,
			gwta: "get the count",
			contract: { ...ACTS_OUTSIDE, products: TEST_DOMAIN.count },
			action: () => {
				return actionOKWithProducts({ count: 42 });
			},
		},
		failStep: {
			description: TEST_STEP,
			gwta: "fail on purpose",
			action: () => {
				return actionNotOK("intentional failure");
			},
		},
		throwStep: {
			description: TEST_STEP,
			gwta: "throw an error",
			action: () => {
				throw new Error("boom");
			},
		},
	});
}

/** A tool a transport carries without the step's definition, as a remote host's tool arrives. */
const carrierTool = (stepperName: string, stepName: string, pattern: string, paramDomains: Record<string, string>): StepTool => ({
	descriptor: {
		kind: ENTRY_KIND.step,
		method: stepMethodName(stepperName, stepName),
		stepperName,
		stepperDescription: "a stepper a transport names",
		stepName,
		pattern,
		description: TEST_STEP,
		paramDomains: Object.fromEntries(Object.entries(paramDomains).map(([name, key]) => [name, DomainKeySchema.parse(key)])),
		capability: ActionSchema.parse(`${stepperName}:${stepName}`),
		kaname: false,
		fallback: false,
		answersTheTurn: false,
		inputSchema: { type: "object", properties: {}, required: [] },
	},
	paramDomainKeys: new Map(Object.entries(paramDomains)),
	transport: "remote",
	isAsync: true,
	handler: async () => OK,
});

const [COUNT, COUNT_UNNAMED, ANSWER_AS, PASS_ON, ANSWER_WRONGLY] = ["count", "count unnamed", "answer as", "pass on", "answer wrongly as"];

/** Steps that return a count, steps that run a statement and return its products with or without a contract naming the
 *  statement, and a step whose contract names its statement and returns other products. */
class PassesOn extends AStepper implements IHasCycles {
	description = "Steps that return a count, steps that run a statement and return its products, and a step that returns other products.";
	cycles = declaresTestDomains();
	private steppers: AStepper[] = [];
	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}
	private ran = ({ what }: { what: TFeatureStep[] }, featureStep: TFeatureStep) => proveStatements(stepperContext(this.getWorld(), this.steppers), featureStep, what);
	steps = declareSteps({
		counts: {
			capability: READS_NOTHING_ITSELF,
			description: TEST_STEP,
			gwta: COUNT,
			contract: { products: TEST_DOMAIN.count },
			action: async () => actionOKWithProducts({ count: 1 }),
		},
		unnamed: { description: TEST_STEP, gwta: COUNT_UNNAMED, action: async () => actionOKWithProducts({ count: 1 }) },
		answersAs: { capability: READS_NOTHING_ITSELF, description: TEST_STEP, gwta: `${ANSWER_AS} {what: statement}`, contract: { products: { of: "what" } }, action: this.ran },
		passesOn: { description: TEST_STEP, gwta: `${PASS_ON} {what: statement}`, action: this.ran },
		answersWrongly: {
			capability: READS_NOTHING_ITSELF,
			description: TEST_STEP,
			gwta: `${ANSWER_WRONGLY} {what: statement}`,
			contract: { products: { of: "what" } },
			action: async () => actionOKWithProducts({ said: "no count" }),
		},
	});
}

class CapabilityStepper extends AStepper {
	description = "A step that requires CapabilityStepper:protected, and one that also requires the write of the host's files.";
	steps = declareSteps({
		protectedPing: { description: TEST_STEP, gwta: "protected ping", capability: "CapabilityStepper:protected", action: () => OK },
		copyOut: { description: TEST_STEP, gwta: "copy out", alsoRequires: [WRITE_FILES_ACTION], action: () => OK },
	});
}

/** Returns the value of the count fact of the step at `path`, or undefined where the store doesn't hold one. */
const countFact = async (world: TWorld, path: number[]) =>
	(await readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: FACT_LABEL, filters: equalTo({ domain: TEST_DOMAIN.count }) }, MAX_PAGE_ROWS)).find(
		(fact) => fact.id === factIdOf({ actuality: actualityFeatureOf(world.tag), path }),
	)?.value;

describe("the counts of a call's paths", () => {
	it("are released under the call's seqPath once it ends, and a call whose path shares its digits keeps its own", () => {
		const world = getDefaultWorld();
		const [ended, sharing] = [
			[-7, 1],
			[-7, 10],
		];
		nextSeqPath(world, nextSeqPath(world, ended));
		nextSeqPath(world, sharing);
		releaseSeqPaths(world, ended);
		expect([...world.runtime.seqPaths.keys()]).toEqual(["-7.10"]);
	});
});

describe("step-dispatch", () => {
	let world: TWorld;

	beforeAll(warmPipeline);

	beforeEach(() => {
		world = getDefaultWorld();
		registerDomains(world, [testDomainDefinitions]);
	});

	describe("stepMethodName", () => {
		it("creates name from strings", () => {
			expect(stepMethodName("MyStepper", "doThing")).toBe("MyStepper-doThing");
		});

		it("creates name from AStepper instance", () => {
			const stepper = new PlainStepper();
			expect(stepMethodName(stepper, "greet")).toBe("PlainStepper-greet");
		});

		it("creates name from object with name", () => {
			expect(stepMethodName({ name: "Foo" }, "bar")).toBe("Foo-bar");
		});
	});

	describe("buildStepRegistry", () => {
		it("registers exposed steps", () => {
			const stepper = new PlainStepper();
			const registry = buildStepRegistry([stepper], world);
			expect(registry.has("PlainStepper-greet")).toBe(true);
		});

		it("includes outputSchema when defined", () => {
			const stepper = new ProductStepper();
			const registry = buildStepRegistry([stepper], world);
			const tool = registry.get("ProductStepper-getCount");
			expect(tool?.descriptor.outputSchema).toBeDefined();
		});

		it("builds input schema with required params", () => {
			const stepper = new PlainStepper();
			const registry = buildStepRegistry([stepper], world);
			const tool = registry.get("PlainStepper-greet");
			expect(tool?.descriptor.inputSchema.required).toContain("name");
			expect(tool?.descriptor.inputSchema.properties.name).toBeDefined();
		});

		it("propagates step capability metadata", () => {
			const stepper = new CapabilityStepper();
			const registry = buildStepRegistry([stepper], world);
			expect(registry.get("CapabilityStepper-protectedPing")?.descriptor.capability).toBe("CapabilityStepper:protected");
		});

		it("states the actions a step also requires", () => {
			const registry = buildStepRegistry([new CapabilityStepper()], world);
			expect(registry.get("CapabilityStepper-copyOut")?.descriptor.alsoRequires).toEqual([WRITE_FILES_ACTION]);
			expect(registry.get("CapabilityStepper-protectedPing")?.descriptor, "a step that requires its own action alone").not.toHaveProperty("alsoRequires");
		});
	});

	describe("authorizeToolCapability", () => {
		it("allows exact capability match", () => {
			expect(capabilityAllows("CapabilityStepper:protected", "CapabilityStepper:protected")).toBe(true);
		});

		it("allows wildcard capability prefix", () => {
			expect(capabilityAllows("CapabilityStepper:*", "CapabilityStepper:protected")).toBe(true);
		});

		it("allows a required capability from a grant set", () => {
			expect(capabilityAllows(["Other:*", "CapabilityStepper:protected"], "CapabilityStepper:protected")).toBe(true);
		});

		it("rejects missing or wrong capability", () => {
			const tool = { method: StepMethodSchema.parse("CapabilityStepper-protectedPing"), capability: ActionSchema.parse("CapabilityStepper:protected") };
			expect(() => authorizeToolCapability(tool, { capabilityAction: undefined, held: undefined, callerKind: CALLER_KIND.agent }, undefined)).toThrow(
				lacksActionSaid("CapabilityStepper:protected"),
			);
			expect(() => authorizeToolCapability(tool, { capabilityAction: "Other:*", held: "Other:*", callerKind: CALLER_KIND.agent }, undefined)).toThrow(
				lacksActionSaid("CapabilityStepper:protected"),
			);
		});

		it("authorizes a call for the action it invoked, and not for another its caller holds", () => {
			const tool = { method: StepMethodSchema.parse("CapabilityStepper-protectedPing"), capability: ActionSchema.parse("CapabilityStepper:protected") };
			const held = ["CapabilityStepper:protected", "LlmStepper:ask"];
			expect(() => authorizeToolCapability(tool, { capabilityAction: "LlmStepper:ask", held, callerKind: CALLER_KIND.agent }, undefined)).toThrow(
				lacksActionSaid("CapabilityStepper:protected"),
			);
			expect(() => authorizeToolCapability(tool, { capabilityAction: "CapabilityStepper:protected", held, callerKind: CALLER_KIND.agent }, undefined)).not.toThrow();
		});

		it("refuses a caller that holds a step's own action and lacks one the step also requires, before the step runs", async () => {
			const stepper = new CapabilityStepper();
			await stepper.setWorld(world, [stepper]);
			const { descriptor } = buildStepRegistry([stepper], world).get("CapabilityStepper-copyOut") as StepTool;
			const calledBy = (held: string[]) => () => authorizeToolCapability(descriptor, { capabilityAction: held, held, callerKind: CALLER_KIND.agent }, undefined);
			expect(calledBy([descriptor.capability])).toThrow(lacksActionSaid(WRITE_FILES_ACTION));
			expect(calledBy([WRITE_FILES_ACTION]), "its own action is still required").toThrow(lacksActionSaid(descriptor.capability));
			expect(calledBy([descriptor.capability, WRITE_FILES_ACTION])).not.toThrow();
		});

		it("refuses a step that reads above its caller's read or above the read ceiling in force for the call", () => {
			const tool = { method: StepMethodSchema.parse("CapabilityStepper-look"), capability: ActionSchema.parse("CapabilityStepper:look"), readsAt: Access.confidential };
			const invoked = "CapabilityStepper:look";
			expect(() => authorizeToolCapability(tool, { capabilityAction: invoked, held: [invoked, `Read:${Access.unrestricted}`], callerKind: CALLER_KIND.agent }, undefined)).toThrow(
				lacksActionSaid(`Read:${Access.confidential}`),
			);
			expect(
				() => authorizeToolCapability(tool, { capabilityAction: invoked, held: [invoked, `Read:${Access.confidential}`], callerKind: CALLER_KIND.agent }, undefined),
				"the read is bounded by what the caller holds",
			).not.toThrow();
			const within = (ceiling: Visibility) => () =>
				authorizeToolCapability(
					tool,
					{ capabilityAction: "*", held: "*", callerKind: CALLER_KIND.instance, readScope: { ceiling: narrowerCeiling(undefined, ceiling) } },
					undefined,
				);
			expect(within(Access.unrestricted), "the read action the call lacks as it is narrowed").toThrow(lacksActionSaid(`Read:${Access.confidential}`));
			expect(within(Access.confidential)).not.toThrow();
		});

		it("refuses an action the quorum lists outside an invoked call of that action, after the action the caller lacks", () => {
			const tool = { method: StepMethodSchema.parse("CapabilityStepper-protectedPing"), capability: ActionSchema.parse("CapabilityStepper:protected") };
			const quorum = DeclaredQuorumSchema.parse({
				required: 2,
				attesterKinds: [HOLDER_KIND.person],
				agentKeys: [],
				actions: [tool.capability],
				invokeStep: "Autonomic-invokeGranted",
				proposeStep: "Autonomic-proposeChange",
			});
			const every: TCallContext = { capabilityAction: "*", held: "*", callerKind: CALLER_KIND.instance };
			const refusalOf = (call: TCallContext, stated: TDeclaredQuorum | undefined, called: Parameters<typeof authorizeToolCapability>[0] = tool) => {
				try {
					authorizeToolCapability(called, call, stated);
					return undefined;
				} catch (caught) {
					return carriedRefusal(caught);
				}
			};
			const uninvoked = { refused: { cause: REFUSAL_CAUSE.uninvoked, requires: quorum.invokeStep }, remedy: { do: REMEDY.call, step: quorum.proposeStep } };
			expect(refusalOf(every, quorum)).toEqual(uninvoked);
			expect(refusalOf({ ...every, invokedBy: { grant: "Note:g1", confirmed: false, actions: [ActionSchema.parse("CapabilityStepper:other")] } }, quorum)).toEqual(uninvoked);
			expect(refusalOf({ ...every, invokedBy: { grant: "Note:g1", confirmed: false, actions: [tool.capability] } }, quorum)).toBeUndefined();
			expect(refusalOf(every, undefined), "an instance that doesn't declare a quorum").toBeUndefined();
			const beside = { ...tool, capability: ActionSchema.parse("CapabilityStepper:copyOut"), alsoRequires: [tool.capability] };
			expect(refusalOf(every, quorum, beside), "a step that requires the action beside its own").toEqual(uninvoked);
			expect(refusalOf({ ...every, invokedBy: { grant: "Note:g1", confirmed: false, actions: actionsRequired(beside) } }, quorum, beside)).toBeUndefined();
			expect(refusalOf(every, { ...quorum, actions: [] }), "an action the quorum doesn't list").toBeUndefined();
			expect(refusalOf({ capabilityAction: "Other:*", held: "Other:*", callerKind: CALLER_KIND.agent }, quorum)?.refused).toEqual({
				cause: REFUSAL_CAUSE.lacksAction,
				step: tool.method,
				action: tool.capability,
			});
		});
	});

	describe("validateToolInput", () => {
		const reasonOf = (w: TWorld, key: string, value: unknown): string => {
			const result = registeredDomain(w.domains, key, "a test's domain").schema.safeParse(value);
			if (result.success) throw new Error(`the domain ${key} accepts ${String(value)}`);
			return errorDetail(result.error);
		};
		const toolTaking = (gwta: string, w: TWorld) => {
			const stepper = new (class extends AStepper {
				description = "A step whose pattern each validation test supplies.";
				steps = declareSteps({ test: { description: TEST_STEP, gwta, action: async () => OK } });
			})();
			const tool = buildStepRegistry([stepper], w).get(stepMethodName(stepper, "test"));
			if (!tool) throw new Error("Expected tool to be registered");
			return tool;
		};

		it("passes valid input", () => {
			const w = getDefaultWorld();
			expect(validateToolInput([], toolTaking(`test {x: ${DOMAIN_STRING}}`, w), { x: "hello" }, w.domains).x).toBe("hello");
		});

		it("throws on missing required input", () => {
			const w = getDefaultWorld();
			const tool = toolTaking(`test {x: ${DOMAIN_STRING}}`, w);
			expect(() => validateToolInput([], tool, {}, w.domains)).toThrow(invalidInputRefusal(tool.descriptor.method, [], [requiredParameterSaid("x")]));
		});

		it("refuses a key its pattern doesn't declare, naming the key and the step", () => {
			const w = getDefaultWorld();
			const tool = toolTaking(`test {x: ${DOMAIN_STRING}}`, w);
			expect(() => validateToolInput([], tool, { x: "hello", cursor: 3 }, w.domains)).toThrow(
				invalidInputRefusal(tool.descriptor.method, [], [undeclaredParameterSaid("cursor", tool.descriptor.pattern)]),
			);
		});

		it("takes a placeholder in an optional group without requiring it, as the input schema states", () => {
			const w = getDefaultWorld();
			const tool = toolTaking(`test {x: ${DOMAIN_STRING}}( as {y: ${DOMAIN_STRING}})?`, w);
			expect(tool.descriptor.inputSchema.required, "the schema requires only the placeholders outside the group").toEqual(["x"]);
			expect(Object.keys(tool.descriptor.inputSchema.properties), "and declares both").toEqual(["x", "y"]);
			expect(validateToolInput([], tool, { x: "hello" }, w.domains), "without the optional one").toEqual({ x: "hello" });
			expect(validateToolInput([], tool, { x: "hello", y: "there" }, w.domains).y, "with it").toBe("there");
		});

		it("throws on invalid type", () => {
			const w = getDefaultWorld();
			const tool = toolTaking(`test {x: ${DOMAIN_NUMBER}}`, w);
			expect(() => validateToolInput([], tool, { x: "not-a-number" }, w.domains)).toThrow(
				invalidInputRefusal(tool.descriptor.method, [], [refusedParameterSaid("x", "not-a-number", reasonOf(w, DOMAIN_NUMBER, "not-a-number"))]),
			);
		});

		it("refuses at the field the input lacks, doesn't declare or states wrongly, which the remedy corrects, and names each other one in its message", () => {
			const w = getDefaultWorld();
			registerDomains(w, [[declareDomain({ selectors: ["point"], schema: z.object({ east: z.number().max(180) }), description: "a point" })]]);
			const tool = toolTaking("test {at: point}", w);
			const { method, pattern } = tool.descriptor;
			const refusedAt = (input: Record<string, unknown>) => {
				try {
					validateToolInput([], tool, input, w.domains);
				} catch (err) {
					if (err instanceof InvalidInput) return err.refusal;
					throw err;
				}
				throw new Error("the input is accepted");
			};
			expect(refusedAt({}), "a parameter it lacks").toEqual(fieldRefusal("at", REQUIRED_ISSUE));
			expect(refusedAt({ at: { east: 7 }, cursor: 3 }), "a key it doesn't declare").toEqual(fieldRefusal("cursor", undeclaredIssue(pattern)));
			expect(refusedAt({ at: { east: 200 } }), "a field within a value").toMatchObject(fieldRefusal("at.east", "too_big"));
			expect(() => validateToolInput([], tool, { cursor: 3 }, w.domains)).toThrow(
				invalidInputRefusal(method, [], [requiredParameterSaid("at"), undeclaredParameterSaid("cursor", pattern)]),
			);
		});

		it("takes a domain registered after the registry was built", () => {
			const w = getDefaultWorld();
			registerDomains(w, []);
			const tool = toolTaking(`test {x: ${DOMAIN_DOMAIN_KEY}}`, w);
			const LATER = "declared-later";
			expect(() => validateToolInput([], tool, { x: LATER }, w.domains), "before it is declared").toThrow(
				invalidInputRefusal(tool.descriptor.method, [], [refusedParameterSaid("x", LATER, reasonOf(w, DOMAIN_DOMAIN_KEY, LATER))]),
			);
			registerDomains(w, [[declareDomain({ selectors: [LATER], schema: z.string(), description: "a domain a feature declares" })]]);
			expect(validateToolInput([], tool, { x: LATER }, w.domains).x).toBe(LATER);
		});

		it("doesn't list the domains or types that a domain or type parameter takes, and refuses an unregistered domain", () => {
			const w = getDefaultWorld();
			const tool = toolTaking(`test {key: ${DOMAIN_DOMAIN_KEY}} {type: ${DOMAIN_PERSISTED_TYPE}}`, w);
			const { key, type } = tool.descriptor.inputSchema.properties;
			if (!key || !type) throw new Error("Expected the key and type parameters");
			expect(key.enum, "the key doesn't list a domain key").toBeUndefined();
			expect(type.enum, "the type doesn't list a type").toBeUndefined();
			expect(validateToolInput([], tool, { key: DOMAIN_NUMBER, type: "Anything" }, w.domains).key).toBe(DOMAIN_NUMBER);
			expect(() => validateToolInput([], tool, { key: "no-such-domain", type: "Anything" }, w.domains)).toThrow(
				refusedParameterSaid("key", "no-such-domain", reasonOf(w, DOMAIN_DOMAIN_KEY, "no-such-domain")),
			);
		});

		it("applies domain.coerce() when world is provided", () => {
			const w = getDefaultWorld();
			registerDomains(w, [
				[declareDomain({ selectors: ["myDomain"], schema: z.string(), coerce: (proto) => String(proto.value).toUpperCase(), description: "a value upper-cased" })],
			]);
			const stepper = new (class extends AStepper {
				description = "A step taking a value of a domain that upper-cases it.";
				steps = declareSteps({ doIt: { description: TEST_STEP, gwta: "do it with {val: myDomain}", action: async () => OK } });
			})();
			const registry = buildStepRegistry([stepper], w);
			const tool = registry.get(stepMethodName(stepper, "doIt"));
			if (!tool) throw new Error("Expected tool to be registered");
			const result = validateToolInput([], tool, { val: "hello" }, w.domains);
			expect(result.val).toBe("HELLO");
		});

		const WHAT = "what";
		it("resolves a statement to its steps at the call's seqPath, and states the statement as its text in the call's line", () => {
			const w = getDefaultWorld();
			w.runtime.backgrounds = [];
			const stepper = new (class extends AStepper {
				description = "A step that runs a statement, and a step a statement states.";
				steps = declareSteps({
					run: { description: TEST_STEP, gwta: `run {${WHAT}: ${DOMAIN_STATEMENT}}`, action: async () => OK },
					wave: { description: TEST_STEP, gwta: "wave", action: async () => OK },
				});
			})();
			const steppers = [stepper];
			const tool = buildStepRegistry(steppers, w).get(stepMethodName(stepper, "run"));
			if (!tool) throw new Error("Expected tool to be registered");
			const called = validatedFeatureStep(tool, { [WHAT]: "wave" }, [0, 3], w, steppers);
			const [step] = parsedStatement(called, WHAT);
			expect(step?.action.actionName).toBe("wave");
			expect(step?.seqPath).toEqual([0, 3, 0]);
			expect(called.in).toBe("run wave");
		});

		it("takes a reference given as an id, an object or JSON text, and refuses a number and text that isn't JSON", () => {
			const w = getDefaultWorld();
			registerDomains(w, [[individualRefDomain("test-ref", "test-target", z.string(), "a reference to a test target")]]);
			const stepper = new (class extends AStepper {
				description = "A step that revokes a record by its reference.";
				steps = declareSteps({ revoke: { description: TEST_STEP, gwta: "revoke {what: test-ref}", action: async () => OK } });
			})();
			const tool = buildStepRegistry([stepper], w).get(stepMethodName(stepper, "revoke"));
			if (!tool) throw new Error("Expected tool to be registered");
			expect(validateToolInput([], tool, { what: "urn:uuid:1" }, w.domains).what, "an id").toEqual({ id: "urn:uuid:1" });
			expect(validateToolInput([], tool, { what: { id: "urn:uuid:1" } }, w.domains).what, "a reference").toEqual({ id: "urn:uuid:1" });
			expect(validateToolInput([], tool, { what: '{"id":"urn:uuid:1"}' }, w.domains).what, "its JSON text").toEqual({ id: "urn:uuid:1" });
			expect(() => validateToolInput([], tool, { what: 7 }, w.domains), "a number").toThrow(refusedParameterSaid("what", 7, reasonOf(w, "test-ref", 7)));
			expect(() => validateToolInput([], tool, { what: '{"id":' }, w.domains), "text that isn't JSON").toThrow(refusedParameterLead("what", '{"id":'));
			expect(() => validateToolInput([], tool, { what: '{"id":' }, w.domains), "text that isn't JSON").toThrow(NOT_JSON_TEXT_SAID);
		});
	});

	describe("the definitions of the declared steps", () => {
		it("returns steps and domains", () => {
			const w = getDefaultWorld();
			registerDomains(w, [[declareDomain({ selectors: ["color"], schema: z.enum(["red", "green", "blue"]), values: ["red", "green", "blue"], description: "A colour" })]]);
			const stepper = new PlainStepper();
			const discovery = new DeclaredSteps(w, new StepRegistry([stepper], w)).definitions(RUN_AUTHORITY);
			expect(Array.isArray(discovery.steps)).toBe(true);
			expect(discovery.steps.some((m) => m.method === "PlainStepper-greet")).toBe(true);
			expect(discovery.domains).toBeDefined();
			expect(discovery.domains["color"]).toMatchObject({ description: "A colour", values: ["red", "green", "blue"] });
		});

		it("extracts enum values from a z.enum domain schema when the domain doesn't set values", () => {
			const w = getDefaultWorld();
			registerDomains(w, [[declareDomain({ selectors: ["size"], schema: z.enum(["small", "medium", "large"]), description: "T-shirt size" })]]);
			const stepper = new PlainStepper();
			const discovery = new DeclaredSteps(w, new StepRegistry([stepper], w)).definitions(RUN_AUTHORITY);
			expect(discovery.domains["size"]).toMatchObject({ description: "T-shirt size", values: ["small", "medium", "large"] });
		});
	});

	describe("a domain's preview", () => {
		/** A stepper whose read `shades of {shade}` returns the shades a term names, and whose write `paint {shade}` doesn't read. */
		class ShadeStepper extends AStepper {
			description = "Reads and writes shades, for a domain's preview.";
			steps = declareSteps({
				shadesOf: { description: TEST_STEP, readsAt: Access.unrestricted, contract: {}, gwta: "shades of {shade: shade}", action: () => OK },
				paint: { description: TEST_STEP, gwta: "paint {shade: shade}", action: () => OK },
			});
		}
		const shadeDomain = (stepName: string) =>
			declareDomain({ selectors: ["shade"], schema: z.string(), description: "A shade", ui: { preview: { method: stepMethodName("ShadeStepper", stepName), param: "shade" } } });

		it("is stated with the domain where it names a read whose parameter takes the domain", () => {
			const w = getDefaultWorld();
			registerDomains(w, [[shadeDomain("shadesOf")]]);
			const discovery = new DeclaredSteps(w, new StepRegistry([new ShadeStepper()], w)).definitions(RUN_AUTHORITY);
			expect(discovery.domains["shade"]?.ui?.preview).toEqual({ method: "ShadeStepper-shadesOf", param: "shade" });
		});

		it("refuses discovery where it names a step that isn't a read", () => {
			const w = getDefaultWorld();
			registerDomains(w, [[shadeDomain("paint")]]);
			expect(() => new DeclaredSteps(w, new StepRegistry([new ShadeStepper()], w)).definitions(RUN_AUTHORITY)).toThrow(
				previewNotReadRefusal("shade", stepMethodName("ShadeStepper", "paint"), "shade"),
			);
		});
	});

	describe("createStepHandler", () => {
		// synth names each tool by the method name the registry uses. Dispatch resolves the step built from the tool by
		// that name.
		const synth = (step: { stepperName: string; stepName: string; description: string }, input: Record<string, unknown>, seqPath: number[] = [0]) =>
			buildFeatureStepForTransport(carrierTool(step.stepperName, step.stepName, step.description, {}), input, seqPath);

		it("states a call a transport carries as the feature line for that call", () => {
			const tool = carrierTool("S", "click", "click {target: page-target}( twice)?", { target: "page-target" });
			expect(buildFeatureStepForTransport(tool, { target: "Knock" }, [0]).in).toBe('click "Knock"');
		});

		it("returns the action's products unchanged, and dispatchStep adds framework fields such as _seqPath", async () => {
			const stepper = new ProductStepper();
			const handler = createStepHandler("ProductStepper", "getCount", stepper.steps.getCount);
			const result = await handler(synth({ stepperName: "ProductStepper", stepName: "getCount", description: "" }, {}), world);
			expect(result.ok).toBe(true);
			expect(result.products).toMatchObject({ count: 42 });
			// dispatchStep adds `_seqPath`. createStepHandler leaves products unchanged so output schemas stay strict.
			expect(result.products?._seqPath).toBeUndefined();
		});

		it("returns ok for plain step", async () => {
			const stepper = new PlainStepper();
			const handler = createStepHandler("PlainStepper", "greet", stepper.steps.greet);
			const result = await handler(synth({ stepperName: "PlainStepper", stepName: "greet", description: "greet {name}" }, { name: "world" }), world);
			expect(result.ok).toBe(true);
		});

		it("the bare handler doesn't add the seqPath to products, and dispatchStep adds it after validation", async () => {
			const stepper = new ProductStepper();
			const handler = createStepHandler("ProductStepper", "getCount", stepper.steps.getCount);
			const result = await handler(synth({ stepperName: "ProductStepper", stepName: "getCount", description: "" }, {}, [2, 3, 4]), world);
			expect(result.ok).toBe(true);
			expect(result.products?._seqPath).toBeUndefined();
		});

		it("returns errorMessage for failed step", async () => {
			const stepper = new ProductStepper();
			const handler = createStepHandler("ProductStepper", "failStep", stepper.steps.failStep);
			const result = await handler(synth({ stepperName: "ProductStepper", stepName: "failStep", description: "" }, {}), world);
			expect(result.ok).toBe(false);
			expect(result.errorMessage).toBe("intentional failure");
		});

		it("catches thrown errors", async () => {
			const stepper = new ProductStepper();
			const handler = createStepHandler("ProductStepper", "throwStep", stepper.steps.throwStep);
			const result = await handler(synth({ stepperName: "ProductStepper", stepName: "throwStep", description: "" }, {}), world);
			expect(result.ok).toBe(false);
			expect(result.errorMessage, "the message it threw, as a step's refusal").toBe(stepThrewSaid("boom"));
		});

		it("populates stepValuesMap from input", async () => {
			let capturedFeatureStep: unknown;
			const stepDef = {
				description: TEST_STEP,
				gwta: "say hello to {name}",
				action: (_args: Record<string, unknown>, featureStep: unknown) => {
					capturedFeatureStep = featureStep;
					return OK;
				},
			};
			const handler = createStepHandler("Test", "greet", stepDef as TStepperStep);
			await handler(synth({ stepperName: "Test", stepName: "greet", description: "say hello to {name}" }, { name: "world" }), world);
			const fs = capturedFeatureStep as { action: { stepValuesMap?: Record<string, unknown> } };
			expect(fs.action.stepValuesMap).toBeDefined();
			expect(fs.action.stepValuesMap?.["name"]).toBeDefined();
		});
	});

	describe("dispatchStep", () => {
		it("validates, authorizes, and preserves seqPath", async () => {
			const stepper = new (class extends AStepper {
				description = "A protected step that echoes a message.";
				steps = declareSteps({
					protectedEcho: {
						description: TEST_STEP,
						gwta: "protected echo {message}",
						capability: "Remote:invoke",
						contract: { ...ACTS_OUTSIDE, products: TEST_DOMAIN.echoed },
						action: async ({ message }) => actionOKWithProducts({ echoed: message }),
					},
				});
			})();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get(stepMethodName(stepper, "protectedEcho"));
			if (!tool) throw new Error("Expected protected tool to be registered");

			const featureStep = validatedFeatureStep(tool, { message: "hello" }, [0, 7], world, steppers);
			const result = await runAuthorizedWith(["Remote:invoke"], () => dispatchStep({ registry, world, steppers }, featureStep));

			expect(result.ok).toBe(true);
			expect(result.products).toMatchObject({ echoed: "hello", _seqPath: [0, 7] });
		});

		it("runs a step dispatched inside an invoked call under the action its caller holds for it, and refuses one the caller doesn't hold", async () => {
			const INVOKED = "Outer:run";
			const NESTED = "Inner:guarded";
			const nested: { registry?: StepRegistry } = {};
			const stepper = new (class extends AStepper {
				description = "An outer step that dispatches a guarded step inside its own call.";
				steps = declareSteps({
					guarded: { description: TEST_STEP, gwta: "guarded", capability: NESTED, action: () => OK },
					outer: {
						description: TEST_STEP,
						gwta: "outer",
						capability: INVOKED,
						action: async () => {
							const registry = nested.registry;
							if (!registry) throw new Error("the registry isn't built");
							const inner = itemAt(
								[registry.get(stepMethodName(this, "guarded"))].filter((tool) => tool !== undefined),
								0,
							);
							const result = await dispatchStep({ registry, world, steppers: [this] }, buildFeatureStepForTransport(inner, {}, [0, 9, call, 1]));
							return result.ok ? OK : actionNotOK(String(result.errorMessage));
						},
					},
				});
			})();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			nested.registry = registry;
			const outer = registry.get(stepMethodName(stepper, "outer")) as StepTool;
			let call = 0;
			const invoke = (held: string[]) =>
				runInCall({ ...callOfTest(), capabilityAction: [INVOKED], held }, () =>
					dispatchStep({ registry, world, steppers }, buildFeatureStepForTransport(outer, {}, [0, 9, ++call])),
				);
			expect((await invoke([INVOKED, NESTED])).ok, "the caller's chain holds the nested step's action").toBe(true);
			const refused = await invoke([INVOKED]);
			expect(refused.ok).toBe(false);
			expect(refused.errorMessage).toContain(lacksActionSaid(NESTED));
		});

		it("validates an empty value that a caller writes against its domain, since a fact doesn't stand for a written value", async () => {
			const FILTER = "empty-means-every";
			registerDomains(world, [[declareDomain({ selectors: [FILTER], schema: z.string(), description: "a filter whose empty value matches everything" })]]);
			const stepper = new (class extends AStepper {
				description = "A step that filters by a value its domain validates.";
				steps = declareSteps({
					filters: {
						capability: READS_NOTHING_ITSELF,
						description: TEST_STEP,
						gwta: `filter by {filter: ${FILTER}}`,
						contract: { products: TEST_DOMAIN.echoed },
						action: async ({ filter }) => actionOKWithProducts({ echoed: filter }),
					},
				});
			})();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get(stepMethodName(stepper, "filters")) as StepTool;
			const result = await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, buildFeatureStepForTransport(tool, { filter: "" }, [0, 8])));
			expect(result.errorMessage).toBeUndefined();
			expect(result.products).toMatchObject({ echoed: "" });
		});

		it("gives a step the hosts that the deployment states its operator runs: those of OPERATOR_HOSTS and the host of a service address an option is set to, and none where neither is set", async () => {
			const [stated, another, called] = ["http://speech.example:8301/v1", "http://speech.example:8302/v1", "http://model.example:9876/v1"];
			const read: boolean[][] = [];
			const stepper = new (class Reaches extends AStepper {
				description = "Reads whether the operator runs three hosts.";
				options = { ENDPOINT: { base: OPTION_CATEGORY.endpoints, desc: "The address of a model's service", default: another, runs: endpointHost, parse: stringOrError } };
				steps = declareSteps({
					reaches: {
						capability: READS_NOTHING_ITSELF,
						description: TEST_STEP,
						gwta: "reach the hosts",
						action: async () => (read.push([stated, another, called].map(operatorRuns)), actionOK()),
					},
				});
			})();
			const steppers = [stepper];
			const deployments = [
				{},
				{ options: { ...world.options, [OPERATOR_HOSTS]: ["speech.example:8301"] } },
				{ moduleOptions: { [getStepperOptionName(stepper, "ENDPOINT")]: called } },
			];
			for (const deployment of deployments) {
				const deployed = { ...world, ...deployment };
				const registry = new StepRegistry(steppers, deployed);
				const tool = registry.get(stepMethodName(stepper, "reaches")) as StepTool;
				await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world: deployed, steppers }, buildFeatureStepForTransport(tool, {}, [0, 8, read.length])));
			}
			expect(read, "a default address isn't a statement, and a set address states its own port alone").toEqual([
				[false, false, false],
				[true, false, false],
				[false, false, true],
			]);
			expect(operatorRuns(stated), "outside a step nothing is stated").toBe(false);
		});

		/** Runs a line through a pipeline with the stepper that passes products on. */
		const said = async (line: string) => {
			const res = await testWithWorld(getDefaultWorld(), line, [PassesOn, LogicStepper]);
			return { ok: res.ok, error: res.failure?.error.message, products: res.featureResults[0]?.stepResults.find((r) => r.in === line)?.products };
		};

		it("refuses products whose domain a step doesn't name", async () => {
			expect((await said(COUNT_UNNAMED)).error, "a step returning products without a domain").toMatch(productsWithoutDomainRefusal("step PassesOn.unnamed"));
			expect((await said(`${PASS_ON} ${COUNT}`)).error, "a step returning its statement's products without a domain").toMatch(
				productsWithoutDomainRefusal("step PassesOn.passesOn"),
			);
		});

		it("passes on the products of its statement, through a step that also returns them", async () => {
			expect(await said(`${ANSWER_AS} ${COUNT}`), "a step returning its statement's products").toMatchObject({ ok: true, products: { count: 1 } });
			expect(await said(`${ANSWER_AS} ${ANSWER_AS} ${COUNT}`), "through a step that also returns its statement's products").toMatchObject({ ok: true, products: { count: 1 } });
		});

		it("checks what a step passes on against its statement's domain", async () => {
			const wrongly = (await said(`${ANSWER_WRONGLY} ${COUNT}`)).error;
			expect(wrongly, "products not in its statement's domain").toMatch(passingOnSaid("PassesOn", "counts"));
			expect(wrongly, "products not in its statement's domain").toMatch(PRODUCTS_FAILED_SCHEMA_SAID);
		});

		it("refuses a step that names a parameter that isn't a statement", () => {
			const naming = new (class extends AStepper {
				description = "A step that passes on the products of a parameter that isn't a statement.";
				steps = declareSteps({
					names: { capability: READS_NOTHING_ITSELF, description: TEST_STEP, gwta: "name {n: number}", contract: { products: { of: "n" } }, action: async () => OK },
				});
			})();
			expect(() => new StepRegistry([naming], world), "a step naming a parameter that doesn't take a statement").toThrow(productsOfNotStatementRefusal("n"));
		});

		it("pairs a record id with the parameter naming its type, and takes the id however a line gives it", async () => {
			const reads = new (class extends AStepper {
				description = "A step that reads a record by its type and id.";
				steps = declareSteps({
					readsRecord: {
						capability: READS_NOTHING_ITSELF,
						description: TEST_STEP,
						gwta: `read {label: ${DOMAIN_PERSISTED_TYPE}} {id: ${DOMAIN_RECORD_ID}}`,
						recordIds: { id: "label" },
						contract: { products: TEST_DOMAIN.echoed },
						action: async ({ id }) => actionOKWithProducts({ echoed: id }),
					},
				});
			})();
			const steppers = [reads];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get(stepMethodName(reads, "readsRecord")) as StepTool;
			const read = (id: unknown, path: number[]) =>
				runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, validatedFeatureStep(tool, { label: "Letter", id }, path, world, steppers)));
			for (const [given, path] of [
				["e1", [0, 31, 1]],
				[{ id: "e1" }, [0, 31, 2]],
				['{"id": "e1", "subject": "hi"}', [0, 31, 3]],
			] as const)
				expect((await read(given, [...path])).products, `the id from ${JSON.stringify(given)}`).toMatchObject({ echoed: "e1" });
			const declaring = (step: Partial<TStepperStep>) =>
				new StepRegistry(
					[
						new (class extends AStepper {
							description = "A step each test declares with what it reads.";
							steps = declareSteps({ reads: { action: async () => OK, ...step } as TStepperStep });
						})(),
					],
					world,
				);
			expect(() => declaring({ gwta: `read {label: ${DOMAIN_PERSISTED_TYPE}} {id: ${DOMAIN_RECORD_ID}}` }), "a record id that isn't paired with a parameter").toThrow(
				unpairedRecordIdRefusal("id"),
			);
			expect(() => declaring({ gwta: `read {label: string} {id: ${DOMAIN_RECORD_ID}}`, recordIds: { id: "label" } }), "paired with a parameter that doesn't name a type").toThrow(
				typePairingRefusal("recordIds", "id", "label"),
			);
			expect(
				() => declaring({ gwta: `write {label: string} {data: ${DOMAIN_JSON}}`, recordData: { data: "label" } }),
				"fields paired with a parameter that doesn't name a type",
			).toThrow(typePairingRefusal("recordData", "data", "label"));
			expect(
				() => declaring({ gwta: `write {label: ${DOMAIN_PERSISTED_TYPE}} {data: ${DOMAIN_JSON}}`, recordData: { fields: "label" } }),
				"a parameter its phrase doesn't take",
			).toThrow(recordDataNotTakenRefusal("fields"));
			expect(
				() => declaring({ gwta: `call {method: string} with {args: ${DOMAIN_JSON}}`, stepArgs: { args: "method" } }),
				"arguments paired with a parameter that doesn't name a step",
			).toThrow(stepArgsRefusal("args", "method"));
		});

		it("logs each call under its own step while two steps run at once", async () => {
			let started = 0;
			let release = () => undefined as void;
			const released = new Promise<void>((resolve) => (release = resolve));
			const stepper = new (class extends AStepper {
				description = "A step that logs its argument once two calls of it have started.";
				steps = declareSteps({
					sayOnceBothStarted: {
						description: TEST_STEP,
						gwta: "say {what} once both have started",
						action: async ({ what }) => {
							if (++started === 2) release();
							await released;
							world.eventLogger.info(what);
							return OK;
						},
					},
				});
			})();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get(stepMethodName(stepper, "sayOnceBothStarted"));
			if (!tool) throw new Error("Expected the step to be registered");
			const logged: Array<{ id: string; message: string }> = [];
			world.eventLogger.subscribe((event) => {
				if (event.kind === "log") logged.push({ id: event.id, message: event.message });
			});
			const say = (what: string, path: number[]) =>
				runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, validatedFeatureStep(tool, { what }, path, world, steppers)));
			await Promise.all([say("first", [0, 8, 1]), say("second", [0, 8, 2])]);
			expect(logged.find((log) => log.message === "first")?.id, "the first call's log names the first step").toMatch(/^0\.8\.1\.log\./);
			expect(logged.find((log) => log.message === "second")?.id, "and the second's the second").toMatch(/^0\.8\.2\.log\./);
		});

		it("denies missing capability", async () => {
			const stepper = new CapabilityStepper();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("CapabilityStepper-protectedPing");
			if (!tool) throw new Error("Expected protected tool to be registered");

			const featureStep = buildFeatureStepForTransport(tool, {}, [0, 1]);
			await expect(dispatchStep({ registry, world, steppers }, featureStep)).rejects.toThrow(lacksActionSaid("CapabilityStepper:protected"));
		});

		it("records a call a transport carries with its parameters, its result, its ask, its agent, its delegation and its read level, and a refused call with the refusal", async () => {
			const steppers = [new PlainStepper(), new ProductStepper(), new CapabilityStepper()];
			const registry = new StepRegistry(steppers, world);
			const toolOf = (method: string) => {
				const tool = registry.get(method);
				if (!tool) throw new Error(`Expected ${method} to be registered`);
				return tool;
			};
			const fieldOf = (path: number[], field: string) => world.shared.getStore().get(formatRecordName({ actuality: actualityFeatureOf(world.tag), path }), field, SEQ_PATH_LABEL);
			const bodyOf = (path: number[], mediaType: string) =>
				bodyByMediaType(world.shared.getStore(), { label: SEQ_PATH_LABEL, id: formatRecordName({ actuality: actualityFeatureOf(world.tag), path }) }, mediaType, AccessQuery.all);
			const caller = { registry, world, steppers };
			const delegated = { capabilityAction: RUN_AUTHORITY, held: RUN_AUTHORITY, delegation: { label: "Capability", id: "urn:uuid:a-delegation" }, attributedTo: "a-model" };
			const greeting = buildFeatureStepForTransport(toolOf("PlainStepper-greet"), { name: "Ada" }, [0, 30, 1]);
			const ask = await world.shared.getStore().create({ "@type": NOTE_LABEL, id: "question-1", author: "did:example:asker", accessLevel: Access.unrestricted, body: "greet Ada" });
			await runReadingAt(Access.unrestricted, () => runInCall({ ...callOfTest(), ...delegated, ask }, () => dispatchStep(caller, greeting)));
			expect(await bodyOf([0, 30, 1], MEDIA_TYPE.json), "the call's parameters").toBe('{"name":"Ada"}');
			expect(await fieldOf([0, 30, 1], SEQ_PATH_EDGE.askedIn), "the ask it ran under").toBe(ask);
			expect(await fieldOf([0, 30, 1], SEQ_PATH_FIELD.attributedTo), "the agent its caller names").toBe("a-model");
			expect(await fieldOf([0, 30, 1], SEQ_PATH_EDGE.delegation), "an edge to the record of the delegation its caller names").toBe("urn:uuid:a-delegation");
			expect(await fieldOf([0, 30, 1], LinkRelations.ACCESS_LEVEL.rel), "the read level of the call").toBe(Access.unrestricted);
			await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep(caller, buildFeatureStepForTransport(toolOf("ProductStepper-getCount"), {}, [0, 30, 2])));
			expect(JSON.parse(String(await bodyOf([0, 30, 2], MEDIA_TYPE.plain))), "the result it read back").toMatchObject({ count: 42 });
			expect(await fieldOf([0, 30, 2], LinkRelations.ACCESS_LEVEL.rel), "actuality's own call reads at confidential").toBe(Access.confidential);
			const refused = buildFeatureStepForTransport(toolOf("CapabilityStepper-protectedPing"), {}, [0, 30, 3]);
			await expect(dispatchStep({ registry, world, steppers }, refused)).rejects.toThrow(lacksActionSaid("CapabilityStepper:protected"));
			expect(await fieldOf([0, 30, 3], SEQ_PATH_FIELD.actionStatus), "a refused call is recorded as failed").toBe(RECORDED_STATUS.failed);
			expect(await fieldOf([0, 30, 3], SEQ_PATH_FIELD.error), "with the refusal").toMatch(lacksActionSaid("CapabilityStepper:protected"));
		});

		it("runs a call as the reply to a question its caller's key wrote, and refuses one that names any other question with one refusal, whose record names no question", async () => {
			registerDomains(world, [[noteDomainDefinition]]);
			const steppers = [new PlainStepper()];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("PlainStepper-greet");
			if (tool === undefined) throw new Error("PlainStepper-greet isn't registered");
			const store = world.shared.getStore();
			const [asker, other] = ["did:example:asker", "did:example:other"];
			const question = (author: string, accessLevel: AccessLevel) =>
				store.create({ "@type": NOTE_LABEL, author, accessLevel, body: `greet Ada at ${accessLevel}`, generatedAtTime: recordTime(world) });
			const [own, anothers, unread] = [await question(asker, Access.confidential), await question(other, Access.unrestricted), await question(other, Access.confidential)];
			const reply = async (path: number[], repliesTo: string, principal: string | undefined, reads: Visibility) => {
				const call = verifiedCallerAt({ held: [tool.descriptor.capability, readAction(reads)], principal, repliesTo });
				const step = validatedFeatureStep(tool, { name: "Ada" }, path, world, steppers);
				const refused = await runInCall(call, () => dispatchStep({ registry, world, steppers }, step)).then(
					() => undefined,
					(err) => {
						const refusal = carriedRefusal(err);
						if (refusal.refused === undefined) throw err;
						return refusal;
					},
				);
				const record = formatRecordName({ actuality: actualityFeatureOf(world.tag), path });
				return { refused: refused?.refused, remedy: refused?.remedy, named: await store.get(record, SEQ_PATH_EDGE.askedIn, SEQ_PATH_LABEL) };
			};
			expect(await reply([0, 31, 1], own, asker, Access.confidential), "a confidential question the caller wrote").toMatchObject({ refused: undefined, named: own });
			const refusalOf = (id: string) => ({
				refused: { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: NOTE_LABEL, id }, holder: asker },
				remedy: { do: REMEDY.edit, field: SEQ_PATH_EDGE.askedIn },
				named: undefined,
			});
			expect(await reply([0, 31, 2], anothers, asker, Access.confidential), "a question another key wrote").toEqual(refusalOf(anothers));
			expect(await reply([0, 31, 3], unread, asker, Access.unrestricted), "a question the caller may not read").toEqual(refusalOf(unread));
			expect(await reply([0, 31, 4], "absent", asker, Access.unrestricted), "a question no record holds").toEqual(refusalOf("absent"));
			expect(await reply([0, 31, 5], own, undefined, Access.confidential), "a caller that proved no key").toEqual({
				refused: { cause: REFUSAL_CAUSE.unproven },
				remedy: PROVE_KEY,
				named: undefined,
			});
		});

		it("states the agent of an attributed call on its step, and on a step that step dispatches beneath it, as a combinator does", async () => {
			const agents: (string | undefined)[] = [];
			let caller: { registry: StepRegistry; world: TWorld; steppers: AStepper[] } | undefined;
			const stepper = new (class Agented extends AStepper {
				description = "A step that dispatches another beneath it, and one that reads the agent it acts as.";
				steps = declareSteps({
					inner: {
						capability: READS_NOTHING_ITSELF,
						description: TEST_STEP,
						gwta: "act as the agent",
						contract: { changes: [] },
						action: () => {
							agents.push(stepAttributedTo());
							return Promise.resolve(actionOK());
						},
					},
					outer: {
						capability: READS_NOTHING_ITSELF,
						description: TEST_STEP,
						gwta: "act as the agent beneath",
						contract: { changes: [] },
						action: async () => {
							agents.push(stepAttributedTo());
							if (caller === undefined) throw new Error("the test dispatches through its caller");
							const tool = caller.registry.get("Agented-inner");
							if (tool === undefined) throw new Error("the test registers its inner step");
							await dispatchStep(caller, buildFeatureStepForTransport(tool, {}, [0, 31, 1, 1]));
							return actionOK();
						},
					},
				});
			})();
			const registry = new StepRegistry([stepper], world);
			caller = { registry, world, steppers: [stepper] };
			const outer = registry.get("Agented-outer");
			if (outer === undefined) throw new Error("the test registers its outer step");
			await runAuthorizedWith(RUN_AUTHORITY, () => runInCall(attributedCall(inCall(), "a-model"), () => dispatchStep(caller, buildFeatureStepForTransport(outer, {}, [0, 31, 1]))));
			expect(agents, "the agent of the call, on the step and on the step beneath it").toEqual(["a-model", "a-model"]);
		});

		it("links the influence of a turn's model on the step that opens the turn, on the step the turn calls and on the step beneath that one, and on no step beside them", async () => {
			let caller: { registry: StepRegistry; world: TWorld; steppers: AStepper[] } | undefined;
			const dispatched = async (name: string, path: number[]) => {
				const tool = caller?.registry.get(`Turning-${name}`);
				if (caller === undefined || tool === undefined) throw new Error(`the test registers its step ${name}`);
				await dispatchStep(caller, buildFeatureStepForTransport(tool, {}, path));
				return actionOK();
			};
			const acts = { description: TEST_STEP, contract: { ...ACTS_OUTSIDE, changes: [] } };
			const stepper = new (class Turning extends AStepper {
				description = "A step that asks a model, whose turn calls another step.";
				steps = declareSteps({
					ask: {
						...acts,
						gwta: "ask the model",
						action: () => runReadingAt(Access.unrestricted, () => runInTurn({ agent: TURN_MODEL }, () => dispatched("called", [0, 33, 1, 1]))),
					},
					called: { ...acts, gwta: "act in the turn", action: () => dispatched("beneath", [0, 33, 1, 1, 1]) },
					beneath: { ...acts, gwta: "act beneath the turn's step", action: () => Promise.resolve(actionOK()) },
				});
			})();
			caller = { registry: new StepRegistry([stepper], world), world, steppers: [stepper] };
			await runAuthorizedWith(RUN_AUTHORITY, async () => {
				await dispatched("ask", [0, 33, 1]);
				await dispatched("beneath", [0, 33, 2]);
			});
			const influencesAt = async (...path: number[]) => {
				const step = await recordOf(world.shared.getStore(), SEQ_PATH_LABEL, formatRecordName({ actuality: actualityFeatureOf(world.tag), path }), AccessQuery.all);
				return referencedIds(step?.[LinkRelations.QUALIFIED_INFLUENCE.rel]);
			};
			const inTurn = influencesOf(aTurn(Access.unrestricted)).map(({ id }) => id);
			expect([await influencesAt(0, 33, 1), await influencesAt(0, 33, 1, 1), await influencesAt(0, 33, 1, 1, 1)]).toEqual([inTurn, inTurn, inTurn]);
			expect(await influencesAt(0, 33, 2), "a step beside the turn").toEqual([]);
		});

		it("lists on the step's record each write a store refused during the step, where the step continues past the refusal", async () => {
			const stepper = new (class ImportsNotes extends AStepper {
				description = "A step whose contract lists an empty set of changes, which writes a note outside its contract and continues.";
				steps = declareSteps({
					importNotes: {
						description: TEST_STEP,
						gwta: "import notes",
						contract: { ...ACTS_OUTSIDE, products: TEST_DOMAIN.count, changes: [] },
						action: async () => {
							const refusal = await world.shared
								.getStore()
								.merge({ "@type": "Memo", id: "memo-1", says: "outside", accessLevel: Access.confidential })
								.then(
									() => undefined,
									(err: unknown) => err,
								);
							return refusal === undefined ? actionNotOK("the store wrote a note outside the step's contract") : actionOKWithProducts({ count: 0 });
						},
					},
				});
			})();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("ImportsNotes-importNotes");
			if (!tool) throw new Error("Expected the step to be registered");
			expect((await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, buildFeatureStepForTransport(tool, {}, [0, 31, 1])))).ok).toBe(true);
			const fieldOf = (field: string) => world.shared.getStore().get(formatRecordName({ actuality: actualityFeatureOf(world.tag), path: [0, 31, 1] }), field, SEQ_PATH_LABEL);
			expect(await fieldOf(SEQ_PATH_FIELD.refusedWrites), "each refused write").toEqual(["Memo.says"]);
		});

		it("writes the type a parameter names where its contract states that it changes that type, and refuses a write of another type", async () => {
			const stepper = new (class WritesNamed extends AStepper {
				description = "A step whose contract states that it changes the type its parameter names, which writes that type and then another.";
				steps = declareSteps({
					writeNamed: {
						description: TEST_STEP,
						gwta: `write a {label: ${DOMAIN_PERSISTED_TYPE}}`,
						contract: { products: TEST_DOMAIN.count, changes: [typeOfChange("label")] },
						action: async ({ label }) => {
							const store = world.shared.getStore();
							await store.merge({ "@type": label, id: "named-1", author: "did:example:writer", accessLevel: Access.unrestricted, body: "the named type" });
							const other = await store.merge({ "@type": "Memo", id: "memo-2", says: "another type", accessLevel: Access.confidential }).then(
								() => undefined,
								(err: unknown) => err,
							);
							return other === undefined ? actionNotOK("the store wrote a type the step's parameter doesn't name") : actionOKWithProducts({ count: 1 });
						},
					},
				});
			})();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("WritesNamed-writeNamed");
			if (!tool) throw new Error("Expected the step to be registered");
			const done = await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, buildFeatureStepForTransport(tool, { label: NOTE_LABEL }, [0, 32, 1])));
			expect(done.ok, "the write of the type the parameter names passes").toBe(true);
			expect(await world.shared.getStore().get("named-1", "body", NOTE_LABEL)).toBe("the named type");
			const fieldOf = (field: string) => world.shared.getStore().get(formatRecordName({ actuality: actualityFeatureOf(world.tag), path: [0, 32, 1] }), field, SEQ_PATH_LABEL);
			expect(await fieldOf(SEQ_PATH_FIELD.refusedWrites), "the write of another type is refused").toEqual(["Memo.says"]);
		});

		describe("what the caller holds", () => {
			const NOTICE_LABEL = "HeldNotice";
			const NOTICE_ID = "notice-1";
			const NOTICE_DOMAIN = declareDomain({
				selectors: ["held-notice"],
				schema: PersistedVertexSchema.extend({ id: z.string() }),
				description: "A notice a caller writes",
				topology: { persistedAs: NOTICE_LABEL, identity: MADE_HERE, id: "id", accessLevel: Access.unrestricted, properties: { id: LinkRelations.IDENTIFIER.rel } },
			});
			class Held extends AStepper {
				description = "A step that reads at the caller's ceiling, a step that reads records, a step that writes a record, and a read step at confidential.";
				steps = declareSteps({
					writesNotice: {
						description: TEST_STEP,
						gwta: "write a notice",
						contract: { products: TEST_DOMAIN.echoed, changes: [recordChange(NOTICE_LABEL)] },
						action: async () => actionOKWithProducts({ echoed: await world.shared.getStore().merge({ accessLevel: Access.unrestricted, "@type": NOTICE_LABEL, id: NOTICE_ID }) }),
					},
					readsAtCeiling: {
						description: TEST_STEP,
						gwta: "read at the ceiling",
						contract: { ...ACTS_OUTSIDE, products: TEST_DOMAIN.readAt },
						action: async () => actionOKWithProducts({ at: readingAt() ?? "unbounded" }),
					},
					readsRecords: {
						description: TEST_STEP,
						gwta: "count the records",
						contract: { ...ACTS_OUTSIDE, products: TEST_DOMAIN.count },
						action: async () => actionOKWithProducts({ count: (await world.shared.getStore().all()).length }),
					},
					describesItself: { description: TEST_STEP, gwta: "describe this", contract: {}, readsAt: Access.confidential, action: async () => OK },
				});
			}
			const held = () => {
				const steppers = [new Held()];
				const registry = new StepRegistry(steppers, world);
				const call = (name: string, held: string[], path: number[]) => {
					const tool = registry.get(`Held-${name}`);
					if (!tool) throw new Error(`Expected Held-${name} to be registered`);
					return runAuthorizedWith(held, () => dispatchStep({ registry, world, steppers }, buildFeatureStepForTransport(tool, {}, path)));
				};
				return {
					call,
					fieldOf: (path: number[], field: string) => world.shared.getStore().get(formatRecordName({ actuality: actualityFeatureOf(world.tag), path }), field, SEQ_PATH_LABEL),
				};
			};

			it("refuses a step that doesn't declare a capability to a caller not holding its name, and a read to a caller that doesn't hold a read", async () => {
				const { call } = held();
				await expect(call("readsAtCeiling", [], [0, 20, 1])).rejects.toThrow(lacksActionSaid("Held:readsAtCeiling"));
				await expect(call("describesItself", [], [0, 20, 2]), `a read at confidential is refused to a caller that doesn't hold Read:${Access.confidential}`).rejects.toThrow(
					lacksActionSaid(`Read:${Access.confidential}`),
				);
				expect((await call("describesItself", [`Read:${Access.confidential}`], [0, 20, 3])).ok, "a broader read allows it").toBe(true);
			});

			it("bounds what a step reads by the broadest read its caller holds", async () => {
				const { call } = held();
				expect((await call("readsAtCeiling", ["Held:readsAtCeiling", `Read:${Access.unrestricted}`], [0, 21, 1])).products?.at).toBe(Access.unrestricted);
				expect((await call("readsAtCeiling", RUN_AUTHORITY, [0, 21, 3])).products?.at, "actuality reads at the broadest level it holds").toBe(Access.confidential);
				expect((await runReadingAt(Access.unrestricted, () => call("readsAtCeiling", RUN_AUTHORITY, [0, 21, 4]))).products?.at, "and never above a ceiling already in force").toBe(
					Access.unrestricted,
				);
			});

			it("refuses each read of records to a caller that doesn't hold a read action, naming the read it lacks", async () => {
				const { call } = held();
				const ceiling = await call("readsAtCeiling", ["Held:readsAtCeiling"], [0, 23, 1]);
				expect(ceiling.ok ? ceiling.products : ceiling.errorMessage, "the step's read of its ceiling is refused").toBe(stepThrewSaid(WITHOUT_READ_REFUSAL));
				const records = await call("readsRecords", ["Held:readsRecords"], [0, 23, 2]);
				expect(records.ok ? records.products : records.errorMessage, "and so is its read of the store's records").toBe(stepThrewSaid(WITHOUT_READ_REFUSAL));
				expect((await call("readsRecords", ["Held:readsRecords", `Read:${Access.unrestricted}`], [0, 23, 3])).ok, "a caller that holds a read reads").toBe(true);
			});

			it("writes a record for a caller that holds only the write's action, at the level its type declares, and returns only the written record's id", async () => {
				registerDomains(world, [[NOTICE_DOMAIN]]);
				const { call } = held();
				const written = await call("writesNotice", ["Held:writesNotice"], [0, 24, 1]);
				expect(written.ok, written.errorMessage).toBe(true);
				expect(written.products?.echoed, "the write returns the id of the record it wrote").toBe(NOTICE_ID);
				const stored = await world.shared.getStore().query({ subject: NOTICE_ID, namedGraph: NOTICE_LABEL });
				expect(new Set(stored.map(({ accessLevel }) => accessLevel)), "at the level its type declares").toEqual(new Set([Access.unrestricted]));
				const read = await call("readsRecords", ["Held:readsRecords"], [0, 24, 2]);
				expect(read.ok ? read.products : read.errorMessage, "and the same caller's read is refused").toBe(stepThrewSaid(WITHOUT_READ_REFUSAL));
			});

			it("records what a caller's step required and held and who proved it, and doesn't record authority for actuality's own", async () => {
				const { call, fieldOf } = held();
				await runInCall({ ...callOfTest(), principal: "did:example:alice", step: undefined }, () => call("readsAtCeiling", ["Held:readsAtCeiling"], [0, 22, 1]));
				expect(await fieldOf([0, 22, 1], SEQ_PATH_FIELD.capabilityAction)).toBe("Held:readsAtCeiling");
				expect(await fieldOf([0, 22, 1], SEQ_PATH_FIELD.allowedAction)).toBe("Held:readsAtCeiling");
				expect(await fieldOf([0, 22, 1], LinkRelations.PERFORMED_BY.rel)).toBe("did:example:alice");
				await call("readsAtCeiling", RUN_AUTHORITY, [0, 22, 2]);
				expect(await fieldOf([0, 22, 2], SEQ_PATH_FIELD.capabilityAction), "actuality holds every capability, and its step doesn't record one").toBeUndefined();
				expect(await fieldOf([0, 22, 2], SEQ_PATH_FIELD.allowedAction)).toBeUndefined();
			});
		});

		it("returns the result of a read over a transport without recording the read, and records a read that a feature states in its own body", async () => {
			const stepper = new (class extends AStepper {
				description = "A read that counts.";
				steps = declareSteps({
					howMany: {
						description: TEST_STEP,
						gwta: "how many",
						readsAt: Access.confidential,
						contract: { products: TEST_DOMAIN.count },
						action: async () => actionOKWithProducts({ count: 3 }),
					},
				});
			})();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get(stepMethodName(stepper, "howMany"));
			if (!tool) throw new Error("Expected the read to be registered");
			const store = world.shared.getStore();
			const recordOf = (path: number[]) => store.query({ subject: formatRecordName({ actuality: actualityFeatureOf(world.tag), path }), namedGraph: SEQ_PATH_LABEL });

			// A page reads actuality over a transport. Every transport marks its step programmatic.
			const overATransport = buildFeatureStepForTransport(tool, {}, [0, 9, 1]);
			expect(overATransport.programmatic, "a transport marks the step programmatic").toBe(true);
			let kept = world.runtime.stepResults.length;
			const answered = await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, overATransport));
			expect(answered.ok).toBe(true);
			expect(answered.products, "the read returns its products").toMatchObject({ count: 3 });
			expect(await recordOf([0, 9, 1]), "a read over a transport doesn't leave a record").toEqual([]);
			expect(await countFact(world, [0, 9, 1]), "and doesn't leave a fact of what it returned").toBeUndefined();
			expect(world.runtime.stepResults.length, "the process doesn't keep a step result for it").toBe(kept);

			// A read a transport carries within a step, such as a model's tool call during a turn, is that step's act.
			const withinAStep = buildFeatureStepForTransport(tool, {}, [0, 9, 4]);
			await runInCall(inStep(inCall(), { seqPath: "0.9", reportsAt: undefined }), () =>
				runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, withinAStep)),
			);
			expect((await recordOf([0, 9, 4])).length, "a read a transport carries within a step is recorded").toBeGreaterThan(0);

			// A read beneath a step the feature states is the feature reading through a combinator. `given x as <a read>` takes
			// its result from the read's result, so the read is a step of actuality like the line that states it.
			const beneathAStep = buildFeatureStepForTransport(tool, {}, [0, 9, 2]);
			beneathAStep.programmatic = undefined;
			beneathAStep.isSubStep = true;
			kept = world.runtime.stepResults.length;
			await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, beneathAStep));
			expect((await recordOf([0, 9, 2])).length, "a read the feature stated through a combinator is actuality reading").toBeGreaterThan(0);
			expect(world.runtime.stepResults.length, "and actuality keeps its result").toBe(kept + 1);

			// The same read stated in a feature's own body is also a step of actuality.
			const inTheFeature = buildFeatureStepForTransport(tool, {}, [0, 9, 3]);
			inTheFeature.programmatic = undefined;
			kept = world.runtime.stepResults.length;
			const run = await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, inTheFeature));
			expect(run.ok).toBe(true);
			expect((await recordOf([0, 9, 3])).length, "a read a feature states is a step of actuality").toBeGreaterThan(0);
			expect(await countFact(world, [0, 9, 3]), "whose products are a fact of actuality").toMatchObject({ count: 3 });
			expect(world.runtime.stepResults.length, "and is kept with actuality's other steps").toBe(kept + 1);
		});

		it("records a ViewAction over a transport, which a caller holding only the least read calls, as a page opens a view", async () => {
			const stepper = new (class extends AStepper {
				description = "A view a person opens.";
				steps = declareSteps({
					showCount: {
						capability: READS_NOTHING_ITSELF,
						description: TEST_STEP,
						gwta: "show count",
						contract: { actionType: OUTSIDE_ACTION.view, products: TEST_DOMAIN.count },
						action: async () => actionOKWithProducts({ count: 3 }),
					},
				});
			})();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get(stepMethodName(stepper, "showCount"));
			if (!tool) throw new Error("Expected the view to be registered");
			const opening = buildFeatureStepForTransport(tool, {}, [0, 9, 5]);
			const opened = await runAuthorizedWith([readAction(Access.unrestricted)], () => dispatchStep({ registry, world, steppers }, opening));
			expect(opened.ok, "a read at unrestricted allows it").toBe(true);
			const subject = formatRecordName({ actuality: actualityFeatureOf(world.tag), path: [0, 9, 5] });
			const record = await world.shared.getStore().query({ subject, namedGraph: SEQ_PATH_LABEL });
			expect(record.length, "and actuality records the call").toBeGreaterThan(0);
		});

		it("doesn't record the steps a read over a transport runs beneath it, such as a waypoint's proof, and keeps their verdicts", async () => {
			const proved: Array<boolean> = [];
			const stepper = new (class extends AStepper {
				description = "A read that proves statements beneath it, as a read of the unification proves each waypoint's proof.";
				steps = declareSteps({
					holds: { description: TEST_STEP, gwta: "holds", action: async () => actionOK() },
					refutes: { description: TEST_STEP, gwta: "refutes", action: async () => actionNotOK("refuted") },
					proves: {
						description: TEST_STEP,
						gwta: "proves",
						readsAt: Access.confidential,
						contract: { products: TEST_DOMAIN.count },
						action: async () => {
							for (const [name, at] of [
								["holds", 1],
								["refutes", 2],
							] as const) {
								const nested = buildFeatureStepForTransport(registry.named(stepMethodName(stepper, name)), {}, [0, 9, 6, at]);
								nested.programmatic = undefined;
								nested.isSubStep = true;
								proved.push((await dispatchStep({ registry, world, steppers }, nested)).ok);
							}
							return actionOKWithProducts({ count: proved.length });
						},
					},
				});
			})();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const store = world.shared.getStore();
			const recordOf = (path: number[]) => store.query({ subject: formatRecordName({ actuality: actualityFeatureOf(world.tag), path }), namedGraph: SEQ_PATH_LABEL });
			const kept = world.runtime.stepResults.length;
			const counted = world.runtime.steps.count;
			const read = buildFeatureStepForTransport(registry.named(stepMethodName(stepper, "proves")), {}, [0, 9, 6]);
			expect((await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, read))).ok).toBe(true);
			expect(proved, "each statement beneath the read keeps its verdict").toEqual([true, false]);
			expect([...(await recordOf([0, 9, 6, 1])), ...(await recordOf([0, 9, 6, 2]))], "a step beneath the read doesn't leave a record").toEqual([]);
			expect(world.runtime.stepResults.length, "nor a result actuality keeps").toBe(kept);
			expect(world.runtime.steps.count, "nor a step actuality counts, which a page follows as a step's end").toBe(counted);
		});

		it("records an RPC call's results as a record of their type linked to its step, held where the steps' records are and retained as they are", async () => {
			const stepper = new (class extends AStepper {
				description = "An act that counts.";
				steps = declareSteps({
					counts: {
						capability: READS_NOTHING_ITSELF,
						description: TEST_STEP,
						gwta: "counts",
						contract: { products: TEST_DOMAIN.count },
						action: async () => actionOKWithProducts({ count: 7 }),
					},
				});
			})();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get(stepMethodName(stepper, "counts"));
			if (!tool) throw new Error("Expected the act to be registered");
			// A page's call states a seqPath of the synthetic feature, as an RPC call does.
			const path = [0, -1, 5, 1];
			const call = buildFeatureStepForTransport(tool, {}, path);
			call.programmatic = undefined;
			expect((await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, call))).ok).toBe(true);
			expect(await countFact(world, path), "the call's results are a fact").toMatchObject({ count: 7 });
			const factId = factIdOf({ actuality: actualityFeatureOf(world.tag), path });
			const linked = await world.shared.getStore().query({ subject: factId, predicate: LinkRelations.WAS_GENERATED_BY.rel });
			expect(
				linked.map((quad) => quad.object),
				"which links the call's step",
			).toEqual([formatRecordName({ actuality: actualityFeatureOf(world.tag), path })]);
			expect(factDomainDefinition.topology, "the facts are held where the steps' records are, and retained as instrumentation").toMatchObject({ instrumentation: true });
			expect(factDomainDefinition.topology).not.toHaveProperty("heldBy");
		});

		it("holds a fact of what a step retains, so actuality doesn't hold the products of a step that doesn't retain them", async () => {
			const stepper = new (class extends AStepper {
				description = "Steps whose products are retained and not retained.";
				steps = declareSteps({
					counted: {
						capability: READS_NOTHING_ITSELF,
						description: TEST_STEP,
						gwta: "counted",
						contract: { products: TEST_DOMAIN.count },
						action: async () => actionOKWithProducts({ count: 4 }),
					},
					notRetained: {
						capability: READS_NOTHING_ITSELF,
						description: TEST_STEP,
						gwta: "not retained",
						contract: { products: TEST_DOMAIN.count },
						retainProducts: false,
						action: async () => actionOKWithProducts({ count: 5 }),
					},
				});
			})();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const run = async (method: string, path: number[]) => {
				const tool = registry.get(stepMethodName(stepper, method));
				if (!tool) throw new Error(`Expected ${method} to be registered`);
				const featureStep = buildFeatureStepForTransport(tool, {}, path);
				featureStep.programmatic = undefined;
				expect((await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, featureStep))).ok).toBe(true);
			};
			await run("counted", [0, 9, 4]);
			await run("notRetained", [0, 9, 5]);
			expect(await countFact(world, [0, 9, 4])).toMatchObject({ count: 4 });
			expect(await countFact(world, [0, 9, 5])).toBeUndefined();
		});

		it("records a step its caller stopped as stopped in its record and end event, and a step that fails on its own as failed", async () => {
			const stepper = new ProductStepper();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("ProductStepper-failStep");
			if (!tool) throw new Error("Expected ProductStepper-failStep to be registered");
			const ended: string[] = [];
			world.eventLogger.subscribe((event) => {
				if (event.kind === "lifecycle" && event.type === "step" && event.stage === "end") ended.push(String(event.status));
			});
			const statusOf = (path: number[]) =>
				world.shared.getStore().get(formatRecordName({ actuality: actualityFeatureOf(world.tag), path }), SEQ_PATH_FIELD.actionStatus, SEQ_PATH_LABEL);
			const stop = new AbortController();
			stop.abort();
			await streamContext.run(
				streamOver(() => undefined, stop),
				() => runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, buildFeatureStepForTransport(tool, {}, [0, 3, 6]))),
			);
			await streamContext.run(
				streamOver(() => undefined, new AbortController()),
				() => runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, buildFeatureStepForTransport(tool, {}, [0, 3, 7]))),
			);
			expect(await statusOf([0, 3, 6]), "the stopped step's record").toBe(RECORDED_STATUS.stopped);
			expect(await statusOf([0, 3, 7]), "a step that failed on its own").toBe(RECORDED_STATUS.failed);
			expect(ended).toEqual(["stopped", "failed"]);
		});

		it("emits SeqPath quads for a passing step", async () => {
			const stepper = new ProductStepper();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("ProductStepper-getCount");
			if (!tool) throw new Error("Expected ProductStepper-getCount to be registered");

			const featureStep = buildFeatureStepForTransport(tool, {}, [0, 3, 5]);
			const result = await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, featureStep));
			expect(result.ok).toBe(true);

			const store = world.shared.getStore();
			const id = formatRecordName({ actuality: actualityFeatureOf(world.tag), path: [0, 3, 5] });
			const quads = await store.query({ subject: id, namedGraph: SEQ_PATH_LABEL });
			const byPredicate = Object.fromEntries(quads.map((q) => [q.predicate, q.object]));
			expect(byPredicate[SEQ_PATH_FIELD.actionStatus]).toBe(RECORDED_STATUS.completed);
			expect(byPredicate[SEQ_PATH_FIELD.generatedAtTime]).toEqual(expect.any(String));
			expect(byPredicate[SEQ_PATH_FIELD.endedAtTime]).toEqual(expect.any(String));
			expect(byPredicate[LinkRelations.PART_OF.rel], "a step is part of its parent step of the same actuality feature").toBe(
				formatRecordName({ actuality: actualityFeatureOf(world.tag), path: [0, 3] }),
			);
			expect(byPredicate[SEQ_PATH_FIELD.stepText]).toEqual(expect.any(String));
			// A step's end states its goal's verdict.
			expect(byPredicate[SEQ_PATH_FIELD.verdict]).toBe("proved");
		});

		it("emits SeqPath quads with status=failed for a failing step", async () => {
			const stepper = new ProductStepper();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("ProductStepper-failStep");
			if (!tool) throw new Error("Expected ProductStepper-failStep to be registered");

			const featureStep = buildFeatureStepForTransport(tool, {}, [0, 9]);
			const result = await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, featureStep));
			expect(result.ok).toBe(false);

			const store = world.shared.getStore();
			const status = await store.get(formatRecordName({ actuality: actualityFeatureOf(world.tag), path: [0, 9] }), SEQ_PATH_FIELD.actionStatus, SEQ_PATH_LABEL);
			expect(status).toBe(RECORDED_STATUS.failed);
		});

		it("creates a step's record at its start and writes it again at its end, doesn't read it (PF26), and refuses a second start at its path", async () => {
			const steppers = [new ProductStepper()];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("ProductStepper-failStep");
			if (!tool) throw new Error("Expected ProductStepper-failStep to be registered");
			const store = world.shared.getStore();
			const stepWrites: string[] = [];
			const [create, merge, get] = [store.create.bind(store), store.merge.bind(store), store.get.bind(store)];
			store.create = (node) => (node["@type"] === SEQ_PATH_LABEL && stepWrites.push(WRITE_VERB.create), create(node));
			store.merge = (node) => (node["@type"] === SEQ_PATH_LABEL && stepWrites.push(WRITE_VERB.merge), merge(node));
			store.get = (subject, predicate, namedGraph) => (namedGraph === SEQ_PATH_LABEL && stepWrites.push("get"), get(subject, predicate, namedGraph));
			await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, buildFeatureStepForTransport(tool, {}, [0, 9, 2])));
			expect(stepWrites).toEqual([WRITE_VERB.create, WRITE_VERB.merge]);
			await expect(
				runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, buildFeatureStepForTransport(tool, {}, [0, 9, 2]))),
				"dispatch allocates a path once",
			).rejects.toThrow();
			const record = (await store.query({ subject: formatRecordName({ actuality: actualityFeatureOf(world.tag), path: [0, 9, 2] }), namedGraph: SEQ_PATH_LABEL })).map(
				(q) => q.predicate,
			);
			expect(record, "the end's write holds the start's fields with how it ended").toEqual(
				expect.arrayContaining([SEQ_PATH_FIELD.stepText, SEQ_PATH_FIELD.generatedAtTime, SEQ_PATH_FIELD.endedAtTime, SEQ_PATH_FIELD.error]),
			);
		});

		it("moves the actuality machine with the step's start and end, and counts its failure", async () => {
			const steppers = [new ProductStepper()];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("ProductStepper-failStep");
			if (!tool) throw new Error("Expected ProductStepper-failStep to be registered");
			const before = world.runtime.actuality.state.get();
			await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, buildFeatureStepForTransport(tool, {}, [0, 9, 3])));
			const after = world.runtime.actuality.state.get();
			expect(after.steps).toBe(before.steps + 1);
			expect(after.open.has("0.9.3"), "the step's end closed it").toBe(false);
			expect(after.failures.at(-1)).toMatchObject({ id: "0.9.3", message: "intentional failure" });
		});
	});

	describe("domains of inputs and products", () => {
		const TestEmailSchema = z.object({ id: z.string(), subject: z.string() });

		class DomainEchoStepper extends AStepper {
			description = "A step that produces a test letter, and steps that declare domains wrongly.";
			steps = declareSteps({
				produceEmail: {
					capability: READS_NOTHING_ITSELF,
					description: TEST_STEP,
					gwta: "produce an letter",
					contract: { products: "test-letter" },
					action: () => actionOKWithProducts({ id: "e1", subject: "hi" }),
				},
				unregisteredInput: { description: TEST_STEP, gwta: "consume {who: no-such-domain}", action: () => OK },
				unknownDomain: {
					capability: READS_NOTHING_ITSELF,
					description: TEST_STEP,
					gwta: "produce a ghost",
					contract: { products: "not-registered" },
					action: () => actionOKWithProducts({}),
				},
			});
		}

		beforeEach(() => {
			registerDomains(world, [[declareDomain({ selectors: ["test-letter"], schema: TestEmailSchema, description: "Test letter" })]]);
		});

		it("records the view a step showed by its declared name", async () => {
			registerDomains(world, [
				[declareDomain({ selectors: ["test-view"], schema: z.object({}), description: "A view", ui: { component: "test-view-element", inspects: "A test view" } })],
			]);
			class ShowsAView extends AStepper {
				description = "A step that shows a view.";
				steps = declareSteps({
					showIt: { description: TEST_STEP, gwta: "show the view", contract: { ...ACTS_OUTSIDE, products: "test-view" }, action: () => actionOKWithProducts({}) },
				});
			}
			const steppers = [new ShowsAView()];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("ShowsAView-showIt");
			if (!tool) throw new Error("Expected ShowsAView-showIt to be registered");
			const featureStep = buildFeatureStepForTransport(tool, {}, [0, 7, 1]);
			await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, featureStep));
			const showed = await world.shared.getStore().get(formatRecordName({ actuality: actualityFeatureOf(world.tag), path: [0, 7, 1] }), SEQ_PATH_FIELD.showed, SEQ_PATH_LABEL);
			expect(showed, "the record names the domain of the view the step showed, and a document embeds the view by that name").toBe("test-view");
		});

		it("registers a step whose contract names a known domain", () => {
			class JustProduce extends AStepper {
				description = "A step that produces a test letter.";
				steps = declareSteps({ produceEmail: new DomainEchoStepper().steps.produceEmail });
			}
			const registry = buildStepRegistry([new JustProduce()], world);
			const tool = registry.get("JustProduce-produceEmail");
			expect(tool?.descriptor.outputSchema).toBeDefined();
		});

		it("refuses a parameter whose domain the steppers don't register, naming the step, the parameter and the domain", () => {
			class JustUnregistered extends AStepper {
				description = "A step taking a domain the steppers don't register.";
				steps = declareSteps({ unregisteredInput: new DomainEchoStepper().steps.unregisteredInput });
			}
			expect(() => buildStepRegistry([new JustUnregistered()], world)).toThrow(unregisteredDomainUseRefusal("step JustUnregistered.unregisteredInput: {who}", "no-such-domain"));
		});

		it("rejects a contract naming an unregistered domain", () => {
			class JustUnknown extends AStepper {
				description = "A step producing a domain the steppers don't register.";
				steps = declareSteps({ unknownDomain: new DomainEchoStepper().steps.unknownDomain });
			}
			expect(() => buildStepRegistry([new JustUnknown()], world)).toThrow(unregisteredDomainUseRefusal("step JustUnknown.unknownDomain: contract.products", "not-registered"));
		});
	});

	describe("_links derivation, H1 next-action affordances from paramDomains", () => {
		const PermitSchema = z.object({ id: z.string(), subject: z.string() }).describe("A signed claim about a subject.");
		const PermitRefSchema = z.object({ id: z.string() }).describe("Reference to a permit by id.");

		class IssuerStepper extends AStepper {
			description = "Steps that issue, revoke and suspend a demo permit.";
			steps = declareSteps({
				issueDemoPermit: {
					description: TEST_STEP,
					gwta: "issue demo permit",
					contract: { ...ACTS_OUTSIDE, products: "demo-permit" },
					action: () => actionOKWithProducts({ id: "permit-1", subject: "did:example:alice" }),
				},
				revokeDemo: {
					description: TEST_STEP,
					gwta: "revoke {permit: demo-permit}",
					contract: { ...ACTS_OUTSIDE, products: "demo-permit" },
					action: () => actionOKWithProducts({ id: "permit-1", subject: "did:example:alice" }),
				},
				suspendDemo: {
					description: TEST_STEP,
					gwta: "suspend {permit: demo-permit}",
					contract: { ...ACTS_OUTSIDE, products: "demo-permit" },
					action: () => actionOKWithProducts({ id: "permit-1", subject: "did:example:alice" }),
				},
				unrelatedStep: { description: TEST_STEP, gwta: "do unrelated thing {name: string}", action: () => OK },
			});
		}

		beforeEach(() => {
			registerDomains(world, [
				[
					declareDomain({ selectors: ["demo-permit"], schema: PermitSchema, description: "Verifiable permit vertex" }),
					declareDomain({ selectors: ["demo-permit-ref"], schema: PermitRefSchema, description: "Permit reference" }),
				],
			]);
		});

		it("populates `_links` with every step whose param domain matches the product's domain", async () => {
			const stepper = new IssuerStepper();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("IssuerStepper-issueDemoPermit");
			if (!tool) throw new Error("Expected IssuerStepper-issueDemoPermit to be registered");

			const featureStep = buildFeatureStepForTransport(tool, {}, [0, 1]);
			const result = await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, featureStep));
			expect(result.ok).toBe(true);

			const products = result.products as Record<string, unknown>;
			const links = products._links as Record<string, { method: string; params?: Record<string, unknown> }> | undefined;
			expect(links).toBeDefined();
			// Two steps take demo-permit as input: revoke and suspend. The issue step doesn't take demo-permit as input, so `_links` doesn't list it.
			expect(Object.keys(links ?? {}).sort()).toEqual(["revokeDemo", "suspendDemo"]);
			// The method is the full dispatch address. The params skeleton holds the product's `id`.
			expect(links?.revokeDemo).toEqual({
				method: "IssuerStepper-revokeDemo",
				params: { permit: { id: "permit-1" } },
				summary: TEST_STEP,
				asks: "act",
				capability: "IssuerStepper:revokeDemo",
			});
			expect(links?.suspendDemo).toEqual({
				method: "IssuerStepper-suspendDemo",
				params: { permit: { id: "permit-1" } },
				summary: TEST_STEP,
				asks: "act",
				capability: "IssuerStepper:suspendDemo",
			});
		});

		it("states in a link's summary that actuality records each call of a ViewAction step, and not of a ReadAction step", async () => {
			const reads = (actionType: TOutsideAction) => ({
				capability: READS_NOTHING_ITSELF,
				description: TEST_STEP,
				contract: { actionType, products: "demo-permit" },
				action: () => OK,
			});
			class ReaderStepper extends AStepper {
				description = "Steps that view and read a demo permit.";
				steps = declareSteps({
					issueDemoPermit: new IssuerStepper().steps.issueDemoPermit,
					viewDemo: { ...reads(OUTSIDE_ACTION.view), gwta: "view {permit: demo-permit}" },
					readDemo: { ...reads(OUTSIDE_ACTION.read), gwta: "read {permit: demo-permit}" },
				});
			}
			const steppers = [new ReaderStepper()];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("ReaderStepper-issueDemoPermit");
			if (!tool) throw new Error("Expected ReaderStepper-issueDemoPermit to be registered");
			const result = await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, buildFeatureStepForTransport(tool, {}, [0, 1])));
			const links = (result.products as Record<string, unknown>)._links as Record<string, TStepLink>;
			expect(links.viewDemo?.summary).toBe(`${TEST_STEP} ${RECORDED_READ_SAID}`);
			expect(links.readDemo?.summary).toBe(TEST_STEP);
		});

		it("doesn't emit `_links` when the other steps don't accept this product's domain", async () => {
			class IsolatedStepper extends AStepper {
				description = "A step whose product the other steps don't take.";
				steps = declareSteps({
					produce: {
						capability: READS_NOTHING_ITSELF,
						description: TEST_STEP,
						gwta: "produce a lone product",
						contract: { products: "lone-domain" },
						action: () => actionOKWithProducts({ id: "x" }),
					},
				});
			}
			registerDomains(world, [[declareDomain({ selectors: ["lone-domain"], schema: z.object({ id: z.string() }), description: "Lone" })]]);
			const stepper = new IsolatedStepper();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("IsolatedStepper-produce");
			if (!tool) throw new Error("Expected IsolatedStepper-produce to be registered");

			const featureStep = buildFeatureStepForTransport(tool, {}, [0, 1]);
			const result = await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, featureStep));
			expect(result.ok).toBe(true);

			const products = result.products as Record<string, unknown>;
			// The other steps don't take lone-domain. `_links` is absent rather than an empty object, so a consumer can treat a present `_links` as a non-empty Record.
			expect(products._links).toBeUndefined();
		});

		it("follows topology.ranges.id from a ref domain to the persisted domain, so a `permit-vertex` product links `revoke {permit: permit-ref}`", async () => {
			// A step takes a ref domain whose schema is `{id}` and whose topology.ranges.id names the persisted domain a step produces. The link derivation follows that range. individualRefDomain declares this range on the ref domain that a step takes to name a record by reference.
			class VertexRefStepper extends AStepper {
				description = "Steps that produce a permit vertex and revoke it by reference.";
				steps = declareSteps({
					producePermit: {
						description: TEST_STEP,
						gwta: "produce a permit",
						contract: { ...ACTS_OUTSIDE, products: "permit-vertex" },
						action: () => actionOKWithProducts({ id: "permit-1" }),
					},
					revokePermit: {
						description: TEST_STEP,
						gwta: "revoke {permit: permit-ref}",
						contract: { ...ACTS_OUTSIDE, products: "permit-revocation" },
						action: () => actionOKWithProducts({ revoked: true }),
					},
				});
			}
			registerDomains(world, [
				[
					declareDomain({ selectors: ["permit-vertex"], schema: z.object({ id: z.string() }), description: "Permit vertex" }),
					declareDomain({
						selectors: ["permit-ref"],
						schema: z.object({ id: z.string() }),
						description: "Reference to a permit by id",
						topology: { ranges: { id: "permit-vertex" } },
					}),
					declareDomain({ selectors: ["permit-revocation"], schema: z.object({ revoked: z.boolean() }), description: "Revocation outcome" }),
				],
			]);
			const stepper = new VertexRefStepper();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("VertexRefStepper-producePermit");
			if (!tool) throw new Error("Expected VertexRefStepper-producePermit to be registered");

			const featureStep = buildFeatureStepForTransport(tool, {}, [0, 1]);
			const result = await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, featureStep));
			expect(result.ok).toBe(true);

			const products = result.products as Record<string, unknown>;
			const links = products._links as Record<string, { method: string; params?: Record<string, unknown> }> | undefined;
			expect(links).toBeDefined();
			// revokePermit takes `permit-ref`, and the topology.ranges.id of `permit-ref` is "permit-vertex". The derivation follows that range and links revokePermit with the product's id as the ref's `{id}`.
			expect(links?.revokePermit).toEqual({
				method: "VertexRefStepper-revokePermit",
				params: { permit: { id: "permit-1" } },
				summary: TEST_STEP,
				asks: "act",
				capability: "VertexRefStepper:revokePermit",
			});
		});

		it("omits params skeleton when the product doesn't have an `id`: the consumer fills params from the step's shown schema", async () => {
			class IdlessStepper extends AStepper {
				description = "Steps that produce and consume a product without an id.";
				steps = declareSteps({
					produce: {
						capability: READS_NOTHING_ITSELF,
						description: TEST_STEP,
						gwta: "produce an idless thing",
						contract: { products: "idless" },
						action: () => actionOKWithProducts({ name: "thing" }),
					},
					consume: { description: TEST_STEP, gwta: "consume {what: idless}", action: () => OK },
				});
			}
			registerDomains(world, [[declareDomain({ selectors: ["idless"], schema: z.object({ name: z.string() }), description: "Idless" })]]);
			const stepper = new IdlessStepper();
			const steppers = [stepper];
			const registry = new StepRegistry(steppers, world);
			const tool = registry.get("IdlessStepper-produce");
			if (!tool) throw new Error("Expected IdlessStepper-produce to be registered");

			const featureStep = buildFeatureStepForTransport(tool, {}, [0, 1]);
			const result = await runAuthorizedWith(RUN_AUTHORITY, () => dispatchStep({ registry, world, steppers }, featureStep));
			expect(result.ok).toBe(true);

			const products = result.products as Record<string, unknown>;
			const links = products._links as Record<string, { method: string; params?: Record<string, unknown> }> | undefined;
			expect(links).toBeDefined();
			expect(links?.consume).toEqual({ method: "IdlessStepper-consume", summary: TEST_STEP, asks: "act", capability: "IdlessStepper:consume" });
		});
	});
});

describe("retainedProducts", () => {
	const p = { _component: "shu-thread-column", id: "x", rows: [1, 2, 3] };
	it("keeps all when absent or true", () => {
		expect(retainedProducts(p, undefined)).toBe(p);
		expect(retainedProducts(p, true)).toBe(p);
	});
	it("doesn't keep a product when false", () => {
		expect(retainedProducts(p, false)).toBeUndefined();
	});
	it("keeps the subset the filter returns", () => {
		const keepDescriptor = (x: Record<string, unknown>) => ({ _component: x._component, id: x.id });
		expect(retainedProducts(p, keepDescriptor)).toEqual({ _component: "shu-thread-column", id: "x" });
	});
	it("doesn't keep a product when the filter returns undefined or the step doesn't return products", () => {
		expect(retainedProducts(p, () => undefined)).toBeUndefined();
		expect(retainedProducts(undefined, (x) => x)).toBeUndefined();
	});
});
