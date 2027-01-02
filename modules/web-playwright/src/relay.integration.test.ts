/**
 * Tests the browser relay with a person's browser that their extension attaches and steps drive. The relay client
 * implements the extension's side. It drives a real Chromium through the chrome.* fake. It calls the relay over the
 * instance's `/rpc`, and `signedAs` signs each call as a holder of the stand-in authority. Steps click and enter text
 * in the person's tab. The relay refuses a caller that may not attach and a second extension. A step that needs the
 * browser fails while a browser isn't attached. Each refusal states the reason. The person attaches again after ending
 * an attachment. Withdrawing the extension's grant ends its attachment.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { failWithDefaults, freePort, passWithDefaults, TEST_BASE_OPTIONS } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { actionNotOK, errorDetail, getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import FakeAuthorityStepper, { FakeInvoker, SIGNING_AS_ITSELF, fakeGrant, DOMAIN_FAKE_HOLDER } from "@haibun/core/lib/test/fake-authority.js";
import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import WebServerStepper from "@haibun/web-server-hono/web-server-stepper.js";
import WebPlaywright from "./web-playwright-stepper.js";
import { NO_BROWSER_TO_DRIVE } from "./adapters/cdp-relay.js";
import { WEB_PLAYWRIGHT_ACTIONS } from "./domains/actions.js";
import { BrowserFactory } from "./adapters/browser-factory.js";
import { ChromeOverCdp } from "./relay-client/chrome.test-fake.js";
import { RelayConnection } from "./relay-client/root.js";
import { openRelayChannel } from "./relay-client/adapters/relay-channel.js";
import type { TProveRequest } from "@haibun/core/lib/transport/ports.js";
import { DOMAIN_LINK, DOMAIN_NUMBER, DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { causeSaid, REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const PAGE = `<title>attached</title><button onclick="this.textContent='pressed'">press me</button><input aria-label="note" oninput="document.getElementById('echo').textContent=this.value"><p id="echo"></p>`;

let chrome: ChromeOverCdp;
let site: Server;
let siteUrl: string;

/** Returns a signer that signs each relay call as `holder` for the action that attaching a browser requires. The signer
 *  leaves a request from `nobody` unsigned. */
const signedAs =
	(holder: string): TProveRequest =>
	(request) =>
		holder === "nobody" ? Promise.resolve(request.headers) : new FakeInvoker(holder).sign(request, WEB_PLAYWRIGHT_ACTIONS.attach, SIGNING_AS_ITSELF);

/** Implements a person's extension for the test. Its steps attach the tab the person has open, check a refused attachment,
 *  end the attachment and wait for the reason the attachment ended. */
class PersonsExtension extends AStepper {
	description = "Stands in for a person's extension. It attaches the tab the person has open to an instance's browser relay.";
	private connection?: RelayConnection;
	private ended?: Promise<string>;
	steps = declareSteps({
		attaches: {
			description: TEST_STEP,
			gwta: `the person's extension attaches their tab at {base: ${DOMAIN_LINK}}, signed by {holder: ${DOMAIN_FAKE_HOLDER}}`,
			action: async ({ base, holder }) => {
				const channel = await openRelayChannel({ base: String(base), sign: signedAs(String(holder)) });
				this.connection = new RelayConnection(channel, chrome, () => undefined);
				const ended = Promise.withResolvers<string>();
				this.connection.onclose = ended.resolve;
				this.ended = ended.promise;
				this.connection.attachTab(chrome.firstTab());
				this.connection.didInitialize();
				return OK;
			},
		},
		refused: {
			description: TEST_STEP,
			gwta: `an extension attaching at {base: ${DOMAIN_LINK}}, signed by {holder: ${DOMAIN_FAKE_HOLDER}}, is refused for {why: ${DOMAIN_TEXT}}`,
			action: async ({ base, holder, why }) => {
				try {
					await openRelayChannel({ base: String(base), sign: signedAs(String(holder)) });
					return actionNotOK("the relay accepted the attachment instead of refusing it");
				} catch (e) {
					return errorDetail(e).includes(String(why)) ? OK : actionNotOK(`the relay refused the attachment for another reason: ${errorDetail(e)}`);
				}
			},
		},
		discards: {
			description: TEST_STEP,
			gwta: `the person's browser discards tab {tabId: ${DOMAIN_NUMBER}}`,
			action: ({ tabId }) => {
				chrome.discarded.add(tabId);
				return OK;
			},
		},
		ends: {
			description: TEST_STEP,
			gwta: "the person's extension ends its attachment",
			action: () => {
				this.connection?.close("the person detached");
				return OK;
			},
		},
		toldEnded: {
			description: TEST_STEP,
			gwta: `the person's extension is told its attachment ended because {why: ${DOMAIN_TEXT}}`,
			action: async ({ why }) => {
				if (!this.ended) return actionNotOK("the extension didn't attach a tab");
				const reason = await this.ended;
				return reason.includes(String(why)) ? OK : actionNotOK(`the attachment ended because ${reason}`);
			},
		},
	});
}

