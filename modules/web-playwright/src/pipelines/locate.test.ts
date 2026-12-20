/**
 * What a step locates, over a stand-in scope: each target a step resolves is kept with its locator, and a session clears what it keeps
 * as a step starts.
 */
import { describe, expect, it } from "vitest";
import type { Locator } from "playwright";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import { DOMAIN_PAGE_LOCATOR, PAGE_LOCATORS, isDomainLocator } from "../domains/web-playwright.js";
import { BrowserSession } from "./browser-session.js";
import { locateWith, type TLocatedTarget, type TLocating } from "./locate.js";
import type { TPageScope } from "./browser-session.js";

/** A stand-in scope whose locator states the selector it was made from. */
const standInScope = { locator: (selector: string) => ({ selector }) as unknown as Locator } as unknown as TPageScope;
const LOCATOR_ROW = PAGE_LOCATORS.filter(isDomainLocator).find(({ domain }) => domain === DOMAIN_PAGE_LOCATOR);
if (LOCATOR_ROW === undefined) throw new Error(`PAGE_LOCATORS doesn't hold the row of ${DOMAIN_PAGE_LOCATOR}`);

describe("locating a target", () => {
	it("keeps each target it locates with the locator that finds it", () => {
		const kept: TLocatedTarget[] = [];
		const locating: TLocating = { targets: {}, located: (target) => void kept.push(target) };
		const locator = locateWith(standInScope, LOCATOR_ROW, "canvas.drawn", LOCATOR_ROW.exact, locating);
		expect(kept).toEqual([{ target: "canvas.drawn", locator }]);
	});

	it("is kept by the session for the line that located it, with what the line's calls locate, and cleared as the next line starts", () => {
		const session = new BrowserSession({ world: getDefaultWorld(), openPages: () => undefined as never, captureVideo: false, relayed: () => false, twin: () => undefined });
		session.beforeStep(true);
		const locator = locateWith(standInScope, LOCATOR_ROW, "canvas.drawn", LOCATOR_ROW.exact, session);
		session.beforeStep(false);
		const called = locateWith(standInScope, LOCATOR_ROW, "canvas.held", LOCATOR_ROW.exact, session);
		expect(session.stepLocated()).toEqual([
			{ target: "canvas.drawn", locator },
			{ target: "canvas.held", locator: called },
		]);
		session.beforeStep(true);
		expect(session.stepLocated()).toEqual([]);
	});
});
