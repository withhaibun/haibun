/**
 * Actuality's step registry: one tool per step. Every transport (RPC, MCP, a model's turn) dispatches and discovers steps
 * through it. refresh() rebuilds it in place when the steppers change, and each change to its steps calls its change
 * listeners.
 */
import { READING, type AStepper, type TStepperStep, type TFeatureStep } from "../domains/stepper.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { ControlEvent, STEPS_CHANGED, type TActionResult, type TStepArgs } from "../../domains/protocol.js";
import { actionNotOK, errorDetail, StatedRefusalError } from "../../domains/util.js";
import { listQueries, listedProducts, type TListDeclaration, type TListStage } from "../../domains/lists.js";
import { stepList } from "../derivations/step-hypermedia.js";
import { withoutListLimit } from "../domains/query-bound.js";
import { mayCall } from "../../domains/actions.js";
import { constructorName } from "../../domains/constructor-name.js";
import { carriedRefusal, actionRefused } from "../../transport/domains/rpc-wire.js";
import type { TStepDescriptor } from "../domains/step-discovery.js";
import { stepDeclaration } from "../derivations/step-tools.js";
import { stepForms } from "../domains/step-cases.js";
import { ownRootActions } from "../derivations/own-root.js";
import { validateProducts } from "../derivations/tool-validation.js";
import { argumentsOf, parsedStatement } from "./populate-action-args.js";
import { CONTRACT_CHECK, contractProducts, namedWrites } from "../domains/contract.js";
import { assumedChecked, callPrincipal, contractChecked, contractRefusal } from "./contract-check.js";
import { runWritingIn, writesInFlight } from "../../domains/capability-context.js";
import { writeProducts } from "./product-writes.js";

/** A registered step tool. Every transport (RPC, MCP, a model's turn) dispatches a step through one. */
export type StepTool = {
	/** The step as every caller discovers it. */
	descriptor: TStepDescriptor;
	/** The domain key of each parameter, keyed by parameter name. Validation reads each domain when a call arrives, so it
	 *  reads a domain that a feature declared after the registry was built. */
	paramDomainKeys: Map<string, string>;
	/** The registered stepper-step definition. A proxy tool (RemoteStepperProxy) doesn't have one, since it dispatches out of process. */
	stepDef?: TStepperStep;
	/** Where the step runs: in this process or at a remote host. */
	transport: "local" | "remote";
	/** True if the step action is an async function. The step start event carries it, since an async action's running time is observable. */
	isAsync: boolean;
	handler: (featureStep: TFeatureStep, world: TWorld) => Promise<TActionResult>;
	/** The tool of each case of a step with cases, by the case's name. A call of the step runs the tool of the case it states. */
	cases?: ReadonlyMap<string, StepTool>;
};

/** Returns the tool a call of `tool` runs: the tool itself, or the tool of the case the call states where the step declares cases.
 *  Undefined where the step declares cases and the call doesn't state one of them, so no call runs a step with cases as the step itself. */
export const calledTool = (tool: StepTool | undefined, stated: string | undefined): StepTool | undefined =>
	tool === undefined || tool.descriptor.cases === undefined ? tool : stated === undefined ? undefined : tool.cases?.get(stated);

/** Returns a descriptor as a caller holding `held` reads it: the step where the caller may call it, with the cases the caller holds
 *  where it declares cases. Undefined where the caller may not call it, or holds none of its cases. */
function heldForm(held: string | string[] | undefined, step: TStepDescriptor): TStepDescriptor | undefined {
	if (step.cases === undefined) return mayCall(held, step) ? step : undefined;
	const cases = step.cases.filter((stated) => mayCall(held, stated));
	return cases.length === 0 ? undefined : { ...step, cases };
}

/** The refusal of a step name that actuality doesn't register, which names where the registered steps are listed. */
export const notRegisteredStepRefusal = (name: string): string => `"${name}" isn't a step actuality registers; show steps lists the method names actuality registers`;

/** A step registry that refresh() rebuilds in place. Every transport (SSE, MCP) reads its steps from it. Call refresh()
 *  when the steppers change, without a restart. */
