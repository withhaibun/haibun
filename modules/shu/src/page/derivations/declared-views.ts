/**
 * The views the domains declare, as the views picker lists them: each domain that names the component drawing it and the title that
 * names it to a reader.
 */
import type { TDomainDiscoveryInfo } from "@haibun/core/lib/step-discovery.js";

/** A view a reader opens: its title, what it shows, and the component that draws it. */
export type TDeclaredView = { title: string; description: string; component: string };

/** Returns the views among `domains`, apart from the component `listing` that lists them. A view is titled by the title its domain
 *  declares (`ui.summary`), else by the persisted type whose records it draws, and described by its domain, or by its title where the
 *  domain doesn't describe itself. */
// U-DECISION: the list holds the views a reader opens as panes. A domain that mounts its component in a slot names a part of another
// view, and a domain that names a component without a title or a type names how a step's products present, so the list leaves both out.
export function declaredViews(domains: Record<string, TDomainDiscoveryInfo>, listing: string): TDeclaredView[] {
	return Object.values(domains).flatMap(({ ui, persistedAs, description }) => {
		const component = ui?.component;
		if (ui === undefined || typeof component !== "string" || component === listing || typeof ui.slot === "string") return [];
		const title = typeof ui.summary === "string" ? ui.summary : persistedAs;
		if (title === undefined) return [];
		return [{ title, description: description === undefined ? title : description, component }];
	});
}
