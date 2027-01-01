/** A failure as the page's refusal (CA4F4): the site's refusal as the site stated it, a read again where the page didn't
 *  reach the site, and for any other failure its cause, with a remedy that starts the page again. */
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { authorityFailed, carriedRefusal, isServerUnreachable, refusalCarried, refusalSaid, RELOAD, REMEDY, type TRpcRefusal } from "@haibun/core/lib/rpc-wire.js";
import { actionsRequired, type TAction, type TRequirements } from "@haibun/core/lib/domains/actions.js";
import { causeSaid, REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import type { TCausedRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { failedReadOf, PAGE_AGAIN, PageRefused, readAgain, type TPageRefusal } from "../domains/refusal.js";

/** Returns the refusal `refused` states with its remedy, as a view draws it. */
export const pageRefusal = ({ refused, remedy }: TCausedRefusal): TPageRefusal => ({ refused, remedy, error: refusalSaid(refused, remedy) });

/** Returns the refusal `err` states. A read that didn't reach the site offers a read again of the very call that failed. */
export function refusalOf(err: unknown, again?: () => void): TPageRefusal {
	const carried = err instanceof PageRefused ? err.refusal : refusalCarried(err);
	if (carried !== undefined) return carried;
	const { refused, remedy } = carriedRefusal(err);
	if (refused !== undefined && remedy !== undefined) return pageRefusal({ refused, remedy }); // the page's own refusal, with its cause and remedy
	const call = isServerUnreachable(err) ? failedReadOf(err) : undefined;
	return { error: errorDetail(err), remedy: call === undefined ? PAGE_AGAIN : readAgain(call, again) };
}

/** Returns the refusal of `err` on a page that draws no pane a remedy's link opens, as a page that didn't start does: in words, with the failure's own remedy where a person
 *  performs it without one, such as an address to open the page at, and a reload otherwise. */
export function refusalWithoutPanes(err: unknown): TPageRefusal {
	const { remedy } = refusalOf(err);
	return { error: errorDetail(err), remedy: remedy.do === REMEDY.instruct || remedy.do === "sign-in" ? remedy : RELOAD.client };
}

/** Returns the actions a call of `step` requires, where `refusal` refused the call before the step ran, or undefined where the step may have run. A call is refused
 *  before its step runs for an action the step's declaration requires, or for the proof the call presented. A refusal that names a step's record can be of a step
 *  within it, which steps that changed something may precede. */
function unrunActions(refusal: TRpcRefusal, step: TRequirements): TAction[] | undefined {
	if (refusal.step !== undefined) return undefined;
	const required = actionsRequired(step);
	const refused = "refused" in refusal ? refusal.refused : undefined;
	if (refused?.cause === REFUSAL_CAUSE.lacksAction) {
		const lacked = required.filter((action) => action === refused.action);
		return lacked.length > 0 ? lacked : undefined;
	}
	return refused?.cause === REFUSAL_CAUSE.unproven || authorityFailed(refusal) ? required : undefined;
}

/** Returns the failure `err` of an act that called `step`, whose refusal states that the step didn't run, where it didn't. */
export function actFailure(err: unknown, step: TRequirements): unknown {
	const refusal = refusalCarried(err);
	const unrun = refusal === undefined ? undefined : unrunActions(refusal, step);
	return refusal === undefined || unrun === undefined ? err : new PageRefused({ ...refusal, unrun });
}

/** What a refusal of an act states first where the act's step didn't run. */
export const UNRUN_SAID = "Nothing changed, since the call was refused before its step ran";

/** Returns the line that states an act was refused before its step ran, and why: the action the page's key doesn't hold, or what refused the proof the call presented. */
export const unrunSaid = (refusal: TPageRefusal, lacked: TAction | undefined): string =>
	`${UNRUN_SAID}: ${"refused" in refusal && lacked !== undefined ? `this page's key doesn't hold ${lacked}` : causeLineOf(refusal)}`;

/** Returns the key a refusal names to request the lacked action from, or undefined where it names none. */
export const delegatorNamed = (refusal: TPageRefusal): string | undefined => ("delegator" in refusal ? refusal.delegator : undefined);

/** Returns the line that states a refusal's cause. A refusal that carries its cause as data states it through `causeSaid`, since its
 *  `error` text also states its remedy, which the refusal offers as a control. A failure's `error` is its cause. */
export const causeLineOf = (refusal: TPageRefusal): string => ("refused" in refusal ? causeSaid(refusal.refused) : refusal.error);
