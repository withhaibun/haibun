import { ENTRY_KIND } from "../domains/waypoint-call.js";
import { describe, expect, it } from "vitest";
import { VERDICT } from "../../domains/protocol.js";
import { UNSERVED_RECORDS } from "../../domains/resources.js";
import * as z from "zod";
import { StepRegistry, type StepTool, createStepHandler, createStepTool, stepThrewSaid } from "./step-registry.js";
import { buildFeatureStepForTransport } from "./call-step.js";
import { refusal } from "./gate.js";
import { DeclaredSteps, steppersOf } from "./discover-steps.js";
import { hostScopedMethodName } from "../domains/step-method.js";
import { AStepper, type TFeatureStep } from "../domains/stepper.js";
import { StatedRefusalError, actionNotOK, actionOK } from "../../domains/util.js";
import { SHOW_STEPS_METHOD } from "../domains/step-discovery.js";
import { PROVE_KEY, RefusedCall, refusalSaid, rpcRefusalSaid, type TRpcRefusal } from "../../transport/domains/rpc-wire.js";
import { unrepresentableFieldRefusal } from "../../domains/json-schema-of.js";
import { typeCollectionRemedy } from "../../domains/references.js";
import { getDefaultWorld } from "../../test/lib.js";
import type { TWorld } from "../../actuality/domains/world.js";
import type { TStepperStep } from "../domains/stepper.js";
import { MATCHING_METHOD, SHOW_STEP_DEFINITIONS_LINE, SHOW_STEPS_LINE, StepDefinitionsSchema, StepSummariesSchema } from "../domains/step-discovery.js";
import { RUN_AUTHORITY } from "../../domains/capability-context.js";
import { ActionSchema, EVERY_ACTION } from "../../domains/actions.js";
import { TEST_STEP } from "../../test/test-step.js";
import { declareSteps } from "../domains/stepper.js";
import { REFUSAL_CAUSE, REMEDY } from "../../domains/refusal.js";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { matchingItems } from "../../domains/lists.js";
import { Access } from "../../domains/access-levels.js";

/** A domain with date fields and a defaulted field. A persisted type's generatedAtTime is a defaulted date field. */
const RecordSchema = z.object({ subject: z.string(), dateSent: z.coerce.date(), generatedAtTime: z.coerce.date().default(() => new Date()) }).strict();

const worldWith = (schema: z.ZodType): TWorld =>
	({ domains: { "test-record": { selectors: ["test-record"], schema, description: "A dated test record." } }, runtime: { steppers: [] } }) as unknown as TWorld;

const stepDef = { description: TEST_STEP, gwta: "create record {data: test-record}", action: async () => actionOK() } as unknown as TStepperStep;

class RecordSteps extends AStepper {
	description = "steps that create records";
	steps = declareSteps({ createRecord: stepDef });
}

/** A stepper whose step's description is markdown, as a domain's description may be. */
class MediaSteps extends AStepper {
	description = "steps whose description is markdown";
	steps = declareSteps({ describeRecord: { ...stepDef, description: "Creates a record.", descriptionMedia: MEDIA_TYPE.markdown } });
}

describe("step tool input schemas", () => {
	it("a domain-typed param's schema is the domain's full JSON Schema for input, with dates as string/date-time and defaulted fields optional", () => {
		const tool = createStepTool(new RecordSteps(), "createRecord", stepDef, worldWith(RecordSchema));
		const data = tool.descriptor.inputSchema.properties.data as { properties?: Record<string, { type?: string; format?: string }>; required?: string[] };
		expect(data.properties?.subject).toMatchObject({ type: "string" });
		expect(data.properties?.dateSent).toMatchObject({ type: "string", format: "date-time" });
		expect(data.required).toContain("dateSent");
		expect(data.required).not.toContain("generatedAtTime");
	});

	it("registration throws for a domain that declares a type without a JSON Schema form, and the error names the domain and the type", () => {
		const unrepresentable = z.object({ handle: z.bigint() });
		expect(() => createStepTool(new RecordSteps(), "createRecord", stepDef, worldWith(unrepresentable))).toThrow(
			unrepresentableFieldRefusal(`step RecordSteps.createRecord: {data}'s domain "test-record"`, "bigint"),
		);
	});
});