export class StepRegistry {
	private tools = new Map<string, StepTool>();
	/** The names of the tools inject() added. refresh() keeps these tools, so a transport (RemoteStepperProxy) registers them
	 *  once and they stay registered across per-feature rebuilds. */
	private injectedNames = new Set<string>();
	/** Every step's descriptor as one JSON text. replace() compares the next registry's text with it to detect a change. */
	private described = "";
	/** The actions a key's own root admits among the registry's steps, which replace() derives as the steps change. */
	private ownRoot: string[] = [];
	/** The listeners that replace() calls when the registry's steps change. */
	private changeListeners = new Set<() => void>();
	/** How many times the registry's steps changed. A derivation of the steps is held for one version. */
	private changes = 0;

	constructor(steppers: AStepper[], world: TWorld) {
		this.refresh(steppers, world);
	}

	/** Rebuilds the entries of the given steppers in place. refresh() keeps the injected tools. */
	refresh(steppers: AStepper[], world: TWorld): void {
		const next = buildStepRegistry(steppers, world);
		for (const name of this.injectedNames) {
			const existing = this.tools.get(name);
			if (existing) next.set(name, existing);
		}
		this.replace(next);
	}

	/** Adds or replaces the steps that a transport dispatches to another process. refresh() keeps these steps. */
	inject(tools: StepTool[]): void {
		const next = new Map(this.tools);
		for (const tool of tools) {
			next.set(tool.descriptor.method, tool);
			this.injectedNames.add(tool.descriptor.method);
		}
		this.replace(next);
	}

	/** Holds the given tools. Calls each change listener when their descriptors differ from the previous descriptors. A
	 *  replacement with the same descriptors doesn't call the listeners. */
	private replace(next: Map<string, StepTool>): void {
		this.tools = next;
		this.ownRoot = ownRootActions([...next.values()].map(({ descriptor }) => descriptor));
		const described = JSON.stringify(this.descriptors());
		if (described === this.described) return;
		this.described = described;
		this.changes += 1;
		for (const listener of this.changeListeners) listener();
	}

	/** Calls `listener` each time the registry's steps change, until the returned function is called. A caller that lists
	 *  the steps to its own clients lists them again, as an MCP server sends its clients a tool list change notification. */
	onChange(listener: () => void): () => void {
		this.changeListeners.add(listener);
		return () => this.changeListeners.delete(listener);
	}

	/** The version of the registry's steps, which changes each time the change listeners are called. */
	get version(): number {
		return this.changes;
	}

	get(name: string): StepTool | undefined {
		return this.tools.get(name);
	}

	/** The step `name` names. Throws for a step that actuality doesn't register. */
	named(name: string): StepTool {
		const tool = this.tools.get(name);
		if (!tool) throw new Error(notRegisteredStepRefusal(name));
		return tool;
	}

	/** Returns the case a call of `name` with `input` states, or undefined where the step doesn't declare cases. Throws where the step
	 *  declares cases and the call doesn't state one of them, so a caller reads what the call requires from the case alone. */
	caseStatedBy(name: string, input: Record<string, unknown>): string | undefined {
		const tool = this.named(name);
		const by = tool.stepDef?.cases?.by;
		if (by === undefined) return undefined;
		const stated = input[by];
		if (typeof stated === "string" && tool.cases?.has(stated) === true) return stated;
		throw new Error(`"${name}" runs as the case its {${by}} states, and the call doesn't state one of ${[...(tool.cases?.keys() ?? [])].join(", ")}`);
	}

	/** Returns the tool a call of `name` with `input` runs: the step's tool, or the tool of the case `input` states. */
	calledWith(name: string, input: Record<string, unknown>): StepTool {
		const tool = this.named(name);
		const stated = this.caseStatedBy(name, input);
		return stated === undefined ? tool : (tool.cases?.get(stated) ?? tool);
	}

	list(): StepTool[] {
		return Array.from(this.tools.values());
	}

	descriptors(): TStepDescriptor[] {
		return this.list().map((tool) => tool.descriptor);
	}

	/** The actions a key invokes with its own root, before the instance delegates it an action (`ownRootActions`). */
	ownRootActions(): readonly string[] {
		return this.ownRoot;
	}

