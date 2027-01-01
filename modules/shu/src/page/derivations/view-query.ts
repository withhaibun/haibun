/**
 * The query the page's route states, and the page's refusal of a route that names a type actuality doesn't hold.
 */
import { REMEDY, unprovenRefusal } from "@haibun/core/lib/rpc-wire.js";
import { SHOW_STEPS_METHOD } from "@haibun/core/lib/step-discovery.js";
import { OPEN_ADDRESS, type TPageRefusal, type TRemedyAddress } from "../domains/refusal.js";
import type { TRouteState } from "../domains/route.js";
import { ViewQuerySchema, type TViewQuery } from "../domains/view-query.js";

/** Returns the query `route` states, without its other parameters. */
export const queryOf = (route: TRouteState): TViewQuery => ViewQuerySchema.parse(route);

/** The cause a page states for an address that names `label`, a type actuality doesn't hold. */
export const typeNotHeldCause = (label: string): string => `The address names the type ${label}, and actuality doesn't hold that type.`;

// U-DECISION: a page that holds a read without a delegation, as a deployment that allows reads to every caller gives it, reads the index
// of each type already, so its refusal links each type actuality holds. A page that doesn't prove a delegation and doesn't hold a read
// is refused as a site refuses a caller without proof, which doesn't reveal whether actuality holds the type.
/** Returns the page's refusal of an address that names `label`, a type actuality doesn't hold: the cause with the address of each type
 *  actuality holds, `held`, to a page that `reads` an index, or the refusal of a caller without proof to one that doesn't. An address
 *  outlives the actuality it was made in, so the page keeps the type the address names. */
export function typeNotHeldRefusal(label: string, held: readonly TRemedyAddress[], reads: boolean): TPageRefusal {
	if (!reads) return unprovenRefusal(`The address names the type ${label}`);
	const error = typeNotHeldCause(label);
	return { error, remedy: held.length === 0 ? { do: REMEDY.call, step: SHOW_STEPS_METHOD } : { do: OPEN_ADDRESS, addresses: [...held] } };
}
