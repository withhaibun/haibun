/**
 * The page's element registry, as a view defines its own element (CA4D18) and mounts a component a concern declares.
 */
import type { TLoadRead } from "./load-controller.js";
import {
	loadedOnFirstUse,
	refusalShown,
	scriptLoaded,
	unloadedPart,
	UnloadedPartError,
	pageElements,
	pageLoads,
	pageLog,
	pageRegistry,
	pageViewLoader,
	viewScript,
} from "../root.js";
import { loadDeclaredComponent } from "../pipelines/declared-component.js";
import { heldCatalog } from "../pipelines/held-catalog.js";

/** A load made at its first use: a view loads an element it rarely shows where it first shows it. */
export { loadedOnFirstUse, refusalShown, scriptLoaded, unloadedPart, viewScript };

/** The read of a part of the page's code, `what`, which a view that shows the part makes through its `LoadController`, so the view states the wait for it as it states its other reads. */
export const partRead =
	(what: string, load: () => Promise<unknown>): TLoadRead<void> =>
	async (signal) => {
		await pageLoads().noted(what, signal, load, []);
		return { ok: true, value: undefined };
	};

/** Defines `element` under `tag`, where the page doesn't define the tag yet. A page loads a view's module in more than one
 *  of its bundles, and the first definition holds. */
export const defineElement = (tag: string, element: CustomElementConstructor): void => pageElements().define(tag, element);

/** Whether the page defines `tag`. */
export const isDefined = (tag: string): boolean => pageElements().isDefined(tag);

/** Loads the component `tag` that a concern declares (`loadDeclaredComponent`). */
export const loadComponent = async (tag: string): Promise<void> => {
	// A view of the page's own loads where a pane first shows it; a component a concern declares loads its script.
	const loader = pageViewLoader(tag);
	try {
		if (loader === undefined) return await loadDeclaredComponent(pageElements(), () => heldCatalog(pageRegistry(), `the component ${tag}`), tag, pageLog);
		await loader();
	} catch (error) {
		// The page shows the refusal of the part that didn't load, and the component's pane has no content.
		if (!(error instanceof UnloadedPartError)) throw error;
	}
};
