/**
 * Calls a registered step by name, with its arguments as data instead of a written line.
 *
 * A caller that runs a step without a feature file needs four things: the tool from the registry, a synthetic seqPath,
 * a feature step built for transport, and dispatch. External protocols, chains, goals and agents that act on a delegated
 * proposal are such callers. This module performs all four, so one module defines the shape of a call by name. The
 * step's gate, cycles and record treat such a call the same as a written line.
 *
 * `StepRegistry.named` throws for a name that isn't registered, before dispatch. A caller that handles a missing step
 * calls `named` itself and catches the error. `StepCalls` returns the seqPath because a caller that records the call
 * needs its identity.
 */
import type { TWorld } from "../../actuality/domains/world.js";
import type { StepTool } from "./step-registry.js";
import { hostOfMethodName, stepMethodName } from "../domains/step-method.js";
import type { AStepper, TStepperStep, TFeatureStep } from "../domains/stepper.js";
import { lineOfCall, mapInputToStepValues } from "../derivations/named-vars.js";
import { validateToolInput } from "../derivations/tool-validation.js";
import { actionNotOK, errorDetail } from "../../domains/util.js";
import { DOMAIN_STATEMENT, registeredDomain, takesOneStatement } from "../../domains/domains.js";
import { lineOfStatementValue, StatementValueSchema } from "../domains/statement-value.js";
import { proveClaimed, stepperContext, type DispatchContext } from "../../actuality/pipelines/step-dispatch.js";
import { returnedResult, type TReturnedResult } from "../../actuality/derivations/step-records.js";
import { refuseMisread, Resolver } from "../../actuality/pipelines/resolver.js";
import { refuseUnqualified } from "../derivations/qualifier-refusal.js";
import { allocateSyntheticSeqPath } from "../../domains/host-id.js";
import type { TSeqPath, TStepResult } from "../../domains/protocol.js";
import { moreRestricted } from "../../domains/resources.js";
import { runInvoked } from "../../domains/capability-context.js";
import { actionsRequired } from "../../domains/actions.js";

/**
 * Returns the feature step that a call from a transport (RPC, MCP) runs as, with input that holds each value as the step
 * takes it. A feature line holds its feature step; a call from outside actuality builds one from the tool and its input. It
 * reads the registered step definition, so dispatch (augment, autoAssert, preconditions) receives the same shape from both
 * paths. It doesn't parse a statement: a caller that states one calls `validatedFeatureStep`, and a statement parameter of a step
 * built here is refused where its arguments are read.
 */
export const buildFeatureStepForTransport = (tool: StepTool, input: Readonly<Record<string, unknown>>, seqPath: TSeqPath): TFeatureStep =>
	featureStepOfCall(tool, input, input, seqPath);

/**
 * Returns the feature step that a call from a transport runs as, with its input validated and coerced by each parameter's
 * domain, and each statement it states parsed to its steps as the call arrives. The step's line and terms state the input as the
 * call gave it, so the line states a statement as its text rather than as its resolved steps. Throws where the input doesn't
 * validate, a statement it states doesn't resolve to one step, a read statement it states isn't a read, or the call's line reads as another statement.
 */
export function validatedFeatureStep(tool: StepTool, input: Record<string, unknown>, seqPath: TSeqPath, world: TWorld, steppers: AStepper[]): TFeatureStep {
	if (tool.calls !== undefined) {
		const stated = tool.calls(input);
		return validatedFeatureStep(stated.tool, stated.input, seqPath, world, steppers);
	}
	const values = validateToolInput(seqPath, tool, input, world.domains);
	const step = featureStepOfCall(tool, statedLines(tool, input, world.domains), values, seqPath);
	// The host that runs a remote step parses the statements its call states.
	if (tool.stepDef === undefined) return step;
	const called = Resolver.within(steppers, world).withStatements(step);
	refuseMisread(step, steppers, world);
	// Dispatch reads whether the call holds the value of each qualifier its step requires, since the envelope that states a level is in force there. The
	// statements the call holds are enclosed by the same.
	return refuseUnqualified(called, new Set(tool.stepDef.requiresQualifiers));
}

/** A call's input with each statement it states as a call stated as that call's line, so the line of the call states it. */
export const statedLines = (tool: StepTool, input: Record<string, unknown>, domains: TWorld["domains"]): Record<string, unknown> =>
	Object.fromEntries(
		Object.entries(input).map(([key, value]) =>
			takesOneStatement(tool.paramDomainKeys.get(key)) && typeof value !== "string"
				? [key, lineOfStatementValue(StatementValueSchema.parse(registeredDomain(domains, DOMAIN_STATEMENT, key).schema.parse(value)))]
				: [key, value],
		),
	);

/** The feature step of a call whose line states `stated` and whose values are `values`, without its statements' steps. */
export function featureStepOfCall(tool: StepTool, stated: Readonly<Record<string, unknown>>, values: Readonly<Record<string, unknown>>, seqPath: TSeqPath): TFeatureStep {
	// A proxy tool (RemoteStepperProxy) dispatches out of process and doesn't hold a step definition in this process. The
	// carrier holds the step's pattern and an action that refuses, so the handler runs.
	const { descriptor } = tool;
	if (tool.calls !== undefined) throw new Error(`${descriptor.method} is called as another step's call, which validatedFeatureStep states`);
	const step: TStepperStep =
		tool.stepDef === undefined
			? {
					gwta: descriptor.pattern,
					description: "A carrier for a step that runs at another host: it holds the step's pattern and an action that refuses, since this process doesn't run the step's action.",
					action: () => actionNotOK(`${descriptor.method} runs at another host, so this process doesn't run its action`),
				}
			: tool.stepDef;
	// A tool of another host is registered under a host-scoped method. Its stepper and step names are the names that host
	// registers, and dispatch resolves a step by those names. A call to a remote tool without targetHostId resolves the
	// local step of the same name and runs it in this process.
	const targetHostId = hostOfMethodName(descriptor.method);
	return {
		...(targetHostId === undefined ? {} : { targetHostId }),
		// `in` holds the feature line that states this call, so the record of a call from outside actuality is a line a feature can run.
		in: lineOfCall(descriptor.pattern, stated),
		action: { stepperName: descriptor.stepperName, actionName: descriptor.stepName, step, stepValuesMap: mapInputToStepValues(stated, values, descriptor.pattern) },
		statements: new Map(),
		seqPath,
		programmatic: true,
	};
}

