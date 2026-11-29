/** Locating an element where a step finds it, and running an action that states what it attempted where it fails. */
import type { Locator } from "playwright";
import { actionNotOK, errorDetail } from "@haibun/core/lib/domains/util.js";
import { OK, type TActionResult, type TStepValue } from "@haibun/core/lib/domains/protocol.js";
import { NTH_OF, ROLE_NAMED, TARGET_EXACTLY, TARGET_ORDINAL, type TLocatorMode, type TPageLocator } from "../domains/web-playwright.js";
import { locatorOf } from "../derivations/locators.js";
import type { TPageScope } from "./browser-session.js";

/** The Playwright locator of a value, from the method a row of `PAGE_LOCATORS` names and the prefix it takes, matching the
 *  element's whole text where `exact` holds. A value that opens with a position, `first of`, `last of` or `<n> of`, locates
 *  the element at that position among those the rest locates. */
export function locateWith(scope: TPageScope, mode: Pick<TLocatorMode, "method" | "prefix" | "exactly">, value: string, exact: boolean): Locator {
	// A page's text can open with the words of an ordinal, so a text target is the text alone.
	if (mode.method === TEXT_METHOD) return locateAll(scope, mode, value, exact);
	if (value.startsWith(TARGET_ORDINAL.first)) return locateAll(scope, mode, value.slice(TARGET_ORDINAL.first.length), exact).first();
	if (value.startsWith(TARGET_ORDINAL.last)) return locateAll(scope, mode, value.slice(TARGET_ORDINAL.last.length), exact).last();
	const nth = NTH_OF.exec(value);
	if (nth !== null) return locateAll(scope, mode, value.slice(nth[0].length), exact).nth(Number(nth[1]) - 1);
	return locateAll(scope, mode, value, exact);
}

/** The method that locates a page's text, whose value doesn't state a position. */
const TEXT_METHOD = "getByText";

/** Every element a page target's value locates, by the row of `PAGE_LOCATORS` its domain selects, matching the element's whole
 *  text or name where `exact` holds or the value states `TARGET_EXACTLY` in a way that takes it. */
function locateAll(scope: TPageScope, { method, prefix, exactly }: Pick<TLocatorMode, "method" | "prefix" | "exactly">, value: string, exact: boolean): Locator {
	if (method === "getByRole") return locateRole(scope, value);
	const stated = exactly && value.startsWith(TARGET_EXACTLY);
	const argument = `${prefix}${stated ? value.slice(TARGET_EXACTLY.length) : value}`;
	const locate = scope[method as TPageLocator["method"]].bind(scope) as (argument: string, options?: { exact: boolean }) => Locator;
	return exact || stated ? locate(argument, { exact: true }) : locate(argument);
}

/** Locates by an ARIA role, and by the accessible name a role target states after `ROLE_NAMED`, as `article named The dough`, of
 *  which the element's name holds the words, or which it is whole where the name opens with `TARGET_EXACTLY`. */
function locateRole(scope: TPageScope, value: string): Locator {
	const at = value.indexOf(ROLE_NAMED);
	const role = (at === -1 ? value : value.slice(0, at)) as Parameters<TPageScope["getByRole"]>[0];
	if (at === -1) return scope.getByRole(role);
	const name = value.slice(at + ROLE_NAMED.length);
	return name.startsWith(TARGET_EXACTLY) ? scope.getByRole(role, { name: name.slice(TARGET_EXACTLY.length), exact: true }) : scope.getByRole(role, { name });
}

/** The Playwright locator of a page target, from the row of `PAGE_LOCATORS` its domain selects. */
export function locateByDomain(scope: TPageScope, target: TStepValue): Locator {
	const row = locatorOf(target);
	return locateWith(scope, row, String(target.value), row.exact);
}

/** Runs an action on the page, and where it throws, states what it attempted before the browser's reason, as `Did not
 *  click "Knock": …`, so a reader of the failure sees the action and the reason together. An action that returns its own
 *  result returns with it. */
export async function attempted(what: string, act: () => Promise<TActionResult | void>): Promise<TActionResult> {
	try {
		const result = await act();
		return result === undefined ? OK : result;
	} catch (e) {
		return actionNotOK(`Did not ${what}: ${errorDetail(e)}`);
	}
}
