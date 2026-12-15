/**
 * The query params of an address: parsed and validated out of a hash, and serialized back without the defaults, so the
 * round-trip is canonical.
 */
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { ViewQuerySchema, type TViewQuery } from "../domains/view-query.js";
import { OPEN_ADDRESS, type TPageRefusal, type TRemedyAddress } from "../domains/refusal.js";
import { unprovenRefusal } from "@haibun/core/lib/rpc-wire.js";
import * as Address from "./address.js";

/** The text params, null where absent, in the order an address writes them: these lead the order, offset and access
 *  params, and the trailing ones follow them. */
const LEADING_TEXT_PARAMS = ["label", "q", "sort", "group"] as const;
const TRAILING_TEXT_PARAMS = ["x", "layout"] as const;
type TTextParam = (typeof LEADING_TEXT_PARAMS)[number] | (typeof TRAILING_TEXT_PARAMS)[number];

/** Parse + validate the query params out of a hash string. Throws (fail-fast) on a malformed param. */
export function parseViewQuery(hash: string): TViewQuery {
	const p = Address.hashParams(hash);
	const offsetRaw = p.get("offset");
	const texts = Object.fromEntries([...LEADING_TEXT_PARAMS, ...TRAILING_TEXT_PARAMS].map((name) => [name, p.get(name) || null]));
	return ViewQuerySchema.parse({ ...texts, order: p.get("order") ?? undefined, offset: offsetRaw === null ? undefined : Number(offsetRaw), access: p.get("access") ?? undefined });
}

/** The query params as a URLSearchParams, defaults omitted so the round-trip is canonical. */
export function queryParams(q: TViewQuery): URLSearchParams {
	const p = new URLSearchParams();
	setTexts(p, q, LEADING_TEXT_PARAMS);
	if (q.order !== "desc") p.set("order", q.order);
	if (q.offset > 0) p.set("offset", String(q.offset));
	// Omitted at the level a reader opens on, which util's appAccessLevel states: written for `private` and read back
	// as `all`, a reader's choice of one level was replaced by every level on the next reload.
	if (q.access !== AccessQuery.all) p.set("access", q.access);
	setTexts(p, q, TRAILING_TEXT_PARAMS);
	return p;
}

/** Writes each text param that holds a value. */
function setTexts(p: URLSearchParams, q: TViewQuery, names: readonly TTextParam[]): void {
	for (const name of names) {
		const value = q[name];
		if (value) p.set(name, value);
	}
}

/** Canonical hash string for a view query alone (without pane/affordance params). */
export function serializeViewQuery(q: TViewQuery): string {
	const params = queryParams(q);
	return params.toString() ? Address.hashOf(params) : "";
}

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
	return held.length === 0 ? { error } : { error, remedy: { do: OPEN_ADDRESS, addresses: [...held] } };
}