/** The result of a call by name: the call's synthetic seqPath and the step's result. */
export type TStepCall = { seqPath: TSeqPath; result: TStepResult };

/** The input of a step that doesn't take an argument. */
export const NO_INPUT: Readonly<Record<string, unknown>> = {};

/** What the log states of a call of `method` that took effect where the read `answering` threw `detail`. */
export const unansweredSaid = (method: string, answering: string, detail: string): string => `${method} ran, and ${answering} didn't return what it changed: ${detail}`;

/** Calls steps by name, with their arguments as data, within a dispatch context: the registry that holds each step, the world, and the steppers that run its statements. */
export class StepCalls {
	constructor(private readonly ctx: DispatchContext) {}

	/** The calls of `world`'s registry for a caller that holds a world and its steppers, as a stepper does. A new registry lacks the tools a transport added to
	 *  actuality's registry. */
	static of(world: TWorld, steppers: AStepper[]): StepCalls {
		return new StepCalls(stepperContext(world, steppers));
	}

	/** Calls the step `method` with input that holds each value as the step takes it. */
	typed(method: string, input: Readonly<Record<string, unknown>>): Promise<TStepCall> {
		return this.proved(method, (tool, seqPath) => buildFeatureStepForTransport(tool, input, seqPath));
	}

	/** Calls the step `method` with input as a caller states it. Each value is validated and coerced by its parameter's domain, as a call over RPC is, so a
	 *  statement given as text resolves to its steps. Throws where the input doesn't validate. */
	stated(method: string, input: Record<string, unknown>): Promise<TStepCall> {
		return this.proved(method, (tool, seqPath) => validatedFeatureStep(tool, input, seqPath, this.ctx.world, this.ctx.steppers));
	}

	/** Calls the step `method` with input as a caller states it, as the invocation of the change request the Note `grant` grants (`runInvoked`), for each action
	 *  the step requires, which the registry states: the call runs those of them the quorum lists, and no other action it lists. The pipeline that read the
	 *  grant, its quorum and its reading calls it, and states in `confirmed` whether a person attests the change request. */
	async invoked({ grant, confirmed }: { grant: string; confirmed: boolean }, method: string, input: Record<string, unknown>): Promise<TStepCall> {
		const { descriptor } = this.ctx.registry.named(method);
		return await runInvoked({ grant, confirmed, actions: actionsRequired(descriptor) }, () => this.stated(method, input));
	}

	/** Returns the result of `tool` for a caller that reads what the step changed. It calls the read step that the
	 *  descriptor's `answeredBy` names, whether the step passed or failed. A failed step may still have changed its target: a
	 *  navigation can reach its page and fail while it waits for that page. It returns the read's result for a passed step.
	 *  It returns a failed step's failure with the read's products. It returns the step's own result where the descriptor doesn't
	 *  name a read step, and where the read fails or its caller may not make it, since the step has taken effect whatever the read does. */
	async answered(tool: StepTool, result: TStepResult): Promise<TStepResult> {
		const { answeredBy, stepperName, method } = tool.descriptor;
		if (!answeredBy) return result;
		const answering = stepMethodName(stepperName, answeredBy);
		let read: TStepResult;
		try {
			({ result: read } = await this.typed(answering, NO_INPUT));
		} catch (err) {
			this.ctx.world.eventLogger.warn(unansweredSaid(method, answering, errorDetail(err)));
			return result;
		}
		if (!read.ok) return result;
		if (result.ok) return read;
		// The failure with the read's products quotes what either does.
		const unread = [result.unread, read.unread].flatMap((level) => (level === undefined ? [] : [level]));
		return { ...result, products: read.products, ...(unread.length === 0 ? {} : { unread: unread.reduce(moreRestricted) }) };
	}

	/** Returns what a caller outside the proof is returned of the call that `prove` makes: its result without the values that the call doesn't read (`returnedResult`). A model, a caller over RPC or
	 *  MCP and the reader of an address are such callers, and each is returned its call here, so one decision bounds what leaves dispatch. Where `answeredAs` names the call's tool, the result is the
	 *  one `answered` reads for it. */
	async returned(prove: () => Promise<TStepResult>, answeredAs?: StepTool): Promise<TReturnedResult> {
		const result = await prove();
		return returnedResult(answeredAs === undefined ? result : await this.answered(answeredAs, result));
	}

	/** Proves the feature step `stepOf` builds for the tool of `method`, at a seqPath this host allocates. */
	private async proved(method: string, stepOf: (tool: StepTool, seqPath: TSeqPath) => TFeatureStep): Promise<TStepCall> {
		const tool = this.ctx.registry.named(method);
		const seqPath = allocateSyntheticSeqPath(this.ctx.world);
		return { seqPath, result: await proveClaimed(this.ctx, stepOf(tool, seqPath)) };
	}
}