const steppers = [WebServerStepper, WebPlaywright, VariablesStepper, StorageMem, AuthorityStepper, FakeAuthorityStepper, PersonsExtension, LogicStepper];
const options = (port: number) => ({
	options: TEST_BASE_OPTIONS,
	moduleOptions: {
		[getStepperOptionName(WebPlaywright, "HEADLESS")]: "true",
		[getStepperOptionName(WebServerStepper, "PORT")]: String(port),
		[getStepperOptionName(WebServerStepper, "RPC")]: "true",
		[getStepperOptionName(WebPlaywright, "BROWSER_RELAY")]: "true",
	},
});

beforeAll(async () => {
	site = createServer((_req, res) => res.writeHead(200, { "content-type": "text/html" }).end(PAGE));
	await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
	siteUrl = `http://127.0.0.1:${(site.address() as { port: number }).port}/`;
	chrome = await ChromeOverCdp.launch();
}, 60_000);

afterAll(async () => {
	await BrowserFactory.closeBrowsers();
	await chrome.close();
	await new Promise((resolve) => site.close(resolve));
});

describe("the browser relay", () => {
	it("drives the tab a person attached only while a step acts in it, reads, lists, opens and closes its tabs, refuses a caller that may not attach and a second extension, and ends the attachment when its grant is withdrawn", {
		timeout: 60_000,
	}, async () => {
		const port = await freePort();
		const base = `http://localhost:${port}`;
		const feature = [
			'webserver is listening for "relay"',
			`accept authority from "extension" for "${WEB_PLAYWRIGHT_ACTIONS.attach}"`,
			`accept authority from "reader" for "Read:${Access.unrestricted}"`,
			`accept authority from "another extension" for "${WEB_PLAYWRIGHT_ACTIONS.attach}"`,
			`an extension attaching at "${base}", signed by "nobody", is refused for "${causeSaid({ cause: REFUSAL_CAUSE.unproven })}"`,
			`an extension attaching at "${base}", signed by "reader", is refused for "doesn't hold a grant for ${WEB_PLAYWRIGHT_ACTIONS.attach}"`,
			`the person's extension attaches their tab at "${base}", signed by "extension"`,
			`an extension attaching at "${base}", signed by "another extension", is refused for "a browser is already attached"`,
			`go to the "${siteUrl}" webpage`,
			'click "press me"',
			'given web page target as page-locator:"body"',
			'variable web page target.text contains "pressed"',
			`given note as page-locator:"input[aria-label='note']"`,
			'enter "a note" into note',
			'variable web page target.text contains "a note"',
			"given relay as show the browser relay",
			'variable "relay.tabs.0.attached" is "false"',
			"given read as read the attached browser's tab relay.tabs.0.id",
			'variable "read.title" is "attached"',
			'matches read.text with "*pressed*"',
			`given opened as open "${siteUrl}" in a tab of the attached browser`,
			"given listed as list the attached browser's tabs",
			'variable "listed.tabs.1.id" exists',
			"given shown as read the attached browser's tab opened.id",
			"variable shown.text exists",
			"the person's browser discards tab opened.id",
			"given asleep as read the attached browser's tab opened.id",
			"variable asleep.unread exists",
			"not that variable asleep.text exists",
			"close the attached browser's tab opened.id",
			"the person's extension ends its attachment",
			`the person's extension attaches their tab at "${base}", signed by "extension"`,
			`go to the "${siteUrl}" webpage`,
			'variable web page target.text contains "press me"',
			'withdraw authority from "extension"',
			`the person's extension is told its attachment ended because "${fakeGrant("extension")} was revoked"`,
		].join("\n");
		const result = await passWithDefaults([{ path: "/features/relay.feature", content: feature }], steppers, options(port));
		expect(result.ok, `${result.failure?.error.message} ${JSON.stringify(result.featureResults[0]?.stepResults.filter((s) => !s.ok))}`).toBe(true);
	});

	it("refuses a step that needs the browser while a browser isn't attached and states why", { timeout: 60_000 }, async () => {
		const port = await freePort();
		const feature = ['webserver is listening for "relay-detached"', `go to the "${siteUrl}" webpage`].join("\n");
		const result = await failWithDefaults([{ path: "/features/relay-detached.feature", content: feature }], steppers, options(port));
		const failed = result.featureResults[0]?.stepResults.find((step) => !step.ok) as { in?: string; errorMessage?: string } | undefined;
		expect(failed?.in).toBe(`go to the "${siteUrl}" webpage`);
		expect(failed?.errorMessage).toMatch(NO_BROWSER_TO_DRIVE);
	});
});
