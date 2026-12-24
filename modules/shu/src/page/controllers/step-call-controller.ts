/**
 * A call of a step from its form, held in the step call machine (`page/machines/step-call.ts`): the step the form calls,
 * the values the form refused, and what the call returned or its refusal. The view draws again at each move.
 */
import * as z from "zod";
import type { ReactiveControllerHost } from "lit";
import { machine, type Machine } from "@haibun/core/lib/machines/machine.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { INITIAL_STEP_CALL, STEP_CALL_EVENT, STEP_CALL_STATUS, stepCallTransition, type TStepCallEvent, type TStepCallState } from "../machines/step-call.js";
import { noteReadAgain, READ_AGAIN_DO, type TPageRefusal } from "../domains/refusal.js";
import { issuingCall, outcomeOf, recordingCall, type TCallOutcome } from "../pipelines/call-step.js";
import { findStep, getAvailableSteps } from "./registry-controller.js";
import { lacksActionCallRefused, RefusedCall, REMEDY } from "@haibun/core/lib/rpc-wire.js";
import { pageLacksFor } from "./authority-controller.js";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import { followCall, heldForApproval } from "./read-controller.js";
import { signCredentialRemedy, signDelegationRemedy } from "../authority/delegation/controllers/delegation-controller.js";
import { reportToRun } from "./client-log-controller.js";
import type { TPageConcern } from "../../domains/concern-targets.js";

/** The source a step call's refusal reports under, as the page's channel to actuality names it. */
const STEP_CALL_SOURCE = "step-call";

/** A page concern as a report names it: its key after its concern where it states one, as a page target does. */
const concernSaid = ({ concern, key }: TPageConcern): string => (key === undefined ? concern : `${concern} "${key}"`);

/** How the report of a step call that actuality refused says the call ended. */
export const REFUSED_SAID = "was refused";
/** How the report of a step call that never reached actuality says the call ended. */
export const UNREACHED_SAID = "never reached actuality";

/** The report of a step call's end, which names the call's concern and method, says how it ended, and states its cause. */
export const stepCallReport = (concern: TPageConcern, method: string, said: string, cause: string): string =>
	`the step call ${concernSaid(concern)} of ${method} ${said}: ${cause}`;

/** The refusal of a method that no list of steps holds, which names the method. */
export const undeclaredMethodRefusal = (method: string): string => `<shu-step-caller> calls ${method}, which actuality doesn't declare`;

/** States a step call that ended refused: the concern that shows the call, the step it called, and the refusal's cause, so actuality's log
 *  holds the cause the person reads beside the form. A call the page never reached actuality with states that instead of a refusal, since
 *  `read-again` is the remedy only the page gives, for a call that outwaits the response or finds the server unreachable. */
function reportRefusedCall(concern: TPageConcern, method: string, refusal: TPageRefusal): void {
	const said = refusal.remedy?.do === READ_AGAIN_DO ? UNREACHED_SAID : REFUSED_SAID;
	reportToRun("warn", STEP_CALL_SOURCE, stepCallReport(concern, method, said, refusal.error));
}

export class StepCallController {
	/** The address of the approval page on the refused call, where its refusal's remedy is the person's approval of that very request. */
	approval: string | undefined;
	readonly #machine: Machine<TStepCallState, TStepCallEvent> = machine<TStepCallState, TStepCallEvent>(INITIAL_STEP_CALL, stepCallTransition);
	/** What the view does with each call that ends, where it acts on a call's outcome beyond rendering it. */
	readonly #ended: ((outcome: TCallOutcome<unknown>) => void) | undefined;

	/** `ended`, where the view states it, receives the outcome of each call that ends: a press's, and the call a refusal's remedy makes again,
	 *  so a view acts on what a call returned in one place whichever started it. */
	constructor(host: ReactiveControllerHost, ended?: (outcome: TCallOutcome<unknown>) => void) {
		this.#ended = ended;
		this.#machine.follow(() => host.requestUpdate());
	}

