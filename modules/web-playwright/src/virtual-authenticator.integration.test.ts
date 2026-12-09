/**
 * A virtual authenticator a page holds signs passkeys as a hardware one does: a registration with user verification states the UP, UV and
 * attested-data flags, and once its check of the person fails, the browser refuses an assertion that requires user verification.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import { passWithDefaults, TEST_BASE_OPTIONS } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import WebPlaywright from "./web-playwright-stepper.js";
import { BrowserFactory } from "./adapters/browser-factory.js";
import { DOMAIN_PAGE_LOCATOR, USER_VERIFICATION_OUTCOME } from "./domains/web-playwright.js";

afterAll(async () => {
	await BrowserFactory.closeBrowsers();
});

const moduleOptions = { [getStepperOptionName(WebPlaywright, "STORAGE")]: "StorageMem", [getStepperOptionName(WebPlaywright, "HEADLESS")]: "true" };

/** A page whose buttons register a passkey and assert it, each requiring user verification, and show the flags byte or the refusal. */
const PAGE = `<button id="create">create</button><button id="get">get</button><script>
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const shown = (id, text) => document.body.insertAdjacentHTML("beforeend", "<p id=" + id + ">" + text + "</p>");
const flags = (data) => new Uint8Array(data)[32];
document.querySelector("#create").onclick = async () => {
	const user = { id: random(16), name: "person", displayName: "person" };
	const options = { challenge: random(32), rp: { id: "localhost", name: "localhost" }, user, pubKeyCredParams: [{ type: "public-key", alg: -7 }], authenticatorSelection: { residentKey: "required", userVerification: "required" } };
	const made = await navigator.credentials.create({ publicKey: options });
	shown("created", "flags " + flags(made.response.getAuthenticatorData()));
};
document.querySelector("#get").onclick = () =>
	navigator.credentials.get({ publicKey: { challenge: random(32), rpId: "localhost", userVerification: "required" } }).then((got) => shown("got", "flags " + flags(got.response.authenticatorData)), (err) => shown("got", err.name));
</script>`;

describe("a virtual authenticator", () => {
	it("registers a passkey with UP, UV and attested data, and its failing check of the person refuses an assertion", { timeout: 30_000 }, async () => {
		const server = createServer((_request, response) => response.setHeader("content-type", "text/html").end(PAGE));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const at = (name: string, selector: string) => `set ${name} as ${DOMAIN_PAGE_LOCATOR} to "${selector}"`;
		const content = [
			`go to the "http://localhost:${port}/" webpage`,
			`add a virtual authenticator where user verification "${USER_VERIFICATION_OUTCOME.passes}"`,
			at("create", "#create"),
			"click create",
			at("created", "#created"),
			"wait for created",
			// 0x45: user present, user verified, attested credential data.
			`variable created.text is "flags 69"`,
			`add a virtual authenticator where user verification "${USER_VERIFICATION_OUTCOME.fails}"`,
			at("get", "#get"),
			"click get",
			at("got", "#got"),
			"wait for got",
			`variable got.text is "NotAllowedError"`,
		].join("\n");
		try {
			const result = await passWithDefaults([{ path: "/features/passkey.feature", content }], [WebPlaywright, VariablesStepper, StorageMem, LogicStepper], {
				options: TEST_BASE_OPTIONS,
				moduleOptions,
			});
			expect(result.ok).toBe(true);
		} finally {
			server.close();
		}
	});
});
