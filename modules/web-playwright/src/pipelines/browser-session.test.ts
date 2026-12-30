/**
 * A feature's session with the browser, over stand-in pages: the order of the actions run on a page, and when each page
 * comes to the front.
 */
import { describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import { NamedActionSchema } from "@haibun/core/lib/domains/actions.js";
import { apartRefusal, inCall, inStep, runConfirming, runInCall } from "@haibun/core/lib/domains/capability-context.js";
import { getDefaultWorld } from "@haibun/core/lib/test/lib.js";
import type { TBrowserPages } from "../ports.js";
import { BrowserSession, PAGE_APART } from "./browser-session.js";
import { PAGE_USE, type TPageUse } from "./page-hold.js";
import { unopenedSchemeRefusal } from "./page-opening.js";

/** A stand-in page: it records each time it comes to the front, and runs the listeners a test fires on it. */
function standInPage(name: string, fronted: string[]) {
	const listeners = new Map<string, ((...args: unknown[]) => unknown)[]>();
	const page = {
		url: () => "about:blank",
		bringToFront: () => Promise.resolve(void fronted.push(name)),
		on: (event: string, listener: (...args: unknown[]) => unknown) => void listeners.set(event, [...(listeners.get(event) ?? []), listener]),
		off: () => undefined,
		waitForLoadState: () => Promise.resolve(),
	};
	const fire = (event: string, ...args: unknown[]) => Promise.all((listeners.get(event) ?? []).map((listener) => listener(...args)));
	return { page: page as unknown as Page, fire };
}

/** A session whose pages are stand-ins, one per tab, opened as a step first reaches each tab. */
function sessionOverStandIns(relayed = false) {
	const fronted: string[] = [];
	const tabs = new Map<number, ReturnType<typeof standInPage>>();
	const tab = (at: number) => {
		const held = tabs.get(at);
		if (held) return held;
		const opened = standInPage(`tab ${at}`, fronted);
		tabs.set(at, opened);
		return opened;
	};
	const pages: TBrowserPages = {
		connected: false,
		hasPage: (_featureNum, at) => tabs.has(at),
		page: (_featureNum, at) => Promise.resolve(tab(at).page),
		registerPopup: (_featureNum, at, popup) => void tabs.set(at, { page: popup, fire: () => Promise.resolve([]) }),
		isAdopted: () => false,
		context: () => undefined,
		closeContext: () => Promise.resolve(),
		disconnect: () => Promise.resolve(),
		release: () => Promise.resolve(),
	};
	const world = getDefaultWorld();
	const session = new BrowserSession({ world, openPages: () => pages, captureVideo: false, relayed: () => relayed, twin: () => undefined });
	return { session, fronted, tab, world };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("a session's actions on a page", () => {
	it("run one at a time on a page that several callers share", async () => {
		const { session } = sessionOverStandIns();
		const order: string[] = [];
		const act = (name: string) =>
			session.withPage(async () => {
				order.push(`${name} starts`);
				await tick();
				order.push(`${name} ends`);
			});
		await Promise.all([act("first"), act("second")]);
		expect(order).toEqual(["first starts", "first ends", "second starts", "second ends"]);
	});

	it("don't hold back a read of the page's address or title, which the action that has the page may wait for", async () => {
		const { session, tab } = sessionOverStandIns();
		tab(0);
		const ended = Promise.withResolvers<void>();
		const holding = session.withPage(() => ended.promise);
		expect(await session.readTab(0, (page) => page.url())).toBe("about:blank");
		ended.resolve();
		await holding;
	});

	it("don't hold back a read of the elements a page holds now, which the action that has the page may wait for", async () => {
		const { session, tab } = sessionOverStandIns();
		tab(0);
		const ended = Promise.withResolvers<void>();
		const holding = session.withPage(() => ended.promise);
		expect(await session.readNow((scope) => "url" in scope && scope.url())).toBe("about:blank");
		ended.resolve();
		await holding;
	});

	it("refuse a read during which the page became a file of the host", async () => {
		const { session } = sessionOverStandIns();
		const becomes = (page: Page) => void Object.assign(page, { url: () => "file:///srv/held.html" });
		await expect(session.withPage(becomes, PAGE_USE.read)).rejects.toThrow(unopenedSchemeRefusal("file:"));
		await expect(session.withPage(() => "an input")).rejects.toThrow(unopenedSchemeRefusal("file:"));
		await expect(session.readTab(0, (page) => page.url())).rejects.toThrow(unopenedSchemeRefusal("file:"));
	});

	it("refuse what an input states of a page that became a file of the host, and hold for an input that led there and states nothing", async () => {
		const FILE_TEXT = "the text of the file";
		const becoming = (ends: () => unknown) => {
			const { session } = sessionOverStandIns();
			return session.withPage((page) => {
				Object.assign(page, { url: () => "file:///srv/held.html" });
				return ends();
			});
		};
		const failing = () => {
			throw new Error(FILE_TEXT);
		};
		for (const ends of [() => FILE_TEXT, failing]) await expect(becoming(ends)).rejects.toThrow(unopenedSchemeRefusal("file:"));
		expect(await becoming(() => undefined)).toBeUndefined();
	});

	it("run an action nested in another at once, rather than behind it", async () => {
		const { session } = sessionOverStandIns();
		expect(await session.withPage(() => session.withPage(() => "nested ran"))).toBe("nested ran");
	});

	it("run the next action after one that failed", async () => {
		const { session } = sessionOverStandIns();
		const failed = session.withPage(() => Promise.reject(new Error("the action failed")));
		const next = session.withPage(() => "next ran");
		await expect(failed).rejects.toThrow("the action failed");
		expect(await next).toBe("next ran");
	});
});

describe("a page's use where its statement states a person confirms an action", () => {
	it("is refused for an input and an opening, whose requests don't state that action, and runs a read", async () => {
		const { session, fronted } = sessionOverStandIns();
		const confirmed = NamedActionSchema.parse("Records:delete");
		const ruled = (use: TPageUse) => runConfirming([confirmed], () => session.withPage(() => "ran", use));
		for (const use of [PAGE_USE.input, PAGE_USE.open]) await expect(ruled(use), use).rejects.toThrow(apartRefusal(PAGE_APART, [confirmed]));
		expect(fronted).toEqual([]);
		expect(await ruled(PAGE_USE.read)).toBe("ran");
	});
});

describe("the page in front (PF32)", () => {
	it("comes to the front for its first action, and stays there for the actions after it", async () => {
		const { session, fronted } = sessionOverStandIns();
		await session.withPage(() => "first");
		await session.withPage(() => "second");
		await session.withPage(() => "third");
		expect(fronted).toEqual(["tab 0"]);
	});

	it("comes back to the front where another tab took the front from it", async () => {
		const { session, fronted } = sessionOverStandIns();
		await session.withPage(() => "on the first tab");
		session.newTab();
		await session.withPage(() => "on the second tab");
		await session.withPage(() => "on the second tab again");
		session.tab = 0;
		await session.withPage(() => "back on the first tab");
		expect(fronted).toEqual(["tab 0", "tab 1", "tab 0"]);
	});

	it("comes to the front again after a popup opens, since the browser may put the popup in front", async () => {
		const { session, fronted, tab } = sessionOverStandIns();
		await session.withPage(() => "before the popup");
		await tab(0).fire("popup", standInPage("popup", fronted).page);
		session.tab = 0;
		await session.withPage(() => "after the popup");
		expect(fronted).toEqual(["tab 0", "tab 0"]);
	});

	it("comes to the front again after the relayed browser is let go, whose next connection may show another tab", async () => {
		const { session, fronted } = sessionOverStandIns(true);
		const step = { seqPath: "0.1.1", reportsAt: undefined };
		await runInCall(inStep(inCall(), step), () => session.withPage(() => "before the release"));
		await session.releaseAfter({ ...step, outermost: step.seqPath, turns: [], ends: [] });
		await runInCall(inStep(inCall(), step), () => session.withPage(() => "after the release"));
		expect(fronted).toEqual(["tab 0", "tab 0"]);
	});
});

describe("a page's console", () => {
	it("reaches actuality's log, so actuality shows what the page reported", async () => {
		const { session, tab, world } = sessionOverStandIns();
		const logged = vi.spyOn(world.eventLogger, "debugPrivate");
		await session.page();
		await tab(0).fire("console", { type: () => "warning", text: () => "the follow paused" });
		expect(logged).toHaveBeenCalledWith("[browser warning] the follow paused");
	});
});

describe("a page's uncaught errors", () => {
	it("retains a stack or the message, and excludes errors from the preceding step and feature", async () => {
		const { session, tab } = sessionOverStandIns();
		await session.page();
		session.beforeStep(true);
		const error = new Error("the page failed");
		error.stack = "Error: the page failed\n    at render (http://localhost/view.js:4:2)";
		await tab(0).fire("pageerror", error);
		expect(session.stepErrors()).toEqual([error.stack]);
		session.beforeStep(true);
		expect(session.stepErrors()).toEqual([]);
		const withoutStack = new Error("the page failed without a stack");
		withoutStack.stack = undefined;
		await tab(0).fire("pageerror", withoutStack);
		expect(session.stepErrors()).toEqual([withoutStack.message]);
		session.startFeature();
		session.beforeStep(true);
		expect(session.stepErrors()).toEqual([]);
	});
});