const emptyRegistryWorld = { domains: {}, runtime: { steppers: [] } } as unknown as TWorld;

/** A stepper with one plain step. It stands for the steps actuality registers locally. */
class LocalSteps extends AStepper {
	description = "a step that passes";
	steps = declareSteps({ passes: { description: TEST_STEP, gwta: "passes", action: async () => actionOK() } });
}

/** A step that another host declares, as its proxy registers it in actuality's registry. */
const remoteTool = (stepName: string, pattern: string, capability = `RemoteSteps:${stepName}`): StepTool => ({
	descriptor: {
		kind: ENTRY_KIND.step,
		method: hostScopedMethodName(9, `RemoteSteps-${stepName}`),
		stepperName: "RemoteSteps",
		stepperDescription: "steps another host declares",
		stepName,
		pattern,
		description: TEST_STEP,
		paramDomains: {},
		capability: ActionSchema.parse(capability),
		kaname: false,
		fallback: false,
		answersTheTurn: false,
		remoteOrigin: "http://localhost:8331",
		inputSchema: { type: "object", properties: {}, required: [] },
	},
	paramDomainKeys: new Map(),
	transport: "remote",
	isAsync: true,
	handler: async () => actionOK(),
});

/** The definitions shown to a caller holding `held`. `held` defaults to RUN_AUTHORITY. Actuality's own feature holds
 *  RUN_AUTHORITY, which allows every action. */
const definitionsOf = (world: TWorld, registry: StepRegistry, held: string[] = RUN_AUTHORITY) => new DeclaredSteps(world, registry).definitions(held);
const summariesOf = (world: TWorld, registry: StepRegistry) => new DeclaredSteps(world, registry).summaries(RUN_AUTHORITY);
/** The methods of the steps a caller holding `held` may call. */
const callableMethods = (world: TWorld, registry: StepRegistry, held: string[]) =>
	definitionsOf(world, registry, held).steps.flatMap(({ capability, callable }) => (callable ? [capability] : []));