	/** The steps whose required action `held` holds. Every listing of actuality's steps to a caller reads this, so a listing
	 *  shows a caller only the steps it may call. */
	heldBy(held: string | string[] | undefined): TStepDescriptor[] {
		return this.descriptors().flatMap((step) => heldForm(held, step) ?? []);
	}

	get size(): number {
		return this.tools.size;
	}

	has(name: string): boolean {
		return this.tools.has(name);
	}
}

/** Opens actuality's step registry over actuality's steppers. The registry's change listener emits a STEPS_CHANGED control
 *  event on actuality's stream for each change to its steps. A page that read the steps reads them again on that event. */
export function openRunRegistry(world: TWorld, steppers: AStepper[]): StepRegistry {
	const registry = new StepRegistry(steppers, world);
	world.runtime.stepRegistry = registry;
	let changes = 0;
	registry.onChange(() =>
		world.eventLogger.emit(ControlEvent.parse({ id: `${STEPS_CHANGED}-${++changes}`, timestamp: Date.now(), kind: "control", level: "debug", signal: STEPS_CHANGED })),
	);
	return registry;
}

/** Actuality's step registry. It holds every step actuality declares and every step its transports injected. Every caller
 *  of actuality dispatches and discovers steps against it. */
export function runRegistry(world: TWorld): StepRegistry {
	if (!world.runtime.stepRegistry) throw new Error("actuality doesn't hold a step registry; the Executor opens it as actuality starts, before a step runs");
	return world.runtime.stepRegistry;
}

/** Builds a registry of step tools from the given steppers. Each key is `${stepperName}-${stepName}` (e.g.
 *  `ExampleStepper-getTypes`). */
export function buildStepRegistry(steppers: AStepper[], world: TWorld): Map<string, StepTool> {
	const registry = new Map<string, StepTool>();
	for (const stepper of steppers) {
		for (const [stepName, stepDef] of Object.entries(stepper.steps)) {
			const tool = createStepTool(stepper, stepName, stepDef, world);
			registry.set(tool.descriptor.method, tool);
		}
	}
	return registry;
}

export function createStepTool(stepper: AStepper, stepName: string, stepDef: TStepperStep, world: TWorld): StepTool {
	const { descriptor, paramDomainKeys } = stepDeclaration(stepper, stepName, stepDef, world);
	return {
		descriptor,
		paramDomainKeys,
		stepDef,
		transport: "local",
		// A step the engine proves by its reading runs apart from its caller, as its proof awaits each of its calls.
		isAsync: stepDef.action === undefined || stepDef.action.constructor.name === "AsyncFunction",
		handler: createStepHandler(descriptor.stepperName, stepName, stepDef),
		...(stepDef.cases === undefined ? {} : { cases: caseTools(stepper, stepName, stepDef, world) }),
	};
}

/** Returns the tool of each case of a step: the step's own tool, with the case's step, its descriptor and its handler. */
const caseTools = (stepper: AStepper, stepName: string, stepDef: TStepperStep, world: TWorld): Map<string, StepTool> =>
	new Map(stepForms(constructorName(stepper), stepName, stepDef).map((form) => [form.case as string, createStepTool(stepper, stepName, form.step, world)]));

/** A call with the stages of a statement's list: a list combinator's call passes them on to the last step of its statement,
 *  and the step whose products domain declares the list takes the query of their first stages where it takes one, and
 *  returns its list as the rest make it. */
/** The call of a step under its list's stages: its arguments, the stages its read didn't take, and whether the query it took states a limit. */
type TListedCall = { args: TStepArgs; declared?: TListDeclaration; stages: readonly TListStage[]; limited?: boolean };

/** The refusal of a statement whose last step doesn't return a list. */
const NOT_A_LIST = "the statement's products don't hold a list, since its step's products domain doesn't declare one; state a step that returns a list, such as show steps";

