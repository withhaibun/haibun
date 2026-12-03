/** Locating an element where a step finds it, and running an action that states what it attempted where it fails. */
import type { Locator } from "playwright";
import { actionNotOK, errorDetail } from "@haibun/core/lib/domains/util.js";
import { OK, type TActionResult, type TStepValue } from "@haibun/core/lib/domains/protocol.js";
import type { TPageLocator } from "../domains/web-playwright.js";
import { MATCH_BY, pageTargetOf, type TQualifiedMode, type TTargetMatch } from "../derivations/page-target.js";
import { globSource } from "@haibun/core/lib/domains/domains.js";
import { locatorOf } from "../derivations/locators.js";
import type { TPageScope } from "./browser-session.js";

/** The Playwright locator of a value, from the method a row of `PAGE_LOCATORS` names and the prefix it takes, as the target
 *  the value states (`pageTargetOf`) reads: matching the element's whole text where `exact` holds, and at the position the value
 *  states among the elements the rest of it locates. */
export function locateWith(scope: TPageScope, mode: TQualifiedMode, value: string, exact: boolean): Locator {
	const { finds, position } = pageTargetOf(mode, value, exact);
	const all = "role" in finds ? locateRole(scope, finds.role, finds.name) : locateMatch(scope, mode, finds.match);
	if (position === undefined) return all;
	return position.at === "first" ? all.first() : position.at === "last" ? all.last() : all.nth(position.index);
}

/** The argument a Playwright method locates a match by, and whether it matches the whole text or name. */
const argumentOf = ({ text, by }: TTargetMatch): { argument: string | RegExp; whole: boolean } =>
	by === MATCH_BY.glob ? { argument: new RegExp(globSource(text)), whole: false } : { argument: text, whole: by === MATCH_BY.whole };

/** Every element a match locates, by the method of the row of `PAGE_LOCATORS` its domain selects and the prefix it takes. */
function locateMatch(scope: TPageScope, mode: TQualifiedMode, match: TTargetMatch): Locator {
	const { argument, whole } = argumentOf(match);
	const locate = scope[mode.method as TPageLocator["method"]].bind(scope) as (argument: string | RegExp, options?: { exact: boolean }) => Locator;
	const target = typeof argument === "string" ? `${mode.prefix}${argument}${mode.suffix}` : argument;
	return whole ? locate(target, { exact: true }) : locate(target);
}

/** Every element of an ARIA role, by the accessible name it matches where the target states one. */
function locateRole(scope: TPageScope, role: string, name: TTargetMatch | undefined): Locator {
	const aria = role as Parameters<TPageScope["getByRole"]>[0];
	if (name === undefined) return scope.getByRole(aria);
	const { argument, whole } = argumentOf(name);
	return scope.getByRole(aria, { name: argument, exact: whole });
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
