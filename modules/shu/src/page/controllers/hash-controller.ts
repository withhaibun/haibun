/** The page's hash, as a view and the page's reads read, write and follow it (`page/pipelines/page-hash.ts`). */
import { pageHashScope } from "../root.js";
import * as PageHash from "../pipelines/page-hash.js";

export { HASH_WRITE } from "../pipelines/page-hash.js";

const scope = (): PageHash.THashScope => pageHashScope();

/** Calls `listener` at each arrival at a hash and each write of one. Returns the call that stops it. */
export const onHashChanged = (listener: () => void): (() => void) => PageHash.onHashChanged(scope(), listener);

/** Returns the page's hash. */
export const getHash = (): string => PageHash.getHash(scope());

/** Writes `hash` as the page's hash through the history `write` states, and calls each view that follows it where it changed. */
export const changeHash = (hash: string, write: PageHash.THashWrite): void => PageHash.changeHash(scope(), hash, write);

/** Returns the value of the parameter `name` in the page's hash, or undefined where the hash doesn't state it. */
export const hashParam = (name: string): string | undefined => PageHash.hashParam(scope(), name);

/** Sets each parameter of `values` in the page's hash through the history `write` states, removes each undefined one, and
 *  calls each view that follows it. */
export const mergeHashParams = (values: Readonly<Record<string, string | undefined>>, write: PageHash.THashWrite): void => PageHash.mergeHashParams(scope(), values, write);

/** Returns the page's address without the hash, or undefined for a page that carries a record of actuality. */
export const pageAddress = (): string | undefined => PageHash.pageAddress(scope());
