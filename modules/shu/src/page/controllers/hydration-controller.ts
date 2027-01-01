/** The page's hydration (`page/pipelines/hydrate.ts`), as the page's start reads it and a view and a read look it up. */
import { installHydration, pageHydration, pageHydrationElement, pageOffline } from "../root.js";
import { readHydration } from "../pipelines/hydrate.js";
import { HYDRATION_ID } from "../../domains/elements.js";
import type { TCachePayload, TCarriedLabelFont, TNamedByAddress } from "../../domains/hydration.js";

/** Reads the page's hydration element, before any call, and holds what it parses. */
export const hydrateFromDom = (): void => void installHydration(readHydration(pageHydrationElement(HYDRATION_ID)));

/** Whether the page carries a record of actuality, which a site doesn't serve. */
export const isOffline = pageOffline;

/** Returns the record of actuality the page carries, or undefined for a page a site serves. */
export const hydratedCache = (): TCachePayload | undefined => pageHydration().carried();

/** Returns the address the page opens at for a reader who arrives without one, or undefined where it doesn't state one. */
export const getHydratedViewHash = (): string | undefined => pageHydration().opensAt();

/** Returns what the address the page is served at names, or undefined for a page at an application's own address. */
export const namedByAddress = (): TNamedByAddress | undefined => pageHydration().named();

/** Returns the font of the labels the page carries. Throws for a page that doesn't carry it, since a page a site serves reads
 *  the site's font, and the writer of a report (`pipelines/monitor-report.ts`) states it. */
export function carriedLabelFont(): TCarriedLabelFont {
	const font = pageHydration().labelFont();
	if (font === undefined) throw new Error("this report lacks its label font: write it again with MonitorStepper");
	return font;
}

/** Returns what the page carries of a view's products, by the step that produces them. */
export const carriedProducts = (method: string): unknown => pageHydration().carriedProducts(method);

/** Returns the build the page's code is from, as a person reads it. */
export function pageBuild(): string {
	const { build } = pageHydration().settings();
	return `haibun ${build.version}, page code built ${build.builtAt}`;
}

/** Returns the identity this instance writes its own records under, or undefined on a page no instance serves, such as one that carries a record of actuality or an extension's panel. */
export const deploymentPrincipal = (): string | undefined => pageHydration().servedSettings()?.sitePrincipal;

/** Returns what every reader holds here without presenting anything. */
export const deploymentAllowedWithoutDelegation = (): string[] => pageHydration().settings().allowedWithoutDelegation;

/** Returns the rounds of tool calls an ask starts with, which the deployment states. A page that carries a record of actuality
 *  doesn't offer an ask (`actions-bar-steps.ts`), since it has no deployment. */
export const deploymentAskToolLimit = (): number => pageHydration().settings().askToolLimit;

/** Returns the origin of the page this deployment lets embed shu, or undefined where it doesn't let one. */
export const deploymentEmbedderOrigin = (): string | undefined => pageHydration().settings().embedderOrigin;
/** The path of the page this site serves that pairs the page's key, where the deployment names one. */
export const deploymentPairingPage = (): string | undefined => pageHydration().settings().pairingPage;

/** Whether a deployment served this page, whose settings it reads. */
export const pageIsServed = (): boolean => pageHydration().servedSettings() !== undefined;

/** Whether this deployment verifies a delegation. */
export const deploymentVerifiesDelegations = (): boolean => pageHydration().settings().verifiesDelegations;

/** Returns whether shared caches keep copies of what every reader may read here. A page that carries a record of actuality isn't served, so none does. */
export const deploymentHasSharedCaches = (): boolean => pageHydration().servedSettings()?.sharedCaches === true;

/** Returns how long after the stream breaks the page opens it again. */
export const deploymentStreamReconnectMs = (): number => pageHydration().settings().streamReconnectAfterMs;

/** Returns the timeout on a request the page awaits. */
export const responseTimeoutMs = (): number => pageHydration().settings().responseTimeoutMs;
