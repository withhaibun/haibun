/**
 * What a delegation names to let another party use the browser: one action for reading the page, one for acting on it,
 * and one for running `fetch` inside it, so a party given one of them can't do what the others cover.
 */
import { describe, expect, it } from "vitest";
import { lackedAction, mayCall, readAction, stepRequirements } from "@haibun/core/lib/domains/actions.js";
import { READ_FILES_ACTION, WRITE_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import type { TStepperSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import WebPlaywright from "./web-playwright-stepper.js";
import { READS_THE_PAGE, WEB_PLAYWRIGHT, WEB_PLAYWRIGHT_ACTIONS } from "./domains/actions.js";

const wp = new WebPlaywright();
/** The browser's steps by name, as a caller that names a step by its text reads them. */
const steps: TStepperSteps = wp.steps;
const step = (name: string) => {
	const def = steps[name];
	if (!def) throw Error(`${WEB_PLAYWRIGHT} doesn't have a step ${name}`);
	return stepRequirements(WEB_PLAYWRIGHT, name, def);
};

describe("what a delegation names to use the browser", () => {
	it("groups reading the page, acting on it and fetching from it, each under one action", () => {
		expect(wp.constructor.name, "the name its steps' methods begin with").toBe(WEB_PLAYWRIGHT);
		for (const name of [READS_THE_PAGE, "pageHasSettled", "inElement"]) expect(step(name).capability, name).toBe(WEB_PLAYWRIGHT_ACTIONS.read);
		for (const name of ["click", "gotoPage", "setValue", "onNewTab", "makePageCurrent", "requestsMatching"]) expect(step(name).capability, name).toBe(WEB_PLAYWRIGHT_ACTIONS.act);
		for (const name of ["restEndpointRequest", "useAuthorization", "restTokenRequest"]) expect(step(name).capability, name).toBe(WEB_PLAYWRIGHT_ACTIONS.fetch);
	});

	it("lets a party that may read the page do only that with it, and doesn't let a read of records reach it", () => {
		expect(mayCall([WEB_PLAYWRIGHT_ACTIONS.read], step("click"))).toBe(false);
		expect(mayCall([WEB_PLAYWRIGHT_ACTIONS.act], step("restEndpointRequest"))).toBe(false);
		expect(mayCall([`Read:${Access.confidential}`], step(READS_THE_PAGE)), "a snapshot of the page is the page's, not a record").toBe(false);
	});

	it("reads the page as a confidential read, since the page is the person's own", () => {
		expect(mayCall([WEB_PLAYWRIGHT_ACTIONS.read, readAction(Access.unrestricted)], step(READS_THE_PAGE)), `a caller reading at ${Access.unrestricted}`).toBe(false);
		expect(mayCall([WEB_PLAYWRIGHT_ACTIONS.read, readAction(Access.confidential)], step(READS_THE_PAGE))).toBe(true);
		expect(step("takeScreenshot").readsAt).toBe(Access.confidential);
	});

	it("doesn't let a party that acts on the page or reads it read or write a file of the host", () => {
		const held = [WEB_PLAYWRIGHT_ACTIONS.act, WEB_PLAYWRIGHT_ACTIONS.read, readAction(Access.confidential)];
		expect(lackedAction(held, step("uploadFile"))).toBe(READ_FILES_ACTION);
		expect(lackedAction(held, step("receiveDownload"))).toBe(WRITE_FILES_ACTION);
		expect(lackedAction(held, step("takeScreenshotOf"))).toBe(WRITE_FILES_ACTION);
	});
});