describe("what a read of actuality's declarations shows", () => {
	const emptyWorld = { domains: {}, runtime: { steppers: [] } } as unknown as TWorld;

	it("links each step's source where actuality's runtime holds the step sources, and doesn't link a source the sources don't state", () => {
		const source = { package: "@haibun/core", path: "modules/core/src/lib/steps/pipelines/step-registry.test.ts", line: 57, href: "file:///step-registry.test.ts#L57" };
		const world = {
			domains: {},
			runtime: {
				steppers: [],
				declaredSources: { step: ({ stepName }: { stepName: string }) => (stepName === "passes" ? source : undefined), domain: () => undefined, line: () => undefined },
			},
		} as unknown as TWorld;
		const registry = new StepRegistry([new LocalSteps()], world);
		registry.inject([remoteTool("listTyped", "list {domain: string}")]);
		const linked = Object.fromEntries(definitionsOf(world, registry).steps.map((step) => [step.stepName, step._links.source]));
		expect(linked).toEqual({ passes: source, listTyped: undefined });
		expect(
			definitionsOf(emptyWorld, registry).steps.every((step) => step._links.source === undefined),
			"a runtime without the sources doesn't link one",
		).toBe(true);
	});

	it("shows an injected step of another host under its host-scoped name, with that host's origin and a stepper name that includes the host", () => {
		const registry = new StepRegistry([new LocalSteps()], emptyWorld);
		registry.inject([remoteTool("listTyped", "list {domain: string}")]);
		const shown = definitionsOf(emptyWorld, registry);
		expect(shown.steps.find((step) => step.method === hostScopedMethodName(9, "RemoteSteps-listTyped"))).toMatchObject({
			pattern: "list {domain: string}",
			remoteOrigin: "http://localhost:8331",
		});
		expect(
			shown.steps.find((step) => step.method === "LocalSteps-passes"),
			"beside the local steps",
		).toBeDefined();
		expect(shown.steppers.map((entry) => entry.stepper)).toEqual(["LocalSteps", "host9_RemoteSteps"]);
	});

	it("shows a caller every step, each with whether the caller holds the action it requires", () => {
		const registry = new StepRegistry([new LocalSteps()], emptyWorld);
		registry.inject([remoteTool("write", "write {data}", "Remote:write"), remoteTool("read", "read {data}", `Read:${Access.confidential}`)]);
		expect(callableMethods(emptyWorld, registry, ["Remote:write"]), "one it holds").toEqual(["Remote:write"]);
		expect(callableMethods(emptyWorld, registry, [`Read:${Access.unrestricted}`]), "a narrower read doesn't allow a broader one").toEqual([]);
		expect(
			definitionsOf(emptyWorld, registry, []).steps.map(({ capability }) => capability),
			"and a caller that doesn't hold an action is shown every step",
		).toEqual(["LocalSteps:passes", "Remote:write", `Read:${Access.confidential}`]);
		expect(callableMethods(emptyWorld, registry, RUN_AUTHORITY), "actuality may call every step").toHaveLength(3);
	});

	it("derives the declarations once for each version of the registry's steps, and again after they change", () => {
		const registry = new StepRegistry([new LocalSteps()], emptyWorld);
		const first = definitionsOf(emptyWorld, registry);
		expect(definitionsOf(emptyWorld, registry).steppers, "held while the steps don't change").toBe(first.steppers);
		registry.inject([remoteTool("write", "write {data}", "Remote:write")]);
		expect(
			definitionsOf(emptyWorld, registry).steppers.map(({ stepper }) => stepper),
			"derived again after they change",
		).toEqual(["LocalSteps", "host9_RemoteSteps"]);
	});

	it("states one version while the steps and the domains don't change, whoever reads them, and another after a step is added", () => {
		const registry = new StepRegistry([new LocalSteps()], emptyWorld);
		const { version } = definitionsOf(emptyWorld, registry);
		expect(definitionsOf(emptyWorld, registry, []).version).toBe(version);
		expect(definitionsOf(emptyWorld, new StepRegistry([new LocalSteps()], emptyWorld)).version, "and another process that declares the same").toBe(version);
		registry.inject([remoteTool("write", "write {data}", "Remote:write")]);
		expect(definitionsOf(emptyWorld, registry).version).not.toBe(version);
	});

	it("shows each predicate that no definition states, and not one that a step's method names or a predicate of another host", () => {
		const registry = new StepRegistry([new LocalSteps()], emptyWorld);
		registry.inject([remoteTool("write", "write {data}", "Remote:write")]);
		expect(definitionsOf(emptyWorld, registry, []).predicates.map(({ name }) => name)).toEqual(["precedes"]);
	});

	it("shows every step and domain as a counted list of steps, with the steppers of the steps and the links that read their steps and definitions", () => {
		class ManySteps extends AStepper {
			description = "steps that read and write records";
			steps = declareSteps({
				readRecord: { gwta: "read record {id: record-key}", description: "Reads one record.", action: async () => actionOK() },
				writeRecord: { description: TEST_STEP, gwta: "write record {id: record-key}", action: async () => actionOK() },
			});
		}
		const world = {
			runtime: { steppers: [], records: UNSERVED_RECORDS },
			domains: {
				"record-key": { selectors: ["record-key"], schema: z.string(), description: "the id of a record" },
				colour: { selectors: ["colour"], schema: z.string(), description: "a colour" },
			},
		} as unknown as TWorld;
		const registry = new StepRegistry([new ManySteps(), new LocalSteps()], world);
		const summaries = summariesOf(world, registry);
		expect(StepSummariesSchema.parse(summaries)).toEqual(summaries);
		expect(summaries.steps.map((step) => step.method)).toEqual(["ManySteps-readRecord", "ManySteps-writeRecord", "LocalSteps-passes"]);
		expect({ total: summaries.total, saturated: summaries.saturated }, "counted, and the count is the whole list").toEqual({ total: 3, saturated: false });
		expect(summaries.steppers[0], "with each stepper, how many of its steps there are, and the link that reads its steps").toEqual({
			stepper: "ManySteps",
			description: "steps that read and write records",
			steps: 2,
			_links: { steps: { method: MATCHING_METHOD, params: { text: "ManySteps-", statement: SHOW_STEPS_LINE } } },
		});
		expect(summaries.steps[0], "a summary names the step, states what it does and links its definition").toEqual({
			kind: ENTRY_KIND.step,
			method: "ManySteps-readRecord",
			stepperName: "ManySteps",
			pattern: "read record {id: record-key}",
			description: "Reads one record.",
			capability: "ManySteps:readRecord",
			callable: true,
			_links: { definition: { method: MATCHING_METHOD, params: { text: "ManySteps-readRecord", statement: SHOW_STEP_DEFINITIONS_LINE } } },
		});
		expect(Object.keys(summaries.domains), "every domain").toEqual(["record-key", "colour"]);
		const defined = definitionsOf(world, registry);
		expect(StepDefinitionsSchema.parse(defined)).toEqual(defined);
		const [readRecord] = defined.steps;
		expect(readRecord?._links.call, "and a definition links the step's call").toEqual({ method: "ManySteps-readRecord" });
		expect(readRecord?.inputSchema.required, "with the schema of its arguments").toEqual(["id"]);
		const matched = (text: string) => matchingItems(text)({ items: defined.steps, total: defined.total, saturated: defined.saturated, partial: false });
		expect(matched("write"), "a word of the stepper's description matches the step whose own words hold it, and not each step of the stepper").toMatchObject({
			items: [{ method: "ManySteps-writeRecord" }],
		});
		expect(
			steppersOf(registry.descriptors()).map((entry) => [entry.stepper, entry.steps]),
			"and actuality's steppers are every stepper with every step",
		).toEqual([
			["ManySteps", 2],
			["LocalSteps", 1],
		]);
	});

	it("calls its change listeners once for each injection or rebuild that changes the descriptors, and not for one that keeps them", () => {
		const steppers = [new LocalSteps()];
		const registry = new StepRegistry(steppers, emptyWorld);
		let changes = 0;
		registry.onChange(() => changes++);
		registry.inject([remoteTool("listTyped", "list {domain: string}"), remoteTool("write", "write {data}")]);
		expect(changes, "two steps injected together are one change").toBe(1);
		registry.inject([remoteTool("listTyped", "list {domain: string}")]);
		expect(changes, "a step injected again as it was doesn't change the registry").toBe(1);
		registry.refresh(steppers, emptyWorld);
		expect(changes, "and a rebuild of the same steps doesn't either").toBe(1);
		class MoreSteps extends AStepper {
			description = "a step that a rebuild adds";
			steps = declareSteps({ fails: { description: TEST_STEP, gwta: "fails", action: async () => actionOK() } });
		}
		registry.refresh([...steppers, new MoreSteps()], emptyWorld);
		expect(changes, "a rebuild that adds a step is a change").toBe(2);
	});

	it("names a host-scoped step so a model can call it: letters, digits, underscores and hyphens only", () => {
		expect(hostScopedMethodName(9, "RemoteSteps-listTyped")).toMatch(/^[A-Za-z0-9_-]+$/);
	});
});

