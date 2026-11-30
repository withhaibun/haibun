/**
 * The process's fetch, which a composition root passes to a client that sends requests, so the root names the adapter that holds the
 * primitive in place of the global it reads.
 */

/** Sends a request through the process's fetch. */
export const processFetch: typeof fetch = (input, init) => fetch(input, init);
