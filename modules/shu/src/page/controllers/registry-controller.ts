/**
 * Actuality's steps as the page holds them (`page/machines/registry.ts`), as a view, a call and the page's start read them
 * (`page/derivations/steps.ts`, `page/pipelines/read-steps.ts`). A view that follows the steps holds a
 * `StepsChangedController`, which reads again each time the page reads them again.
 */
import { DomainKeySchema, type TDomainKey } from "@haibun/core/lib/domains/domains.js";
import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { TDomainDiscoveryInfo, TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { SHOW_STEP_DEFINITIONS_METHOD, SHOW_STEPS_ACTION, stepperDescriptionOf } from "@haibun/core/lib/step-discovery.js";
import { ActionSchema, type TRequirements } from "@haibun/core/lib/domains/actions.js";
import { PAGE_CALL_ACTIONS } from "../domains/page-calls.js";
import { DELEGATIONS_READ_ACTION, DELEGATIONS_READ_METHOD } from "@haibun/core/lib/domains/authority-types.js";
import { hostOfMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { ownRootActions } from "@haibun/core/lib/steps/derivations/own-root.js";
import { conversationTarget, pageLoads, pageRegistry, registryScope } from "../root.js";
import { readSteps } from "../pipelines/read-steps.js";
import { heldSteps } from "../pipelines/held-catalog.js";
import { outcomeOf, type TCallOutcome } from "../pipelines/call-step.js";
import { REGISTRY_EVENT, REGISTRY_STATUS, type TRegistryOrigin, type TStepList } from "../machines/registry.js";
import * as Steps from "../derivations/steps.js";
import { recordSteps as deriveRecordSteps, startsAtLevel as deriveStartsAtLevel } from "../derivations/record-steps.js";
import { catalogOf } from "../derivations/catalog.js";
import { conversationsOf, fileStepOf, type TConversation } from "../ask/derivations/ask-steps.js";
import { isOffline } from "./hydration-controller.js";
import type { TCallLink, TRecordStep } from "@haibun/core/lib/domains/hypermedia.js";
import { readShape, type TReadShape } from "../derivations/read-shape.js";
import type { TStage } from "../domains/stage.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";

/** Reads actuality's steps where the page doesn't hold them, and returns them. */
const stepList = (): Promise<TStepList> => readSteps(registryScope());

/** Returns the steps the page holds, or undefined before its first read. */
function heldList(): TStepList | undefined {
	const state = pageRegistry().state.get();
	return state.status === REGISTRY_STATUS.READ ? state.read.list : undefined;
}

/** Returns the steps the page holds. Throws before its first read, and names what reads them. */
const readList = (what: string): TStepList => heldSteps(pageRegistry(), what);

/** Returns the steps this page may call, read where the page doesn't hold them. */
export async function getAvailableSteps(): Promise<TStepDefinition[]> {
	const { steps, mayCall } = await stepList();
	return steps.filter(mayCall);
}

/** Returns every step actuality declares, whether or not this page may call it, read where the page doesn't hold them. */
export const getDeclaredSteps = async (): Promise<TStepDefinition[]> => (await stepList()).steps;

/** Returns actuality's steps, or the refusal of their read. */
export const availableStepsRead = (): Promise<TCallOutcome<TStepDefinition[]>> => outcomeOf(getAvailableSteps);

/** Returns the domains actuality declares, each with its description, or the refusal of their read. */
export const domainsRead = (): Promise<TCallOutcome<Record<string, TDomainDiscoveryInfo>>> => outcomeOf(async () => (await stepList()).domains);

/** Returns every step actuality declares, whether or not the page may call it, none before their first read. */
export const heldDeclaredStepsOf = (): readonly TStepDefinition[] => heldList()?.steps ?? [];

/** Returns the step `name` names, or undefined where the page doesn't hold it, as before its first read. */
export function findStep(name: string): TStepDefinition | undefined {
	const list = heldList();
	return list === undefined ? undefined : Steps.stepNamed(list, name);
}

/** Returns the step of this instance that keeps a file a person adds, or undefined where the page holds none, as before its first read. */
export function fileKeepingStep(): TStepDefinition | undefined {
	const list = heldList();
	return list === undefined ? undefined : fileStepOf(list, (step) => hostOfMethodName(step.method) === undefined);
}

/** States that the read that `signal` stops reads records of the types that `typesOf` returns of those the site declares, where the read's calls don't name them, so the wait for it draws them. */
export function statesReads(signal: AbortSignal, typesOf: (persisted: TStepList["concerns"]["persisted"]) => Iterable<string>): void {
	const list = heldList();
	if (list !== undefined) pageLoads().reads(signal, typesOf(list.concerns.persisted));
}

/** Returns the graph of the data that a read whose calls are `stages` waits for, which states that it reads `stated`, or undefined where the page can't tell it, as before its first read of the steps. */
export function readShapeOf(stages: readonly TStage[], stated: readonly string[]): TReadShape | undefined {
	const list = heldList();
	return list === undefined ? undefined : readShape(list, stages, stated);
}

/** Returns the method of the step `name` names. Throws where the page doesn't hold it. */
export const requireStep = (name: string): string => Steps.methodOf(readList(`the step ${name}`), name);

/** Returns the domain actuality declares under `key`, or undefined where it doesn't declare one or the page hasn't read it. */
export const findDomain = (key: string): TDomainDiscoveryInfo | undefined => heldList()?.domains[key];

/** Returns the domains that persist as `type`, none where the page has read none. */
export const domainsOfType = (type: string): TDomainKey[] =>
	Object.entries(heldList()?.domains ?? {}).flatMap(([key, { persistedAs }]) => (persistedAs === type ? [DomainKeySchema.parse(key)] : []));

/** Returns the type the domain `domain` persists as, or the domain where it persists no type of another name. */
export const persistedTypeOf = (domain: string): string => findDomain(domain)?.persistedAs ?? domain;

/** Returns the steps that take a domain and the steps that return it. */
export const stepsJoining = (name: string): ReturnType<typeof Steps.stepsJoining> => Steps.stepsJoining(readList(`the steps joining ${name}`), name);

/** Returns the steps that open the pane of the concern `domain`, or an empty list before the page's first read of actuality's steps. */
export function stepsOpening(domain: string): TStepDefinition[] {
	const list = heldList();
	return list === undefined ? [] : Steps.stepsOpening(list, domain);
}

/** Returns the type a step's products persist as, or undefined where they aren't a persisted type or the page hasn't read the steps. */
export function typeProducedBy(method: string): string | undefined {
	const list = heldList();
	return list === undefined ? undefined : Steps.typeProducedBy(list, method);
}

/** Returns the conversations the page offers, one for each conversation target type, or an empty list before the page's first read. */
export function conversations(): TConversation[] {
	const list = heldList();
	return list === undefined ? [] : conversationsOf(list, catalogOf(list));
}

/** Whether actuality offers the step that sends a turn, which the Ask mode and each badge's Discuss control are offered on. A page that carries a
 *  record of actuality has no deployment to send a turn to, so it doesn't offer one. */
export const offersAsk = (): boolean => conversations().length > 0 && !isOffline();

/** Chooses the model `target` for the next question, which the conversation of its type carries. */
export function chooseConversation(target: TIndividualAddress): void {
	const chosen = conversationTarget.get();
	if (chosen?.persistedAs !== target.persistedAs || chosen.id !== target.id) conversationTarget.set(target);
}

/** Returns the conversation the reader chose, or the one conversation the page offers, or undefined where the page offers an empty
 *  list or the reader hasn't chosen among several. */
export function chosenConversation(): TConversation | undefined {
	const offered = conversations();
	const [only, ...others] = offered;
	if (only !== undefined && others.length === 0) return only;
	return offered.find(({ targetType }) => targetType === conversationTarget.get()?.persistedAs);
}

/** Returns the steps this page may call whose required action `action` allows. */
export const stepsAllowedBy = (action: string): TStepDefinition[] => declaredStepsAllowedBy(action).filter(readList(`the steps ${action} allows`).mayCall);

/** Returns every step actuality declares whose required action `action` allows, whether or not this page may call it. */
export const declaredStepsAllowedBy = (action: string): TStepDefinition[] => Steps.stepsAllowedBy(readList(`the steps ${action} allows`).steps, action);

/** The refusal of a method actuality doesn't declare, which names it. */
export const undeclaredStepRefusal = (method: string): string => `actuality doesn't declare ${method}; choose a step from the actions bar's step input`;

/** Returns the step `method` names as actuality declares it, whether or not this page may call it. Throws for a method actuality doesn't declare. */
export async function declaredStep(method: string): Promise<TStepDefinition> {
	const step = (await stepList()).steps.find((one) => one.method === method);
	if (step === undefined) throw new Error(undeclaredStepRefusal(method));
	return step;
}

/** Returns what the stepper that declares the step `method` does. */
export const stepperDescribed = async (method: string): Promise<string> => stepperDescriptionOf((await stepList()).steppers, method);

/** Returns the step `method` names as `declaredStep` does, or its refusal. */
export const declaredStepRead = (method: string): Promise<TCallOutcome<TStepDefinition>> => outcomeOf(() => declaredStep(method));

/** Returns the types whose records a call of the step `step` states, or a waypoint, concerns. */
export const concernedTypes = (concerning: Steps.TConcerning): Steps.TConcernedTypes => Steps.concernedTypes(readList("the types a step concerns"), concerning);

/** Returns the links to the steps a record of a type takes, as a viewport shows them. */
export const recordSteps = (label: string, id: string, recordLinks?: Record<string, TCallLink>): TRecordStep[] =>
	deriveRecordSteps(readList(`the steps of ${label}`), label, id, recordLinks);

/** Returns the values that the form of `step` starts with where a record that states `level` as its level offers it. */
export const startsAtLevel = (step: TRecordStep, level: unknown): Record<string, string> => deriveStartsAtLevel(readList(`the form of ${step.method}`), step, level);

/** Returns the domain options a type selector offers. */
export const domainOptions = async (): Promise<Steps.TDomainOption[]> => {
	const list = await stepList();
	return Steps.domainOptions(list.concerns, list.domains);
};

/** Returns where the registry the page runs on came from, or undefined before its first read. */
export function registryOrigin(): TRegistryOrigin | undefined {
	const state = pageRegistry().state.get();
	if (state.status !== REGISTRY_STATUS.READ) return undefined;
	const { read } = state;
	return read.from === "site" ? { from: "site" } : { from: "device", savedAt: read.savedAt };
}

/** The actions of the page's own calls, the read of its delegations and discovery's among them. */
const OWN_CALL_ACTIONS: Readonly<Record<string, string>> = {
	[DELEGATIONS_READ_METHOD]: DELEGATIONS_READ_ACTION,
	[SHOW_STEP_DEFINITIONS_METHOD]: SHOW_STEPS_ACTION,
	...PAGE_CALL_ACTIONS,
};

/** Returns what a call of `method` requires, by which the page signs it: the one action the page states for a call of its own, and otherwise what the step declares, or undefined where the page
 *  doesn't hold the step. */
export const requirementsOfCall = (method: string): TRequirements | undefined =>
	method in OWN_CALL_ACTIONS ? { capability: ActionSchema.parse(OWN_CALL_ACTIONS[method]) } : findStep(method);

/** Returns the action a call of `method` requires: the action the page states for a call of its own (its delegations, discovery,
 *  a diagnostic, its occurrences), which it holds without a read of actuality's steps, and the action the step declares otherwise,
 *  or undefined where the page doesn't hold the step. */
export const requiredActionOf = (method: string): string | undefined => requirementsOfCall(method)?.capability;

/** Returns the actions a key invokes with its own root, among the steps the page holds: before the page's first read of them, the read of
 *  its delegations alone. */
export const heldOwnRootActions = (): string[] => ownRootActions(heldList()?.steps ?? []);

/** Calls `listener` each time the page reads actuality's steps again. Returns the call that stops it. */
export const onStepsChanged = (listener: () => Promise<void> | void): (() => void) =>
	pageRegistry().follow((move) => {
		if (move.event.type === REGISTRY_EVENT.READ_AGAIN) void listener();
	});

/** Calls `listener` each time the page holds actuality's steps anew: its first read of them, each read again, and each change of what the page holds, which states which it may call. Returns the call that stops it. */
export const onStepsHeld = (listener: () => Promise<void> | void): (() => void) =>
	pageRegistry().follow(() => {
		void listener();
	});

/** A view's handle on actuality's steps: the view reads them again each time the page reads them again, or, where it names `follow` as
 *  {@link onStepsHeld}, each time the page holds them anew, as a view that draws from them before the page's first read does. */
export class StepsChangedController implements ReactiveController {
	private stop: (() => void) | undefined;

	constructor(
		host: ReactiveControllerHost,
		private readonly readAgain: () => Promise<void> | void,
		private readonly follow: typeof onStepsChanged = onStepsChanged,
	) {
		host.addController(this);
	}

	hostConnected(): void {
		this.stop = this.follow(this.readAgain);
	}

	hostDisconnected(): void {
		this.stop?.();
		this.stop = undefined;
	}
}
