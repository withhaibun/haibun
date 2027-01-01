/** The request that drops responses from a shared cache: a PURGE at the address where the cache takes drops, which names the groups to drop by the field of RFC 9875. */
import { endpointFetch, limitedRequest } from "@haibun/core/lib/transport/adapters/endpoint-fetch.js";
import type { TRequestLimits } from "@haibun/core/lib/domains/egress.js";
import { CACHE_FIELD } from "../domains/cache-fields.js";
import { WEB_SERVER_CACHES_OPTION } from "../domains/web-server.js";
import type { TSendsDrop } from "../ports.js";

/** A cache drops what it holds without reading it, so it confirms within a few seconds or doesn't run. */
const DROP_LIMITS: TRequestLimits = { withinMs: 5_000, mostBytes: 64_000 };

export const sendsDrop: TSendsDrop = async (cache, field) => {
	const { ok, status, statusText } = await limitedRequest(
		endpointFetch(cache, WEB_SERVER_CACHES_OPTION),
		cache,
		{ method: "PURGE", headers: { [CACHE_FIELD.dropped]: field }, redirect: "error" },
		DROP_LIMITS,
	);
	return ok ? undefined : `it responded ${status} ${statusText}`;
};
