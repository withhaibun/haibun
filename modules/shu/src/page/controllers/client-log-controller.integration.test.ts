// @vitest-environment jsdom
import "fake-indexeddb/auto";
/**
 * The page's diagnostic channel to actuality. A failure the page catches is reported to actuality, and in development it also
 * fails fast; a page without a run to report to doesn't report.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { reportFailure, reportToRun } from "./client-log-controller.js";
import { authorityRefusal, RefusedCall } from "@haibun/core/lib/rpc-wire.js";
import { carryAnActuality, serveThePage, openReportingPage, reportingTo, setupShuTest, type TReportedToRun, type TShuTestHandle, newPage } from "../../test/setup.js";
import { openPageAuthority } from "../authority/controllers/page-authority-controller.js";

const SOURCE = "a view";
const VIEW_UNREAD = "the view could not be read";
const READ_REFUSED = "the read was refused";

describe("the page's reports to actuality", () => {
	let t: TShuTestHandle | undefined;
	afterEach(() => {
		t?.teardown();
		serveThePage();
	});

	it("reports a caught failure to actuality, and fails fast in development", async () => {
		const reported: TReportedToRun[] = [];
		t = setupShuTest({ dispatch: reportingTo(reported) });
		await openReportingPage();
		const failure = new Error(READ_REFUSED);
		expect(() => reportFailure(SOURCE, VIEW_UNREAD, failure)).toThrow(failure);
		expect(reported).toEqual([{ level: "error", source: SOURCE, message: `${VIEW_UNREAD}: ${READ_REFUSED}` }]);
	});

	it("writes a report refused for authority that failed verification, as one revoked, to the console, and doesn't fail fast", async () => {
		const warned: unknown[][] = [];
		const warn = vi.spyOn(console, "warn").mockImplementation((...said: unknown[]) => void warned.push(said));
		t = setupShuTest({ dispatch: () => Promise.reject(new RefusedCall(authorityRefusal("the presented authority failed verification: revoked"))) });
		await openReportingPage();
		reportToRun("warn", SOURCE, "under revoked authority");
		await vi.waitFor(() => expect(warned).toHaveLength(1));
		warn.mockRestore();
		expect(String(warned[0]?.[0])).toContain("since the page's authority failed verification");
	});

	it("writes a report below the level a page reports to the page's console, and doesn't send it to actuality", async () => {
		const reported: TReportedToRun[] = [];
		const toConsole: unknown[][] = [];
		const debug = vi.spyOn(console, "debug").mockImplementation((...said: unknown[]) => void toConsole.push(said));
		t = setupShuTest({ dispatch: reportingTo(reported) });
		await openReportingPage();
		reportToRun("debug", SOURCE, "below the level a page reports");
		expect(reported, "actuality doesn't receive it").toEqual([]);
		expect(toConsole, "the page's console holds it").toHaveLength(1);
		expect(String(toConsole[0]?.[0])).toBe(`[${SOURCE}] below the level a page reports`);
		debug.mockRestore();
	});

	it("doesn't report where the page doesn't have a run to report to, or doesn't hold what reporting requires", async () => {
		const reported: TReportedToRun[] = [];
		t = setupShuTest({ dispatch: reportingTo(reported) });
		await openPageAuthority(undefined, []);
		reportToRun("warn", SOURCE, "without the report's action");
		await openReportingPage();
		carryAnActuality();
		reportToRun("warn", SOURCE, "carried");
		t.teardown();
		t = undefined;
		newPage();
		reportToRun("warn", SOURCE, "without a conduit");
		expect(reported).toEqual([]);
	});
});