/**
 * Returns the steps of a statement with the stages of its list passed on to its last step, or why they can't apply to it: the
 * statement doesn't end with a quantifier, a step whose products domain declares a list or a step that passes on its own
 * statement's products by its action. A quantifier ranges over its domain's members as the stages make them. A step that the
 * logic engine proves by its reading, such as `holding only`, passes on its statement's products without its action, so a
 * combinator is stated inside its statement.
 */
/** The refusal of a combinator stated over a step that passes on its statement's products by its reading, which a combinator can't reach. */
export const productsByReadingRefusal = (stepIn: string): string =>
	`${stepIn} passes on its statement's products by its reading, so a list combinator can't reach the list; state the combinator inside its statement`;

export function listedStatement(world: TWorld, statement: readonly TFeatureStep[], stages: readonly TListStage[]): TFeatureStep[] | { refused: string } {
	const last = statement.at(-1);
	if (last === undefined) return { refused: NOT_A_LIST };
	const { step } = last.action;
	if (step.reading === READING.every || step.reading === READING.some) return [...statement.slice(0, -1), { ...last, listings: stages }];
	const { of } = contractProducts(step);
	if (of !== undefined && step.action === undefined) return { refused: productsByReadingRefusal(last.in) };
	if (of === undefined && stepList(world, step) === undefined) return { refused: NOT_A_LIST };
	return [...statement.slice(0, -1), { ...last, listings: stages }];
}

/** Returns the call of a step under the stages of its statement's list, or why the stages can't apply to it. A step that returns its
 *  statement's products passes the stages to the steps its statement `featureStep` holds parsed to. */
function listedCall(world: TWorld, stepDef: TStepperStep, featureStep: TFeatureStep, args: TStepArgs, stages: readonly TListStage[]): TListedCall | { refused: string } {
	const { of } = contractProducts(stepDef);
	if (of !== undefined) {
		const statement = listedStatement(world, parsedStatement(featureStep, of), stages);
		return "refused" in statement ? statement : { args: { ...args, [of]: statement }, stages: [] };
	}
	const declared = stepList(world, stepDef);
	if (declared === undefined) return { refused: NOT_A_LIST };
	for (const { query, stated } of listQueries(stages, declared.fields === undefined)) {
		// A step that lists under a limit takes only a query that states one, so its read is never the list's whole source.
		const queried = stepDef.requiresListLimit === true && query.limit === undefined ? undefined : stepDef.takesListQuery?.(args, query);
		if (queried !== undefined) return { args: queried, declared, stages: stages.slice(stated), limited: query.limit !== undefined };
	}
	return { args, declared, stages, limited: false };
}

/** A result whose products hold the list the stages made of the list the step returned, or the refusal of a stage, which names why. */
function listedResult(result: TActionResult & { ok: true }, declared: TListDeclaration, stages: readonly TListStage[]): TActionResult {
	if (result.products === undefined) return actionNotOK(NOT_A_LIST);
	const listed = listedProducts(result.products, declared, stages);
	return "refused" in listed ? actionNotOK(listed.refused) : { ...result, products: listed.products };
}

/** The statement of a step that threw an error other than a refusal, which carries the error's message. */
export const stepThrewSaid = (detail: string): string => `the step threw: ${detail}`;

/**
 * Returns a handler that populates a step's arguments from featureStep.action.stepValuesMap, checks them against the step's
 * contract's `requires`, calls stepDef.action, checks its products against the contract's `states`, checks the records an assumed step wrote against the fields their types
 * state every member has, writes them where the contract declares `written`, and returns its TActionResult. The logic engine's prover calls each built-in through this handler. A step that declares a
 * reading doesn't have an action, and its handler refuses, since the prover performs its proof.
 */
