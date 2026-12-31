/**
 * The reader's authority on the page, as a view, the page's start and the browser extension read and use it
 * (`pipelines/page-authority.ts`), and as the page's root holds it (`authorityPort`).
 */
import type { TAction, TDelegation, TRequirements } from "@haibun/core/lib/domains/actions.js";
import type { TDelegations } from "@haibun/core/lib/domains/authority-types.js";
import type { TProveRequest } from "@haibun/core/lib/transport/ports.js";
import { authorityScope, pageKeyStore } from "../root.js";
import * as Authority from "../pipelines/page-authority.js";
import type { TProvedRequest } from "../ports.js";
import type { TAuthority } from "../../ports.js";

export type { TPageAuthority } from "../pipelines/page-authority.js";

/** Reads what the page holds: its key, and what `read` returns as delegated to it, beside what `withoutDelegation` allows. */
export const openPageAuthority = (read: (() => Promise<TDelegations>) | undefined, withoutDelegation: string[]): Promise<Authority.TPageAuthority> =>
	Authority.openPageAuthority(authorityScope(), read, withoutDelegation);

/** Reads again what the page holds, by the read `open` makes, and keeps what it held where that read fails. */
export const readAuthorityAgain = (open: () => Promise<Authority.TPageAuthority>): Promise<Authority.TPageAuthority> => Authority.readAuthorityAgain(authorityScope(), open);

/** Holds `ownRoot`, which returns the actions a key invokes with its own root among the steps the page holds, as the page's start states it. */
export const invokesWithOwnRoot = (ownRoot: () => readonly string[]): void => {
	authorityScope().held.ownRoot = ownRoot;
};

/** Returns what the page holds once the read the page started ends, or undefined where the page didn't start one. */
export const pageAuthorityReady = (): Promise<Authority.TPageAuthority | undefined> => Authority.pageAuthorityReady(authorityScope());

/** Returns what the page holds, or undefined until it read it. */
export const pageAuthority = (): Authority.TPageAuthority | undefined => Authority.pageAuthority(authorityScope());

/** Returns each action the page holds. */
export const pageHolds = (): TAction[] => Authority.pageHolds(authorityScope());

/** Whether the page holds what `action` requires. */
export const pageMay = (action: string): boolean => Authority.pageMay(authorityScope(), action);

/** Whether the page's key proves a delegation of this instance. */
export const pageProvesDelegation = (): boolean => Authority.pageProvesDelegation(authorityScope());

/** Returns the key that can delegate `action` to the page's key, or undefined where the page's delegations state none. */
export const pageDelegator = (action: string): string | undefined => Authority.pageDelegator(authorityScope(), action);

/** Returns who writes at the page: the person that paired it, or the page's key where no person did. */
export const pageWriter = (): Promise<string> => Authority.pageWriter(authorityScope());

/** Holds a delegation the embedding page gave the page's key, in place of `replacing`. */
export const holdGiven = (delegation: TDelegation, replacing: TDelegation | undefined): void => Authority.holdGiven(authorityScope(), delegation, replacing);

/** Lets go of what the page holds, so it reads it again. */
export const forgetPageAuthority = (): void => Authority.forgetPageAuthority(authorityScope());

/** Returns the headers that prove `request` as a call of what its step requires, or undefined where the page doesn't hold a delegation that allows the step's action. */
export const signedHeaders = (request: TProvedRequest & { step: TRequirements }): Promise<Record<string, string> | undefined> => Authority.signedHeaders(authorityScope(), request);

/** Returns what the page keeps beside its key under `name`, or undefined where it doesn't keep anything there. */
export const readKept = (name: string): Promise<unknown> => pageKeyStore().read(name);

/** Keeps `value` beside the page's key under `name`. */
export const keep = (name: string, value: unknown): Promise<void> => pageKeyStore().keep(name, value);

/** Returns the page's authority as the page's root holds it. */
export const authorityPort = (): TAuthority => ({
	may: pageMay,
	holds: pageHolds,
	lacksUnderOne: (step) => Authority.lackedUnderOne(authorityScope(), step),
	held: pageAuthority,
	changed: (listener) => Authority.onAuthorityChanged(authorityScope(), listener),
	provesDelegation: pageProvesDelegation,
	delegator: pageDelegator,
	ready: pageAuthorityReady,
	writer: pageWriter,
	hold: holdGiven,
	forget: forgetPageAuthority,
	prove: (required, ownRoot): TProveRequest => Authority.callProof(authorityScope(), required, ownRoot),
	readingHeaders: (url, action) => Authority.readingHeaders(authorityScope(), url, action),
	open: openPageAuthority,
	readAgain: readAuthorityAgain,
	proveOwnRoot:
		(action): TProveRequest =>
		(request) =>
			Authority.ownRootHeaders(authorityScope(), request, action),
});