describe("a call by name of another host's step", () => {
	it("carries the host, so dispatch resolves that host's step and not the local one of the same name", () => {
		expect(
			buildFeatureStepForTransport(remoteTool("listTyped", "list {domain: string}"), { domain: "thing" }, [0, -1, 1]).targetHostId,
			"the host id from the tool's host-scoped name",
		).toBe(9);
		const local = new StepRegistry([new LocalSteps()], emptyRegistryWorld).get("LocalSteps-passes");
		if (!local) throw new Error("the local step is not registered");
		expect(buildFeatureStepForTransport(local, {}, [0, -1, 2]).targetHostId, "and undefined for a local step").toBeUndefined();
	});
});

describe("what the manifest states about a domain", () => {
	it("follows a component advertised and withdrawn in place, as a stepper does where a feature stops serving its assets", () => {
		const viewer = { name: "x-viewer", schema: z.object({}), description: "a viewer", ui: { component: "x-viewer", js: "/assets/x-viewer.js" } as unknown };
		const world = { runtime: { steppers: [] }, domains: { "x-viewer": viewer } } as unknown as TWorld;
		const registry = new StepRegistry([], world);
		expect(definitionsOf(world, registry).domains["x-viewer"]?.ui).toEqual({ component: "x-viewer", js: "/assets/x-viewer.js" });
		viewer.ui = undefined;
		expect(definitionsOf(world, registry).domains["x-viewer"]?.ui, "a withdrawn component isn't advertised").toBeUndefined();
	});
});

