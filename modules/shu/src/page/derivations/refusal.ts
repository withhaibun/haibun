/** A failure as the page's refusal (CA4F4): the site's refusal as the site stated it, a read again where the page didn't
 *  reach the site, and any other failure's cause without a remedy. */
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { isServerUnreachable, refusalCarried, refusalSaid } from "@haibun/core/lib/rpc-wire.js";
import { causeSaid } from "@haibun/core/lib/domains/refusal.js";
import type { TCausedRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { failedReadOf, PageRefused, readAgain, type TPageRefusal } from "../domains/refusal.js";

/** Returns the refusal `refused` states with its remedy, as a view draws it. */
export const pageRefusal = ({ refused, remedy }: TCausedRefusal): TPageRefusal => ({ refused, remedy, error: refusalSaid(refused, remedy) });

/** Returns the refusal `err` states. A read that didn't reach the site offers a read again of the very call that failed. */
export function refusalOf(err: unknown, again?: () => void): TPageRefusal {
	const carried = err instanceof PageRefused ? err.refusal : refusalCarried(err);
	if (carried !== undefined) return carried;
	if (!isServerUnreachable(err)) return { error: errorDetail(err) };
	const call = failedReadOf(err);
	return call === undefined ? { error: errorDetail(err) } : { error: errorDetail(err), remedy: readAgain(call, again) };
}

/** Returns the key a refusal names to request the lacked action from, or undefined where it names none. */
export const delegatorNamed = (refusal: TPageRefusal): string | undefined => ("delegator" in refusal ? refusal.delegator : undefined);

/** Returns the line that states a refusal's cause. A refusal that carries its cause as data states it through `causeSaid`, since its
 *  `error` text also states its remedy, which the refusal offers as a control. A failure's `error` is its cause. */
export const causeLineOf = (refusal: TPageRefusal): string => ("refused" in refusal ? causeSaid(refusal.refused) : refusal.error);
