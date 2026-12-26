/** The browser pages port: the property readers of the locator domains and of `browser-page` read the live page through
 * it, so a comparison of an element's text is checked at the page and only the verdict and the byte length cross to
 * Node. Every read runs inside the session's scope, so a statement the `in {container}, {what}` combinator scopes finds
 * its elements within the container, an iframe included. */
import { composedText, readText } from "./composed-text.js";
import { locateWith } from "./locate.js";
import { titleOf } from "./page-faults.js";
import { PAGE_USE, type TPageUse } from "./page-hold.js";
import type { Locator } from "playwright";
import { globSource } from "@haibun/core/lib/domains/domains.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { ELEMENT_STATES, type TBrowserPages, type TLocatorMode } from "../domains/web-playwright.js";
import type { BrowserSession, TPageScope } from "./browser-session.js";

/** The Playwright error a wait ends with once its bound passes without the element. */
const TIMEOUT_ERROR = "TimeoutError";

/** Returns whether the error is a wait that reached its bound, which reads of absent elements treat as an absent element. */
export const timedOut = (error: unknown): boolean => error instanceof Error && error.name === TIMEOUT_ERROR;

/** Builds the port the web stepper publishes on the world's runtime as each feature starts. */
export function browserPages(session: BrowserSession, world: TWorld): TBrowserPages {
	const { featureNum } = world.tag;
	/** The locator of the target, found the way the domain's row of `PAGE_LOCATORS` locates. */
	const locate = (scope: TPageScope, mode: TLocatorMode, target: string): Locator => locateWith(scope, mode, target, mode.exact, session);
	/** Reads the first element the target locates, or undefined where the element doesn't arrive by the session's timeout. */
	const atFirst = async <T>(mode: TLocatorMode, target: string, read: (first: Locator) => Promise<T>, use: TPageUse = PAGE_USE.read): Promise<T | undefined> => {
		try {
			return await session.withScope((scope) => read(locate(scope, mode, target).first()), use);
		} catch (error) {
			if (timedOut(error)) return undefined;
			throw error;
		}
	};
	return {
		matches: (mode, target) => session.withScope(async (scope) => await locate(scope, mode, target).count(), PAGE_USE.read),
		isVisible: (mode, target) => session.withScope(async (scope) => await locate(scope, mode, target).first().isVisible(), PAGE_USE.read),
		// A state reads the elements there now, without waiting for one to arrive, so a read of an absent element is false at once.
		holdsState: (mode, target, state) => session.withScope(async (scope) => await locate(scope, mode, target).evaluateAll(ELEMENT_STATES[state]), PAGE_USE.read),
		textOf: (mode, target) => atFirst(mode, target, readText),
		// The page's own scripts can read the text the comparison is with, so it is an input and not a read.
		checkText: (mode, target, operator, expected) => {
			const stated = { operator, expected: operator === "matches" ? globSource(expected) : expected };
			return atFirst(mode, target, (first) => first.evaluate(composedText, stated), PAGE_USE.input);
		},
		valueOf: (mode, target) =>
			atFirst(mode, target, (first) =>
				first.evaluate((element) => ("value" in element && typeof (element as HTMLInputElement).value === "string" ? (element as HTMLInputElement).value : undefined)),
			),
		attributeOf: async (mode, target, name) => (await atFirst(mode, target, (first) => first.getAttribute(name))) ?? undefined,
		uri: (tab) => session.readTab(tab, (page) => page.url()),
		title: (tab) => session.readTab(tab, titleOf),
		cookie: async (_tab, name) => {
			const cookies = await session.pages?.context(featureNum)?.cookies();
			return cookies?.find((cookie) => cookie.name === name)?.value;
		},
		query: async (tab, name) => {
			const uri = await session.readTab(tab, (page) => page.url());
			return uri === undefined ? undefined : (new URL(uri).searchParams.get(name) ?? undefined);
		},
	};
}
