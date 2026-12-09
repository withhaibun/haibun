/**
 * A load of a module made at its first use: a view loads a module it rarely needs where it first shows it. Every dynamic import of the
 * page calls this module. A part the site doesn't serve leaves one refusal that states the cause, with the remedy that reloads the
 * page, and the page shows it in place of a rejection no view handles. The part may be one the deployment replaced after the page
 * loaded, or one it never built, and the load's cause doesn't distinguish them, so the refusal states only what failed.
 */
import { RELOAD } from "@haibun/core/lib/domains/refusal.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import type { TPageRefusal } from "../domains/refusal.js";
import { pagePinned } from "./page-held.js";

/** The refusal of the first part of the page that didn't load, with the views that follow it. */
type TUnloadedPart = { get: () => TPageRefusal | undefined; set: (refusal: TPageRefusal) => void; subscribe: (follower: () => void) => () => void };

declare global {
	interface TShuPageValues {
		__SHU_UNLOADED_PART__: TUnloadedPart;
	}
}

/** Returns the refusal of the first part of the page that didn't load, which the page shows, or undefined while every part has loaded. */
export const unloadedPart = (): TUnloadedPart =>
	pagePinned("__SHU_UNLOADED_PART__", () => {
		let refusal: TPageRefusal | undefined;
		const followers = new Set<() => void>();
		return {
			get: () => refusal,
			set: (first) => {
				refusal ??= first;
				for (const follower of followers) follower();
			},
			subscribe: (follower) => {
				followers.add(follower);
				return () => followers.delete(follower);
			},
		};
	});

/** The refusal of a part of the page the site didn't serve, stating the load's cause. A reload reads the build the site serves now. */
export const unloadedPartRefusal = (cause: unknown): TPageRefusal => ({ error: `A part of this page didn't load: ${errorDetail(cause)}`, remedy: RELOAD.client });

/** The failure of a module's load, whose refusal the page holds. */
export class UnloadedPartError extends Error {
	constructor(readonly refusal: TPageRefusal) {
		super(refusal.error);
		this.name = "UnloadedPartError";
	}
}

/** What a caller that continues from a load does where the load failed: the page holds the refusal of the part it didn't load, so there is nothing more to do. */
export const refusalShown = (): void => undefined;

/** Returns a load of what `load` loads, made at its first call and held for each call after it. Within a single-file bundle the module is
 *  already present, and the load resolves without a fetch. A load that fails holds the refusal of the part it didn't load for the page to show and rejects with
 *  {@link UnloadedPartError}, which a caller that shows its own refusal reads the refusal of. */
export function loadedOnFirstUse<T>(load: () => Promise<T>): () => Promise<T> {
	let loaded: Promise<T> | undefined;
	return () => {
		loaded ??= load().catch((cause: unknown) => {
			const refusal = unloadedPartRefusal(cause);
			unloadedPart().set(refusal);
			throw new UnloadedPartError(refusal);
		});
		// The refusal is held, so a call that doesn't await its load leaves no rejection unhandled.
		loaded.catch(refusalShown);
		return loaded;
	};
}

const scripts = new Map<string, () => Promise<unknown>>();

/** Loads the script at `url` as a module, once for each address. */
export const scriptLoaded = (url: string): Promise<unknown> => {
	const held = scripts.get(url) ?? loadedOnFirstUse(() => import(/* @vite-ignore */ url));
	scripts.set(url, held);
	return held();
};
