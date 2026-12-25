// @vitest-environment jsdom
/** The browser's address under jsdom, whose window keeps a history as a browser does: a write adds or replaces an entry, and each arrival is reported once. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { browserAddress, ownOrigin } from "./browser-address.js";

/** Resolves once the browser has raised `event`. */
const raised = (event: string): Promise<unknown> => new Promise((resolve) => window.addEventListener(event, resolve, { once: true }));

describe("the browser's address", () => {
	const stops: Array<() => void> = [];
	afterEach(() => {
		for (const stop of stops.splice(0)) stop();
		vi.restoreAllMocks();
	});
	const followed = () => {
		const address = browserAddress(window);
		const arrivals: string[] = [];
		stops.push(address.onArrival(() => arrivals.push(address.at().hash)));
		return { address, arrivals };
	};

	it("adds an entry for a push and rewrites the entry for a replacement, without an arrival", () => {
		const { address, arrivals } = followed();
		const opened = window.history.length;
		address.push("#?q=door", null);
		expect([window.history.length, address.at().hash]).toEqual([opened + 1, "#?q=door"]);
		address.replace("#?q=note");
		expect([window.history.length, address.at().hash]).toEqual([opened + 1, "#?q=note"]);
		expect(arrivals).toEqual([]);
	});

	it("holds what the page gives an entry through a change of its address, and returns it on Back", async () => {
		const { address, arrivals } = followed();
		address.hold({ row: 4 });
		address.replace("#?q=door");
		expect(address.held()).toEqual({ row: 4 });
		address.push("#?q=door", { row: 0 });
		expect(address.held()).toEqual({ row: 0 });
		const popped = raised("popstate");
		window.history.back();
		await popped;
		expect([address.held(), arrivals]).toEqual([{ row: 4 }, ["#?q=door"]]);
	});

	it("reports Back between two hashes once, which raises popstate and hashchange", async () => {
		const { address, arrivals } = followed();
		address.push("#?q=door", null);
		address.push("#?q=note", null);
		const both = Promise.all([raised("popstate"), raised("hashchange")]);
		window.history.back();
		await both;
		expect(arrivals).toEqual(["#?q=door"]);
	});

	it("reports an arrival by either event alone: an entry of another path raises popstate, and a browser may raise hashchange for an edited hash", () => {
		const { arrivals } = followed();
		for (const [hash, event] of [
			["#?q=popped", new PopStateEvent("popstate")],
			["#?q=edited", new HashChangeEvent("hashchange")],
		] as const) {
			window.history.replaceState(null, "", hash);
			window.dispatchEvent(event);
		}
		expect(arrivals).toEqual(["#?q=popped", "#?q=edited"]);
	});

	it("doesn't report after its follower stops", () => {
		const { arrivals } = followed();
		stops.splice(0).forEach((stop) => stop());
		window.history.replaceState(null, "", "#?q=later");
		window.dispatchEvent(new PopStateEvent("popstate"));
		expect(arrivals).toEqual([]);
	});

	it("reports that the page leaves by either event a browser raises, until its follower stops", () => {
		const { address } = followed();
		const left: string[] = [];
		const stop = address.onLeave(() => left.push("left"));
		const leaving = () => ["beforeunload", "pagehide"].forEach((event) => window.dispatchEvent(new Event(event)));
		leaving();
		stop();
		leaving();
		expect(left).toEqual(["left", "left"]);
	});

	it("leaves the address as it arrived where the browser refuses to write it, as for a report opened from a file, and passes on another failure", () => {
		const { address, arrivals } = followed();
		const before = address.at().href;
		const push = vi.spyOn(window.history, "pushState").mockImplementation(() => {
			throw new DOMException("the document's address can't be rewritten", "SecurityError");
		});
		address.push("#?q=file", null);
		expect([address.at().href, arrivals]).toEqual([before, []]);
		push.mockImplementation(() => {
			throw new DOMException("the state can't be cloned", "DataCloneError");
		});
		expect(() => address.push("#?q=file", null)).toThrow("cloned");
	});

	it("states the origin of the document it runs in", () => {
		expect(ownOrigin()).toBe(window.location.origin);
	});
});