export function createStepHandler(stepperName: string, stepName: string, stepDef: TStepperStep): (featureStep: TFeatureStep, world: TWorld) => Promise<TActionResult> {
	return async (featureStep: TFeatureStep, world: TWorld): Promise<TActionResult> => {
		if (stepDef.cases !== undefined) return actionNotOK(`${stepperName}.${stepName} runs as the case its {${stepDef.cases.by}} states; dispatch it through proveStep`);
		if (stepDef.action === undefined)
			return actionNotOK(`${stepperName}.${stepName} is proved by the logic engine from its reading ${stepDef.reading}; prove it through proveStep`);
		try {
			const read = await argumentsOf(featureStep, world);
			// A parameter that doesn't read is refused with the step, the parameter and the cause, which its refusal states.
			if ("refused" in read) return read.invalid === undefined ? actionNotOK(read.refused) : actionRefused(read.invalid.cause, read.invalid.remedy);
			const values = stepDef.resolvesValues === undefined ? read.args : await stepDef.resolvesValues(read.args);
			const own = stepDef.transformsList === undefined ? [] : [{ listing: stepDef.transformsList(values), query: stepDef.listQuery?.(values) }];
			const stages = featureStep.listings === undefined ? own : [...own, ...featureStep.listings];
			const call: TListedCall | { refused: string } = stages.length === 0 ? { args: read.args, stages } : listedCall(world, stepDef, featureStep, read.args, stages);
			if ("refused" in call) return actionNotOK(call.refused);
			if (stepDef.requiresListLimit === true && call.limited !== true) throw withoutListLimit(`${stepperName}.${stepName}`);
			const principal = callPrincipal();
			const checked = { parameters: read.args, ...(principal === undefined ? {} : { principal }) };
			const required = await contractChecked(world, stepDef, CONTRACT_CHECK.requires, checked);
			if (required?.refused !== undefined) return contractRefusal(required.refused, [required.checked]);
			// A step that writes the type a parameter names writes it within the writes its contract allows, once the argument is read.
			const writes = writesInFlight();
			const act = () => stepDef.action(call.args, featureStep);
			const acted = await (writes === undefined || writes.typeOf.length === 0 ? act() : runWritingIn(namedWrites(writes, read.args), act));
			const result = acted.ok && call.declared !== undefined ? listedResult(acted, call.declared, call.stages) : acted;
			// A failed result states its reason in errorMessage. Code that the types don't check can omit it, and that failure
			// is replaced by one that names the step.
			if (!result.ok && typeof result.errorMessage !== "string") throw new Error(`${stepperName}.${stepName} failed without stating why; return actionNotOK with the cause`);
			// Products are validated here, where the arguments are resolved, since a statement the step ran names the domain
			// of the products the step returns as its own.
			const productsError = result.ok ? validateProducts(stepperName, stepName, stepDef, world, result.products, featureStep) : undefined;
			if (productsError) return actionNotOK(productsError);
			if (!result.ok) return result;
			const stated = result.products === undefined ? undefined : await contractChecked(world, stepDef, CONTRACT_CHECK.states, { ...checked, products: result.products });
			const assumed = stepDef.contract?.assumed === true ? await assumedChecked(world) : undefined;
			const checks = [...[required, stated].flatMap((outcome) => (outcome === undefined ? [] : [outcome.checked])), ...(assumed?.checks === undefined ? [] : [assumed.checks])];
			if (stated?.refused !== undefined) return contractRefusal(stated.refused, checks);
			if (result.products !== undefined) {
				await writeProducts(world, stepDef, `${stepperName}.${stepName}`, result.products);
				stepDef.onWritten?.(result.products);
			}
			const claims = assumed === undefined || assumed.claims.length === 0 ? undefined : assumed.claims;
			if (checks.length === 0 && claims === undefined) return result;
			return { ...result, contract: { checks: checks.join("\n"), ...(claims === undefined ? {} : { assumed: claims }) } };
		} catch (caught) {
			// A refused call the step made becomes the step's refusal, with the call's cause and remedy. Another thrown error becomes a
			// failed result that states the step threw and carries the error's message, and the remedy where a failed call carries one.
			// The code that presents the failure names the step, as an RPC response names its method.
			const { refused, remedy } = carriedRefusal(caught);
			const stated = caught instanceof StatedRefusalError ? { status: caught.status, message: caught.message } : undefined;
			if (refused !== undefined && remedy !== undefined) return actionRefused(refused, remedy, stated === undefined ? undefined : { stated });
			return actionNotOK(stepThrewSaid(errorDetail(caught)), { ...(remedy === undefined ? {} : { remedy }), ...(stated === undefined ? {} : { stated }) });
		}
	};
}
