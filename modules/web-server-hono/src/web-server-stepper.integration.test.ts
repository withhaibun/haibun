import { afterAll, describe, it, expect, vi } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { passWithDefaults, DEF_PROTO_OPTIONS, freePort, reachingFiles } from "@haibun/core/lib/test/lib.js";
import { heldTempDir, removeTempDir } from "@haibun/core/lib/test/temp-dir.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { getStepperOptionName, actionNotOK, inheritedOptionNames } from "@haibun/core/lib/domains/util.js";
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";
import EveryCallerStepper, { everyCallerMay, reachedWithoutSignInRefusal } from "./test/every-caller-stepper.js";
import WebServerStepper from "./web-server-stepper.js";
import { BASIC_AUTH_OPTION } from "@haibun/core/lib/domains/basic-auth.js";
import { inCall } from "@haibun/core/lib/domains/capability-context.js";
import { DOMAIN_LINK, DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { PAGE_ORIGINS_OPTION, reachPolicy } from "@haibun/core/lib/domains/page-reach.js";
import { ARTIFACT_POLICY } from "@haibun/core/lib/domains/run-artifact.js";
import { REFUSED_INVOCATION } from "@haibun/core/lib/rpc-wire.js";
import { servedFileRefusal } from "./pipelines/served-folder.js";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import {
	DEFAULT_PORT,
	notAnOriginRefusal,
	ORIGINS_REQUIRED,
	PAGE_ORIGINS_HOLD,
	originList,
	servedOrigins,
	statedOrigins,
	statedPageOrigins,
	WEB_SERVER_ORIGINS_OPTION,
	WEB_SERVER_PORT_OPTION,
	VISITORS_READ,
	visitorsCanRead,
} from "./domains/web-server.js";
import { PRODUCTION } from "@haibun/core/lib/domains/dev-mode.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";

/** The folder the features serve, and the options that let a step read it. */
const SERVED = heldTempDir("served-files-");
afterAll(() => removeTempDir(SERVED));
writeFileSync(join(SERVED, "hello.txt"), "Hello World");
const reaching = { options: reachingFiles({ read: [SERVED] }) };

/** A stepper whose one step keeps the origins its own call states. */
class OriginsStepper extends AStepper {
	static servedAt: readonly string[] | undefined;
	description = "Reads the origins of the instance that runs its step.";
	steps = declareSteps({
		readsOrigins: {
			description: TEST_STEP,
			gwta: "the step reads its instance's origins",
			action: () => {
				OriginsStepper.servedAt = inCall()?.step?.servedAt;
				return OK;
			},
		},
	});
}

class VerifyStepper extends AStepper {
	description = "Fetches from the web server and checks what it returns.";
	steps = declareSteps({
		fetchFrom: {
			description: TEST_STEP,
			gwta: `fetch from {url: ${DOMAIN_LINK}} includes {text: ${DOMAIN_TEXT}}`,
			action: async ({ url, text }) => {
				try {
					const res = await fetch(String(url));
					if (!res.ok) {
						return actionNotOK(`Fetch failed: ${res.status} ${res.statusText}`);
					}
					const content = await res.text();
					if (content.includes(String(text))) {
						return OK;
					}
					return actionNotOK(`Expected ${String(text)} in ${content}`);
				} catch (e) {
					return actionNotOK(String(e));
				}
			},
		},
		refusedFrom: {
			description: TEST_STEP,
			gwta: `fetch from {url: ${DOMAIN_LINK}} is refused with the read it requires as its remedy`,
			action: async ({ url }) => {
				const res = await fetch(String(url));
				const refused = servedFileRefusal(new URL(String(url)).pathname);
				const body: unknown = await res.json();
				return res.status === REFUSED_INVOCATION && JSON.stringify(body) === JSON.stringify(refused)
					? OK
					: actionNotOK(`${String(url)} returned ${res.status} ${JSON.stringify(body)}`);
			},
		},
		policyOf: {
			description: TEST_STEP,
			gwta: `fetch from {url: ${DOMAIN_LINK}} carries the policy {policy: ${DOMAIN_TEXT}}`,
			action: async ({ url, policy }) => {
				const carried = String((await fetch(String(url))).headers.get("content-security-policy"));
				return carried === String(policy) ? OK : actionNotOK(`${String(url)} carries the policy ${carried}`);
			},
		},
	});
}

/** The line of a site that serves its files to every browser. */
const SERVES_A_SITE = visitorsCanRead(VISITORS_READ.unrestricted);

describe("what an instance a run launches holds", () => {
	it("states its port, origins and secrets in its own configuration, rather than holding its launcher's", () => {
		expect(inheritedOptionNames([new WebServerStepper()])).toEqual([]);
	});
});

describe("the web server's basic auth option", () => {
	it("is the one core names, which a launched instance inherits and its launcher signs in with", () => {
		expect(getStepperOptionName(WebServerStepper, "BASIC_AUTH")).toBe(BASIC_AUTH_OPTION);
	});
});

describe("the origins a page may read from", () => {
	it("are none where the option isn't set, each an origin where it is, and the option is the one core names", () => {
		expect(getStepperOptionName(WebServerStepper, "PAGE_ORIGINS")).toBe(PAGE_ORIGINS_OPTION);
		expect(statedPageOrigins({})).toEqual([]);
		expect(statedPageOrigins({ [PAGE_ORIGINS_OPTION]: "https://tiles.example.org,http://127.0.0.1:self+10", [WEB_SERVER_PORT_OPTION]: "8401" })).toEqual([
			"https://tiles.example.org",
			"http://127.0.0.1:8411",
		]);
		// A policy's sources are separated by spaces and semicolons, so an entry that isn't an origin alone would state more than one source.
		for (const entry of ["*", "https:", "https://*.example.org", "https://example.org; script-src *", "https://example.org;script-src", "https://example.org/tiles"])
			expect(new WebServerStepper().options.PAGE_ORIGINS.parse(entry)).toEqual({ parseError: `PAGE_ORIGINS: ${notAnOriginRefusal(entry, PAGE_ORIGINS_HOLD)}` });
	});
});

describe("WebServerStepper Integration", () => {
	it("lets no test open every action to other hosts that don't sign in", async () => {
		const opened = async (options: Record<string, string>) => {
			const moduleOptions = Object.fromEntries(
				Object.entries({ PORT: String(await freePort()), ...options }).map(([name, value]) => [getStepperOptionName(WebServerStepper, name), value]),
			);
			const feature = { path: "/features/opened.feature", content: everyCallerMay(EVERY_ACTION) };
			return passWithDefaults([feature], [WebServerStepper, EveryCallerStepper, LogicStepper], { ...DEF_PROTO_OPTIONS, moduleOptions });
		};
		const everyHost = { INTERFACE: "0.0.0.0" };
		expect(JSON.stringify((await opened(everyHost)).failure)).toContain(reachedWithoutSignInRefusal("0.0.0.0"));
		expect((await opened({ ...everyHost, BASIC_AUTH: "reader:a-password" })).ok).toBe(true);
		expect((await opened({})).ok).toBe(true);
	});

	it("refuses to start in production without the origins it is reached at, stating the cause and the remedy, and starts where it names them", async () => {
		const ORIGINS = getStepperOptionName(WebServerStepper, "ORIGINS");
		vi.stubEnv("NODE_ENV", PRODUCTION);
		try {
			const unnamed = await passWithDefaults("", [WebServerStepper, LogicStepper], DEF_PROTO_OPTIONS);
			expect(unnamed.ok).toBe(false);
			expect(JSON.stringify(unnamed.failure)).toContain(JSON.stringify(ORIGINS_REQUIRED).slice(1, -1));
			const named = await passWithDefaults("", [WebServerStepper, LogicStepper], { ...DEF_PROTO_OPTIONS, moduleOptions: { [ORIGINS]: "https://example.org" } });
			expect(named.ok, JSON.stringify(named.failure)).toBe(true);
		} finally {
			vi.unstubAllEnvs();
		}
		expect(() => originList("https://example.org/a-path", DEFAULT_PORT)).toThrow(notAnOriginRefusal("https://example.org/a-path"));
		expect(originList("http://127.0.0.1:self+10,http://localhost:self", 5555), "each `self` port against the server's own").toEqual([
			"http://127.0.0.1:5565",
			"http://localhost:5555",
		]);
		expect(statedOrigins({ [WEB_SERVER_ORIGINS_OPTION]: "http://127.0.0.1:self+10", [WEB_SERVER_PORT_OPTION]: "5556" }), "as module options state them").toEqual([
			"http://127.0.0.1:5566",
		]);
		expect(statedOrigins({}), "where ORIGINS isn't set").toEqual([]);
		expect(servedOrigins({ [WEB_SERVER_ORIGINS_OPTION]: "https://one.example, https://two.example" }), "the server is reached at each origin it states").toEqual([
			"https://one.example",
			"https://two.example",
		]);
		expect(servedOrigins({ [WEB_SERVER_PORT_OPTION]: "5556" }), "and at its own local origin where it states none").toEqual([localOrigin(5556)]);
	});

	it("are what each step the instance runs reads, by which a model's turn reaches the instance's own pages", async () => {
		const origins = ["https://one.example", "http://localhost:8123"];
		const moduleOptions = { [WEB_SERVER_ORIGINS_OPTION]: origins.join(",") };
		await passWithDefaults("the step reads its instance's origins", [WebServerStepper, OriginsStepper, LogicStepper], { ...DEF_PROTO_OPTIONS, moduleOptions });
		expect(OriginsStepper.servedAt).toEqual(origins);
	});

	it("refuses a served file to a caller that doesn't hold the read it requires, stating the cause and the remedy", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/refused.feature",
			content: `
webserver is listening for "webserverstepper refuses a served file"
serve files at "/pub" from "${SERVED}"
fetch from "http://localhost:${port}/pub/hello.txt" is refused with the read it requires as its remedy
`,
		};
		const moduleOptions = { [getStepperOptionName(WebServerStepper, "PORT")]: String(port) };
		const result = await passWithDefaults([feature], [WebServerStepper, VerifyStepper, LogicStepper], { ...reaching, moduleOptions });
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
	});

	it("serves a file to a caller that holds the read, under the policy of what a page reaches, and the artifact policy where the server serves rpc calls", async () => {
		const port = await freePort();
		const hello = `http://localhost:${port}/pub/hello.txt`;
		const served = (policy: string) => ({
			path: "/features/policy.feature",
			content: `
${SERVES_A_SITE}
webserver is listening for "webserverstepper serves under the artifact policy"
serve files at "/pub" from "${SERVED}"
fetch from "${hello}" includes "Hello World"
fetch from "${hello}" carries the policy "${policy}"
`,
		});
		const moduleOptions = { [getStepperOptionName(WebServerStepper, "PORT")]: String(port) };
		const plain = await passWithDefaults([served(reachPolicy([]))], [WebServerStepper, VerifyStepper, LogicStepper], { ...reaching, moduleOptions });
		expect(plain.ok, JSON.stringify(plain.failure)).toBe(true);
		const rpc = { ...moduleOptions, [getStepperOptionName(WebServerStepper, "RPC")]: "true" };
		const sandboxed = await passWithDefaults([served([ARTIFACT_POLICY, reachPolicy([])].join(", "))], [WebServerStepper, VerifyStepper, LogicStepper], {
			...reaching,
			moduleOptions: rpc,
		});
		expect(sandboxed.ok, JSON.stringify(sandboxed.failure)).toBe(true);
	});

	it("serves files from a directory", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/test.feature",
			content: `
${SERVES_A_SITE}
webserver is listening for "webserverstepper serves files"
serve files at "/pub" from "${SERVED}"
fetch from "http://localhost:${port}/pub/hello.txt" includes "Hello World"
`,
		};

		const moduleOptions = { [getStepperOptionName(WebServerStepper, "PORT")]: String(port) };

		const result = await passWithDefaults([feature], [WebServerStepper, VerifyStepper, LogicStepper], { ...reaching, moduleOptions });
		if (!result.ok) {
			console.error(JSON.stringify(result.featureResults[0]?.stepResults, null, 2));
		}
		expect(result.ok).toBe(true);
	});
});
