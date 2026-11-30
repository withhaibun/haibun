/** Locating an element where a step finds it, and running an action that states what it attempted where it fails. */
import type { Locator } from "playwright";
import { actionNotOK, errorDetail } from "@haibun/core/lib/domains/util.js";
import { OK, type TActionResult, type TStepValue } from "@haibun/core/lib/domains/protocol.js";
import {
	DOMAIN_PAGE_ROLE,
	DOMAIN_PAGE_TEXT,
	locateRow,
	NTH_OF,
	ROLE_NAMED,
	TARGET_EXACTLY,
	TARGET_MATCHING,
	TARGET_ORDINAL,
	type TLocatorMode,
	type TPageLocator,
} from "../domains/web-playwright.js";
import { globSource } from "@haibun/core/lib/domains/domains.js";
import { locatorOf } from "../derivations/locators.js";
import type { TPageScope } from "./browser-session.js";

/** The Playwright locator of a value, from the method a row of `PAGE_LOCATORS` names and the prefix it takes, matching the
 *  element's whole text where `exact` holds. A value that opens with a position, `first of`, `last of` or `<n> of`, locates
 *  the element at that position among those the rest locates. */
export function locateWith(scope: TPageScope, mode: TQualifiedMode, value: string, exact: boolean): Locator {
	// A page's text can open with the words of an ordinal, so a text target is the text alone.
	if (mode.method === TEXT_METHOD) return locateAll(scope, mode, value, exact);
	const { rest, pick } = positionOf(value);
	return pick(locateAll(scope, mode, rest, exact));
}

/** The methods that locate a page's text, whose value doesn't state a position, and an element by its role. */
const TEXT_METHOD = locateRow(DOMAIN_PAGE_TEXT).method;
const ROLE_METHOD = locateRow(DOMAIN_PAGE_ROLE).method;

/** A value's position among the elements the rest of it locates, as a pick of them: the first, the last or the nth counted from
 *  1 where it opens with one, and otherwise all of them. */
function positionOf(value: string): { rest: string; pick: (all: Locator) => Locator } {
	if (value.startsWith(TARGET_ORDINAL.first)) return { rest: value.slice(TARGET_ORDINAL.first.length), pick: (all) => all.first() };
	if (value.startsWith(TARGET_ORDINAL.last)) return { rest: value.slice(TARGET_ORDINAL.last.length), pick: (all) => all.last() };
	const nth = NTH_OF.exec(value);
	if (nth !== null) return { rest: value.slice(nth[0].length), pick: (all) => all.nth(Number(nth[1]) - 1) };
	return { rest: value, pick: (all) => all };
}

/** Every element a page target's value locates, by the row of `PAGE_LOCATORS` its domain selects, matching the element's whole
 *  text or name where `exact` holds or the value states `TARGET_EXACTLY`, and by a glob where it states `TARGET_MATCHING`, in a way
 *  that takes it. */
function locateAll(scope: TPageScope, mode: TQualifiedMode, value: string, exact: boolean): Locator {
	if (mode.method === ROLE_METHOD) return locateRole(scope, mode, value);
	const { argument, whole } = matchOf(mode, value, exact);
	const locate = scope[mode.method as TPageLocator["method"]].bind(scope) as (argument: string | RegExp, options?: { exact: boolean }) => Locator;
	const target = typeof argument === "string" ? `${mode.prefix}${argument}` : argument;
	return whole ? locate(target, { exact: true }) : locate(target);
}

/** Locates by an ARIA role, and by the accessible name a role target states after `ROLE_NAMED`, as `article named The dough`, of
 *  which the element's name holds the words, or which it is whole or matches as the name's own qualifier states. */
function locateRole(scope: TPageScope, mode: TQualifiedMode, value: string): Locator {
	const at = value.indexOf(ROLE_NAMED);
	const role = (at === -1 ? value : value.slice(0, at)) as Parameters<TPageScope["getByRole"]>[0];
	if (at === -1) return scope.getByRole(role);
	const { argument, whole } = matchOf(mode, value.slice(at + ROLE_NAMED.length), false);
	return scope.getByRole(role, { name: argument, exact: whole });
}

/** The way a step locates a value, with the qualifiers its row takes. */
type TQualifiedMode = Pick<TLocatorMode, "method" | "prefix" | "exactly" | "matching">;

/** What a value locates by: a glob's expression where the value states `TARGET_MATCHING`, its text matched whole where it states
 *  `TARGET_EXACTLY`, each in a way that takes it, and otherwise its text, matched whole where `exact` holds. */
function matchOf({ exactly, matching }: TQualifiedMode, value: string, exact: boolean): { argument: string | RegExp; whole: boolean } {
	if (matching && value.startsWith(TARGET_MATCHING)) return { argument: new RegExp(globSource(value.slice(TARGET_MATCHING.length))), whole: false };
	if (exactly && value.startsWith(TARGET_EXACTLY)) return { argument: value.slice(TARGET_EXACTLY.length), whole: true };
	return { argument: value, whole: exact };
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