	get #state(): TStepCallState {
		return this.#machine.state.get();
	}

	/** Returns the definition of the step `method` names, once the page has read actuality's steps. Throws for a step that
	 *  actuality doesn't declare, and refuses a declared step the page may not call for the action it lacks, as a call of it is refused. */
	async definitionOf(method: string): Promise<TStepDefinition> {
		await getAvailableSteps();
		const definition = findStep(method);
		if (definition === undefined) throw new Error(undeclaredMethodRefusal(method));
		if (!definition.callable) throw new RefusedCall(lacksActionCallRefused(method, pageLacksFor(definition)));
		return definition;
	}

	/** Whether a call is under way. */
	get calling(): boolean {
		return this.#state.status === STEP_CALL_STATUS.CALLING;
	}

	/** Whether the form has called the step, or refused its values. */
	get executed(): boolean {
		const { status } = this.#state;
		return status !== STEP_CALL_STATUS.READY && status !== STEP_CALL_STATUS.CALLING;
	}

	/** The refusal of the form's values or of the call, where one holds. */
	get refusal(): TPageRefusal | undefined {
		const state = this.#state;
		return state.status === STEP_CALL_STATUS.INVALID || state.status === STEP_CALL_STATUS.FAILED ? state.refusal : undefined;
	}

	/** Each refused field's cause, by its name. */
	get fieldErrors(): Record<string, string> {
		const state = this.#state;
		return state.status === STEP_CALL_STATUS.INVALID ? state.fieldErrors : {};
	}

	/** Whether the call returned, and what it returned. */
	get returned(): { result: unknown } | undefined {
		const state = this.#state;
		return state.status === STEP_CALL_STATUS.RETURNED ? { result: state.result } : undefined;
	}

	/** Refuses the values a reader entered as the call's own `refusal`: `concern` shows the call, `method` is the step it would have called, and
	 *  `fieldErrors` is the cause a form shows beside each field. A refusal the machine drops, because a call is under way, states nothing. */
	refuseInput(method: string, concern: TPageConcern, refusal: TPageRefusal, fieldErrors: Record<string, string> = {}): void {
		this.#machine.dispatch({ type: STEP_CALL_EVENT.REFUSE_INPUT, refusal, fieldErrors });
		if (this.#state.status === STEP_CALL_STATUS.INVALID) reportRefusedCall(concern, method, refusal);
	}

	/** Calls the step `method` names with `params`, and resolves once the call ends. While a call is under way it makes no other, so a form sent
	 *  twice calls its step once. `concern` is the page concern the call shows under, which a call that ends refused states in actuality's log
	 *  with the step it called and the refusal's cause. */
	async call(method: string, params: Record<string, unknown>, concern: TPageConcern): Promise<void> {
		if (this.calling) return;
		this.approval = undefined;
		this.#machine.dispatch({ type: STEP_CALL_EVENT.CALL });
		const { link, outcome } = await followed({ method, params });
		if (outcome.ok) {
			this.#machine.dispatch({ type: STEP_CALL_EVENT.RETURN, result: outcome.value });
			this.#ended?.(outcome);
			return;
		}
		const remedy = outcome.refusal.remedy;
		// A call that holds only with the person's approval of the whole signed request is signed again, unsent, and held for the approval page.
		const held = remedy?.do === REMEDY.approve ? await outcomeOf(() => heldForApproval(link, remedy)) : undefined;
		if (held?.ok === true) this.approval = held.value;
		const refusal = noteReadAgain(held?.ok === false ? held.refusal : outcome.refusal, () => void this.call(method, params, concern));
		this.#machine.dispatch({ type: STEP_CALL_EVENT.FAIL, refusal });
		reportRefusedCall(concern, method, refusal);
		this.#ended?.({ ok: false, refusal });
	}
}

/** Follows `link` from its form, and returns the call that ended and its outcome. A form calls any step, so the call keeps what it returns,
 *  which the result's view reads by its shape. A delegation the instance doesn't sign, since the page's key controls its parent, is signed
 *  here with the page's key and recorded by the remedy's step (passkey pairing, decision 13), so the call that ended is that step's. A credential the
 *  instance doesn't sign, since the caller issues it, is signed with the page's key and recorded by the sign remedy's step in the same way. */
async function followed(link: TCallLink): Promise<{ link: TCallLink; outcome: TCallOutcome<unknown> }> {
	const outcome = await outcomeOf(() => followCall(link, `a call of ${link.method} from its form`, z.unknown()));
	const remedy = outcome.ok ? undefined : outcome.refusal.remedy;
	const signing =
		remedy?.do === REMEDY.delegate ? () => recordingCall(remedy, signDelegationRemedy) : remedy?.do === REMEDY.sign ? () => issuingCall(remedy, signCredentialRemedy) : undefined;
	if (signing === undefined) return { link, outcome };
	const recording = await outcomeOf(signing);
	if (!recording.ok) return { link, outcome: recording };
	const why = `the record of what the page signed for ${link.method}`;
	return { link: recording.value, outcome: await outcomeOf(() => followCall(recording.value, why, z.unknown())) };
}
