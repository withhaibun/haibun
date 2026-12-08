/**
 * The views the domains declare, as the views picker lists them: each domain that names the component drawing it and the title that
 * names it to a reader.
 */
import type { TDomainDiscoveryInfo } from "@haibun/core/lib/step-discovery.js";

/** A view a reader opens: its title, what it inspects, and the component that draws it. */
export type TDeclaredView = { title: string; description: string; component: string };

/** Returns the views among `domains`, apart from the component `listing` that lists them. A view is titled by the title its domain
 *  declares (`ui.summary`), else by the persisted type whose records it draws, and described by the line its declaration states of what
 *  it inspects (`ui.inspects`). */
// U-DECISION: the list holds the views a reader opens as panes. A domain that mounts its component in a slot names a part of another
// view, and a domain that names a component without a title or a type names how a step's products present, so the list leaves both out.
export function declaredViews(domains: Record<string, TDomainDiscoveryInfo>, listing: string): TDeclaredView[] {
	return Object.values(domains).flatMap(({ ui, persistedAs }) => {
		if (ui?.component === undefined || ui.component === listing || ui.slot !== undefined) return [];
		const title = typeof ui.summary === "string" ? ui.summary : persistedAs;
		if (title === undefined) return [];
		// The domain's schema refuses a view that doesn't state what it inspects, so a view read here states it.
		if (ui.inspects === undefined) throw new Error(`the view ${title} doesn't state what it inspects; declare ui.inspects`);
		return [{ title, description: ui.inspects, component: ui.component }];
	});
}
