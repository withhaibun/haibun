/**
 * HTTP requests a feature makes: a JSON payload sent as the request's body without opening a browser page, a binary
 * response saved to storage on disk with only its link held in the response's product, and a Wayfare that submits a JSON
 * generation request and fetches the resulting image. A request of a safe method is a read, so a waypoint's proof states it, and
 * the proof of an endpoint that doesn't respond is unknown, with the fetch's cause.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";

import { passWithDefaults, TEST_BASE_OPTIONS } from "@haibun/core/lib/test/lib.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import WebPlaywright from "./web-playwright-stepper.js";
import { fetchFailedStart } from "./adapters/page-fetch.js";
import { BrowserFactory } from "./adapters/browser-factory.js";
import { wayfareHeading } from "@haibun/core/lib/domains/feature-headings.js";
import { Resolver } from "@haibun/core/lib/actuality/pipelines/resolver.js";
import { VERDICT, verdictOf } from "@haibun/core/lib/domains/protocol.js";
import { QUALIFIER } from "@haibun/core/lib/domains/qualifiers.js";
import { OBSCURED_VALUE } from "@haibun/core/lib/steps/domains/secrets.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import { AUTHORIZATION_SCHEMES } from "./domains/web-playwright.js";
import { authorization } from "./pipelines/rest.js";

const PNG_ONE_PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==", "base64");
const PDF_SAMPLE = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n", "utf-8");

afterAll(async () => {
	await BrowserFactory.closeBrowsers();
});

const moduleOptions = { [getStepperOptionName(WebPlaywright, "HEADLESS")]: "true" };

describe("HTTP requests without a browser", () => {
	it("sends a JSON payload as the request's body without opening a browser page", { timeout: 20_000 }, async () => {
		const server = createServer((request, response) => {
			const chunks: Buffer[] = [];
			request.on("data", (chunk: Buffer) => chunks.push(chunk));
			request.on("end", () => {
				response.setHeader("content-type", "application/json");
				response.end(JSON.stringify({ method: request.method, type: request.headers["content-type"], body: Buffer.concat(chunks).toString("utf-8") }));
			});
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const lines = [
			`given response as make an HTTP POST to "http://127.0.0.1:${port}/echo" with {"name": "Ada"}`,
			"variable response.status is 200",
			'variable response.json.method is "POST"',
			'variable response.json.type is "application/json"',
			'variable response.json.body is "{\\"name\\":\\"Ada\\"}"',
		];
		try {
			const result = await passWithDefaults([{ path: "/features/request.feature", content: lines.join("\n") }], [WebPlaywright, VariablesStepper, StorageMem, LogicStepper], {
				options: TEST_BASE_OPTIONS,
				moduleOptions,
			});
			expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
		} finally {
			server.close();
		}
	});

	it("saves binary image and document responses to storage and keeps only their links in the responses", { timeout: 20_000 }, async () => {
		const server = createServer((request, response) => {
			if (request.url?.startsWith("/prompt") && request.method === "POST") {
				const chunks: Buffer[] = [];
				request.on("data", (chunk: Buffer) => chunks.push(chunk));
				request.on("end", () => {
					const body = JSON.parse(Buffer.concat(chunks).toString("utf-8")) as { prompt?: Record<string, unknown> };
					response.setHeader("content-type", "application/json");
					response.end(JSON.stringify({ prompt_id: "job-42", nodes: Object.keys(body.prompt ?? {}).length }));
				});
				return;
			}
			if (request.url?.startsWith("/view")) {
				response.setHeader("content-type", "image/png");
				response.end(PNG_ONE_PIXEL);
				return;
			}
			if (request.url?.startsWith("/manual.pdf")) {
				response.setHeader("content-type", "application/pdf");
				response.end(PDF_SAMPLE);
				return;
			}
			response.statusCode = 404;
			response.end("not found");
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const lines = [
			wayfareHeading("Generate workflow image"),
			`given prompt response as make an HTTP POST to "http://127.0.0.1:${port}/prompt" with {"prompt": {"3": {"class_type": "KSampler", "inputs": {"seed": 7}}, "9": {"class_type": "SaveImage", "inputs": {"filename_prefix": "out"}}}}`,
			"variable prompt response.status is 200",
			'variable prompt response.json.prompt_id is "job-42"',
			`given image response as accept "image/png" using HTTP GET to "http://127.0.0.1:${port}/view?filename=out.png" as "saved-image.png"`,
			"variable image response.status is 200",
			"given generated image url as image response.contentUrl",
			"waypoint Workflow image is generated with variable image response.contentUrl exists",
			"",
			"ensure Workflow image is generated",
			'variable image response.encodingFormat is "image/png"',
			'variable image response.text is ""',
			`given pdf response as make an HTTP GET to "http://127.0.0.1:${port}/manual.pdf"`,
			"variable pdf response.status is 200",
			'variable pdf response.encodingFormat is "application/pdf"',
			"variable pdf response.contentUrl exists",
			'variable pdf response.text is ""',
		];
		try {
			const result = await passWithDefaults(
				[{ path: "/features/binary-links.feature", content: lines.join("\n") }],
				[WebPlaywright, VariablesStepper, StorageMem, LogicStepper, WayfareStepper],
				{ options: TEST_BASE_OPTIONS, moduleOptions },
			);
			expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
		} finally {
			server.close();
		}
	});

	it("sends a bearer token with each request of the statement `bearing` wraps and with no request after it, and states the token obscured", { timeout: 20_000 }, async () => {
		const sent: Array<{ path: string | undefined; authorization: string | undefined }> = [];
		const server = createServer((request, response) => {
			sent.push({ path: request.url, authorization: request.headers.authorization });
			response.setHeader("content-type", "application/json");
			response.end("{}");
		});
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const token = "a-token-of-one-service";
		const lines = [
			`given first as ${QUALIFIER.bearing.phrase} "${token}", make an HTTP GET to "http://127.0.0.1:${port}/with"`,
			"variable first.status is 200",
			`given second as make an HTTP POST to "http://127.0.0.1:${port}/without" with {"name": "Ada"}`,
		];
		try {
			const result = await passWithDefaults(
				[{ path: "/features/bearing.feature", content: lines.join("\n") }],
				[WebPlaywright, VariablesStepper, StorageMem, LogicStepper, Haibun],
				{ options: TEST_BASE_OPTIONS, moduleOptions },
			);
			expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
			expect(sent).toEqual([
				{ path: "/with", authorization: authorization(AUTHORIZATION_SCHEMES.bearer, token) },
				{ path: "/without", authorization: undefined },
			]);
			const recorded = JSON.stringify(result.featureResults);
			expect(recorded).toContain(OBSCURED_VALUE);
			expect(recorded).not.toContain(token);
		} finally {
			server.close();
		}
	});

	it("reads with a safe method, and leaves a method that changes to the request step", { timeout: 20_000 }, async () => {
		const result = await passWithDefaults([{ path: "/features/none.feature", content: "" }], [WebPlaywright, VariablesStepper, StorageMem, LogicStepper], {
			options: TEST_BASE_OPTIONS,
			moduleOptions,
		});
		const resolver = new Resolver(result.world.runtime.steppers ?? [], []);
		const actionOf = (method: string) => resolver.findSingleStepAction(`make an HTTP ${method} to "http://127.0.0.1/"`).actionName;
		expect(["GET", "HEAD", "DELETE", "POST"].map(actionOf)).toEqual(["readEndpoint", "readEndpoint", "restEndpointRequest", "restEndpointRequest"]);
	});

	it("proves a waypoint of an endpoint that doesn't respond as unknown, with the fetch's cause", { timeout: 40_000 }, async () => {
		const server = createServer();
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		await new Promise<void>((resolve) => server.close(() => resolve()));
		const endpoint = `http://127.0.0.1:${port}/`;
		const feature = [wayfareHeading("The endpoint responds"), `waypoint the endpoint responds with make an HTTP GET to "${endpoint}"`, "ensure the endpoint responds"].join("\n");
		const result = await passWithDefaults([{ path: "/features/answers.feature", content: feature }], [WebPlaywright, VariablesStepper, StorageMem, LogicStepper, WayfareStepper], {
			options: TEST_BASE_OPTIONS,
			moduleOptions,
		});
		const failed = result.featureResults[0]?.stepResults.find((step) => !step.ok);
		if (failed === undefined) throw new Error("no step of the feature failed");
		expect({ verdict: verdictOf(failed), ...failed }).toMatchObject({
			verdict: VERDICT.unknown,
			untested: true,
			errorMessage: expect.stringContaining(fetchFailedStart("GET", endpoint)),
		});
	});
});