describe("the refusal a caller from outside actuality receives", () => {
	it("states only the proof a caller without a proven key lacks, with proving a key as its remedy, whether the step exists or not", () => {
		const registered = refusal("Pool-drain", "Pool:drain", { delegate: undefined });
		const unregistered = refusal("Pool-nowhere", undefined, { delegate: undefined });
		expect(registered).toMatchObject({ refused: { cause: REFUSAL_CAUSE.unproven }, remedy: PROVE_KEY });
		expect(rpcRefusalSaid(registered), "the refusal and its remedy's detail").toBe(rpcRefusalSaid(unregistered).replace("Pool-nowhere", "Pool-drain"));
		expect(rpcRefusalSaid(registered), "and doesn't name an action the caller could request").not.toContain("Pool:drain");
	});

	it("names the action a caller with a proven key lacks with its request as the remedy, or states that the step doesn't exist", () => {
		const remedy = { do: "request", action: "Pool:drain" } as const;
		expect(refusal("Pool-drain", "Pool:drain", { delegate: "did:key:zSwimmer" })).toEqual({
			refused: { cause: REFUSAL_CAUSE.lacksAction, action: "Pool:drain", step: "Pool-drain" },
			remedy,
			error: `Pool-drain: ${refusalSaid({ cause: REFUSAL_CAUSE.lacksAction, action: "Pool:drain" }, remedy)}`,
			verdict: VERDICT.unknown,
		});
		expect(refusal("Pool-nowhere", undefined, { delegate: "did:key:zSwimmer" })).toEqual({
			error: "Pool-nowhere: actuality doesn't register a step of this method",
			remedy: { do: REMEDY.call, step: SHOW_STEPS_METHOD },
			verdict: VERDICT.unknown,
		});
	});
});

describe("the key a refusal names to request an action from", () => {
	const [OWNER, LIFEGUARD, SWIMMER] = ["did:key:zOwner", "did:key:zLifeguard", "did:key:zSwimmer"];
	/** The chain of the swimmer's proof: the lifeguard delegated to the swimmer, and the pool's owner to the lifeguard. */
	const restsOn = { delegators: [LIFEGUARD, OWNER].map((key) => ({ key, allowedAction: [ActionSchema.parse(key === OWNER ? EVERY_ACTION : "Pool:enter")] })) };
	const refusedFor = (action: string) => refusal("Pool-step", action, { delegate: SWIMMER, restsOn });

	it("is the nearest key of the caller's own delegation that may delegate the action", () => {
		expect(refusedFor("Pool:enter")).toMatchObject({ remedy: { do: "request", action: "Pool:enter" }, delegator: LIFEGUARD });
		expect(refusedFor("Pool:drain"), "the lifeguard doesn't hold the action, and the owner does").toMatchObject({ delegator: OWNER });
	});

	it("isn't in the refusal's text, which a log and a step's record hold", () => {
		expect(rpcRefusalSaid(refusedFor("Pool:drain"))).not.toContain(OWNER);
	});

	it("isn't stated to a caller that proves no delegation, or where the caller's delegation states no key that may delegate the action", () => {
		const unproven = refusal("Pool-drain", "Pool:drain", { delegate: undefined, restsOn });
		expect(unproven).toEqual(refusal("Pool-drain", undefined, { delegate: undefined }));
		expect(refusal("Pool-drain", "Pool:drain", { delegate: SWIMMER, restsOn: { delegators: restsOn.delegators.slice(0, 1) } })).not.toHaveProperty("delegator");
	});
});

