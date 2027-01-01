/**
 * The fields of a response that state what a cache keeps of it, and for how long: the reader's own cache by Cache-Control (RFC 9111), a shared cache by CDN-Cache-Control
 * (RFC 9213), what the response was made from by Cache-Groups, and what a request drops by Cache-Group-Invalidation (RFC 9875).
 */
/** What a cache keeps of a response: `revalidated` is kept and asked for again under its tag before each use, and `unkept` is kept by the
 *  reader who asked for it for no later request. */
export const CACHED = { revalidated: "no-cache", unkept: "private, no-store" } as const;

/** The fields of a response that state what a cache keeps of it. */
export const CACHE_FIELD = { control: "Cache-Control", shared: "CDN-Cache-Control", groups: "Cache-Groups", dropped: "Cache-Group-Invalidation" } as const;
/** How long a shared cache serves a response before it asks the instance again, which bounds how long it serves one whose drop it missed. */
export const SHARED_LIFETIME_S = 60;
/** How long after that a shared cache serves a response where the instance doesn't respond, as while it starts again (RFC 5861, section 4). */
export const SERVED_WITHOUT_INSTANCE_S = 3_600;
/** How long a shared cache keeps a response, as the response states it to shared caches alone. */
export const KEPT_BY_SHARED_CACHES = `max-age=${SHARED_LIFETIME_S}, stale-if-error=${SERVED_WITHOUT_INSTANCE_S}`;
/** Returns groups as a field lists them: a List of Strings (RFC 9651). */
export const groupsField = (groups: Iterable<string>): string => [...groups].map((group) => `"${group}"`).join(", ");
