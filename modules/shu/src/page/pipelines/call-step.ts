/**
 * A call of a step by its name or its link (CA4F4): the page reads actuality's steps, finds the step, and follows its link
 * through the conduit. A page that carries a record of actuality returns, for a call without arguments, what the step
 * produced then, since a step without arguments produces the same thing again and the page doesn't have a site to call. A
 * call returns what the step returned, or the refusal.
 */
import type { z } from "zod";
import type { TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import {
	approvalAddress,
	APPROVAL_REQUEST_PARAM,
	CallChallengeSchema,
	CREDENTIAL_PARAM,
	DELEGATION_PARAM,
	parsedAnswer,
	type TApproveCall,
	type TDelegate,
	type TSign,
} from "@haibun/core/lib/rpc-wire.js";
import * as Steps from "../derivations/steps.js";
import { reads, type TLink } from "../domains/links.js";
import { actFailure, refusalOf } from "../derivations/refusal.js";
import type { TPageRefusal } from "../domains/refusal.js";
import type { TStepList } from "../machines/registry.js";
import type { TConduit } from "../ports.js";

/** What a call reads: actuality's steps, read where the page doesn't hold them, the conduit, and what a carried run's step
 *  produced, undefined where the page doesn't carry it. */
export type TCallScope = { steps: () => Promise<TStepList>; conduit: () => TConduit; carried: (method: string) => unknown };

/** What a write returned: that it wrote, or the refusal. */
export type TWritten = { ok: true } | { ok: false; refusal: TPageRefusal };

/** What a call returned: what the step returned, or the refusal. */
export type TCallOutcome<T> = { ok: true; value: T } | { ok: false; refusal: TPageRefusal };

/** Where a carried record's products come from, as a refusal of them names it. */
const CARRIED_RECORD = "the record of actuality this page carries";

/** Follows `link` through the conduit. Throws the call's failure, which states that an act's step didn't run, where the act was refused before it. */
async function sent<S extends z.ZodType>({ conduit }: TCallScope, list: TStepList, link: TLink, why: string, schema: S, signal?: AbortSignal): Promise<z.output<S>> {
	try {
		return await conduit().follow(link, why, schema, signal);
	} catch (err) {
		const step = link.asks === "act" ? Steps.stepNamed(list, link.method) : undefined;
		throw step === undefined ? err : actFailure(err, step);
	}
}

/** Follows the link `linked` returns to the step `step` names, and returns what the step returned, parsed by `schema`, or the refusal.
 *  A carried record's products are parsed by the same schema as a call's. */
const followed = <S extends z.ZodType>(
	scope: TCallScope,
	step: string,
	params: Record<string, unknown>,
	why: string,
	schema: S,
	signal: AbortSignal | undefined,
	linked: (list: TStepList, method: string) => TLink,
) =>
	outcomeOf(async () => {
		const list = await scope.steps();
		const method = Steps.methodOf(list, step);
		const carried = Object.keys(params).length === 0 ? scope.carried(method) : undefined;
		return carried !== undefined ? parsedAnswer(method, CARRIED_RECORD, schema, carried) : await sent(scope, list, linked(list, method), why, schema, signal);
	});

/** Calls the step `step` names with `params`, and returns what the step returned, parsed by `schema`, or the refusal. `why`
 *  states the call to the conduit's reports, and `signal` stops it. */
export const callStep = <S extends z.ZodType>(
	scope: TCallScope,
	step: string,
	params: Record<string, unknown>,
	why: string,
	schema: S,
	signal?: AbortSignal,
): Promise<TCallOutcome<z.output<S>>> => followed(scope, step, params, why, schema, signal, (list, method) => Steps.linkOf(list, method, params, undefined));

/** Reads the step `step` names by a call that requests a read, which actuality doesn't record, a ViewAction's included: a view that
 *  follows actuality reads the step that opened it again through it. Actuality refuses the read of a step that isn't a read. */
export const readStep = <S extends z.ZodType>(
	scope: TCallScope,
	step: string,
	params: Record<string, unknown>,
	why: string,
	schema: S,
	signal?: AbortSignal,
): Promise<TCallOutcome<z.output<S>>> => followed(scope, step, params, why, schema, signal, (_list, method) => reads(method, params));

/** Follows a call a record links, as its link names it, and returns what the call returned, parsed by `schema`. Throws the call's
 *  failure, so the reader that followed it states it. */
export async function followCall<S extends z.ZodType>(scope: TCallScope, link: TCallLink, why: string, schema: S, signal?: AbortSignal): Promise<z.output<S>> {
	const list = await scope.steps();
	return await sent(scope, list, Steps.linkOf(list, link.method, link.params, link.summary), why, schema, signal);
}

/** Signs the call `link` names without sending it, calls the step of the approve remedy `remedy` with the signed request, which the
 *  instance holds under a challenge, and returns the address of the approval page on that challenge. The person reviews and approves the
 *  request there, which sends it unchanged. */
export async function heldForApproval(scope: TCallScope, link: TCallLink, remedy: TApproveCall): Promise<string> {
	const list = await scope.steps();
	const signed = await scope.conduit().sign(Steps.linkOf(list, link.method, link.params, link.summary));
	const why = `hold the call of ${link.method} for the person's approval`;
	const { challenge } = await followCall(scope, { method: remedy.step, params: { [APPROVAL_REQUEST_PARAM]: JSON.stringify(signed) } }, why, CallChallengeSchema);
	return approvalAddress(remedy.page, challenge);
}

/** Returns the call of `step` with the signed document `signed` as its parameter `param`. */
const signedCall = async (step: string, param: string, signed: Promise<Record<string, unknown>>): Promise<TCallLink> => ({
	method: step,
	params: { [param]: JSON.stringify(await signed) },
});

/** Signs the delegation the delegate remedy `remedy` states with `sign`, the signature of the key that controls its parent, and returns the
 *  call of the remedy's step with the signed document, which records it. */
export const recordingCall = (remedy: TDelegate, sign: (remedy: TDelegate) => Promise<Record<string, unknown>>): Promise<TCallLink> =>
	signedCall(remedy.step, DELEGATION_PARAM, sign(remedy));

/** Signs the credential the sign remedy `remedy` states with `sign`, the signature of its issuer's key, and returns the call of the remedy's step
 *  with the signed credential, which verifies and records it. */
export const issuingCall = (remedy: TSign, sign: (remedy: TSign) => Promise<Record<string, unknown>>): Promise<TCallLink> =>
	signedCall(remedy.step, CREDENTIAL_PARAM, sign(remedy));

/** Returns the outcome of a read that throws its failure: what it returned, or its failure as the page's refusal. */
export async function outcomeOf<T>(read: () => Promise<T>): Promise<TCallOutcome<T>> {
	try {
		return { ok: true, value: await read() };
	} catch (err) {
		return { ok: false, refusal: refusalOf(err) };
	}
}