describe("a step's refusal", () => {
	const DRAIN_REFUSAL: TRpcRefusal = { error: "a call refused", remedy: { do: "request", action: "Pool:drain" }, verdict: VERDICT.refuted };
	class RefusingStepper extends AStepper {
		description = "Refuses with a remedy, and throws a refused call.";
		steps = declareSteps({
			refuses: { description: TEST_STEP, exact: "refuses", action: () => actionNotOK("the record isn't held", { remedy: typeCollectionRemedy("Letter") }) },
			throwsARefusal: { description: TEST_STEP, exact: "throws a refusal", action: () => Promise.reject(new RefusedCall(DRAIN_REFUSAL)) },
			throwsAStatedRefusal: { description: TEST_STEP, exact: "throws a stated refusal", action: () => Promise.reject(new StatedRefusalError("the invite ended", 410)) },
			throwsAnError: { description: TEST_STEP, exact: "throws an error", action: () => Promise.reject(new Error("the parent capability urn:internal isn't recorded")) },
		});
	}

	it("carries the remedy a step states, and the remedy a refused call it threw carries (CA1G6)", async () => {
		const world = getDefaultWorld();
		const stepper = new RefusingStepper();
		const featureStepOf = (name: keyof RefusingStepper["steps"] & string): TFeatureStep => ({
			in: name,
			seqPath: [0, 1],
			action: { stepperName: "RefusingStepper", actionName: name, step: stepper.steps[name] },
			statements: new Map(),
		});
		const refused = await createStepHandler("RefusingStepper", "refuses", stepper.steps.refuses)(featureStepOf("refuses"), world);
		expect(refused).toMatchObject({ ok: false, remedy: { do: "open", ref: { kind: "domain", target: { domain: "Letter" } } } });
		const thrown = await createStepHandler("RefusingStepper", "throwsARefusal", stepper.steps.throwsARefusal)(featureStepOf("throwsARefusal"), world);
		expect(thrown).toMatchObject({ ok: false, errorMessage: stepThrewSaid(rpcRefusalSaid(DRAIN_REFUSAL)), remedy: DRAIN_REFUSAL.remedy });
	});

	it("carries the status and words of a refusal a step states for a party outside the instance, and leaves them out for an error it threw", async () => {
		const world = getDefaultWorld();
		const stepper = new RefusingStepper();
		const featureStepOf = (name: keyof RefusingStepper["steps"] & string): TFeatureStep => ({
			in: name,
			seqPath: [0, 1],
			action: { stepperName: "RefusingStepper", actionName: name, step: stepper.steps[name] },
			statements: new Map(),
		});
		const stated = await createStepHandler("RefusingStepper", "throwsAStatedRefusal", stepper.steps.throwsAStatedRefusal)(featureStepOf("throwsAStatedRefusal"), world);
		expect(stated).toMatchObject({ ok: false, stated: { status: 410, message: "the invite ended" } });
		const thrown = await createStepHandler("RefusingStepper", "throwsAnError", stepper.steps.throwsAnError)(featureStepOf("throwsAnError"), world);
		expect(thrown.ok === false && thrown.stated).toBeUndefined();
	});
});

describe("a read of actuality's declarations states a declared description media", () => {
	it("reads back the media a step and a domain declare, from the declarations a read states", () => {
		const world = {
			domains: { "test-record": { selectors: ["test-record"], schema: RecordSchema, description: "A dated test record.", descriptionMedia: MEDIA_TYPE.markdown } },
			runtime: { steppers: [] },
		} as unknown as TWorld;
		const definitions = new DeclaredSteps(world, new StepRegistry([new MediaSteps()], world)).definitions(RUN_AUTHORITY);
		expect(definitions.steps.find(({ method }) => method.includes("describeRecord"))?.descriptionMedia).toBe(MEDIA_TYPE.markdown);
		expect(definitions.domains["test-record"]?.descriptionMedia).toBe(MEDIA_TYPE.markdown);
	});
});
