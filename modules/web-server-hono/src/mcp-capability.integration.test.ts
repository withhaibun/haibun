import { describe, it, expect } from "vitest";

import { passWithDefaults, DEF_PROTO_OPTIONS, freePort, mergedAt } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { TEST_DOMAIN, declaresTestDomains, testDomainDefinitions } from "@haibun/core/lib/test/test-domains.js";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { actionNotOK, actionOKWithProducts, getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { accessBound, inCall, readingAt } from "@haibun/core/lib/domains/capability-context.js";
import { SessionAuthority } from "@haibun/core/lib/pipelines/session-authority.js";
import { AUTHORITY_KEY } from "@haibun/core/lib/domains/session-authority.js";
import { actualityClock } from "@haibun/core/lib/actuality/root.js";
import { heldAuthority } from "@haibun/core/lib/domains/session-authority.js";
import { refusal } from "@haibun/core/lib/steps/pipelines/gate.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import FakeAuthorityStepper, { DOMAIN_FAKE_HOLDER, FAKE_DELEGATOR, FakeInvoker, SIGNING_AS_ITSELF, stubVerifier } from "@haibun/core/lib/test/fake-authority.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { Access, AccessQuery, LinkRelations, NOTE_LABEL, RESOURCE_LABEL, noteDomainDefinition, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import * as z from "zod";

import McpStepper from "./mcp-stepper.js";
import WebServerStepper from "./web-server-stepper.js";
import { DOMAIN_NUMBER } from "@haibun/core/lib/domains/domains.js";
import { ACTUALITY_HEADER, delegatorSaid, REFUSED_INVOCATION, rpcRefusalSaid } from "@haibun/core/lib/rpc-wire.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { pageBound } from "@haibun/core/lib/quad-types.js";

/** Two calls in flight at once: each call that arrives waits until the other has arrived too. */
const CALLS_IN_FLIGHT = 2;
let arrived = 0;
let allArrived = Promise.withResolvers<void>();

class ProtectedStepper extends AStepper {
	description = "Steps gated by a protected and an admin capability, for tests of MCP authorization.";
	cycles = declaresTestDomains();
	steps = declareSteps({
		protectedAction: { description: TEST_STEP, exact: "protected mcp action", capability: "ProtectedStepper:invoke", action: async () => OK },
		adminAction: { description: TEST_STEP, exact: "admin mcp action", capability: "ProtectedStepper:admin", action: async () => OK },
		readsAt: {
			description: TEST_STEP,
			exact: "mcp read level",
			readsAt: Access.unrestricted,
			contract: { products: TEST_DOMAIN.readAt },
			action: async () => actionOKWithProducts({ at: readingAt() ?? "unbounded" }),
		},
		echoesItsCaller: {
			description: TEST_STEP,
			exact: "mcp call that waits for another",
			capability: "ProtectedStepper:wait",
			contract: { products: TEST_DOMAIN.echoed },
			action: async () => {
				if (++arrived === CALLS_IN_FLIGHT) allArrived.resolve();
				await allArrived.promise;
				return actionOKWithProducts({ echoed: inCall()?.principal ?? "" });
			},
		},
		verifyCallersAnsweredApart: {
			description: TEST_STEP,
			gwta: `verify mcp calls by {first: ${DOMAIN_FAKE_HOLDER}} and {second: ${DOMAIN_FAKE_HOLDER}} with one id on port {port: ${DOMAIN_NUMBER}} are each answered with their own result`,
			action: async ({ first, second, port }) => {
				arrived = 0;
				allArrived = Promise.withResolvers<void>();
				const url = `http://localhost:${port}/mcp`;
				const call = (holder: string) => rpc(url, 1, "tools/call", { name: "ProtectedStepper-echoesItsCaller", arguments: {} }, { holder, action: "ProtectedStepper:wait" });
				const answered = await Promise.all([call(first), call(second)]);
				const echoed = answered.map((result) => JSON.parse(getToolResult(result).content?.[0]?.text ?? "{}").echoed);
				if (echoed[0] !== first || echoed[1] !== second) throw new Error(`Expected ${first} and ${second} each served with their own result, got ${JSON.stringify(answered)}`);
				return OK;
			},
		},
		verifyMcpActuality: {
			description: TEST_STEP,
			gwta: `verify an mcp call on port {port: ${DOMAIN_NUMBER}} stating another actuality is refused, and one stating this one is served`,
			action: async ({ port }) => {
				const url = `http://localhost:${port}/mcp`;
				const list = (actualityId: string) =>
					fetch(url, {
						method: "POST",
						headers: { ...MCP_HEADERS, [ACTUALITY_HEADER]: actualityId },
						body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
					});
				const other = await list("another-actuality");
				if (other.status !== 400 || !(await other.text()).includes("another-actuality")) throw new Error(`Expected another actuality refused, got ${other.status}`);
				const held = await list(String(this.getWorld().runtime.actualityId));
				if (!held.ok) throw new Error(`Expected this actuality served, got ${held.status} ${await held.text()}`);
				return OK;
			},
		},
		verifyMcpReadLevel: {
			description: TEST_STEP,
			gwta: `verify mcp read signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}} on port {port: ${DOMAIN_NUMBER}} reads at {level: ${TEST_DOMAIN.accessLevel}}`,
			action: async ({ holder, action, port, level }) => {
				const toolResult = getToolResult(await callTool(String(port), "ProtectedStepper-readsAt", { holder, action }));
				const text = toolResult.content?.[0]?.text ?? "";
				if (toolResult.isError || JSON.parse(text).at !== level) throw new Error(`Expected a read at ${level}, got ${text}`);
				return OK;
			},
		},
		verifyProtectedMcpDenied: {
			description: TEST_STEP,
			gwta: `verify protected mcp tool on port {port: ${DOMAIN_NUMBER}} is denied`,
			action: async ({ port }) => {
				// A client that doesn't present authority gets an empty tool list, and is refused alike a tool that exists and one that doesn't.
				const listed = (await rpc(`http://localhost:${port}/mcp`, 2, "tools/list", {})).result as { tools?: unknown[] } | undefined;
				if (listed?.tools?.length !== 0) throw new Error(`Expected an empty tool list, got ${JSON.stringify(listed)}`);
				for (const tool of ["ProtectedStepper-protectedAction", "Nowhere-nothing"]) {
					const toolResult = getToolResult(await callTool(String(port), tool));
					const text = toolResult.content?.[0]?.type === "text" ? toolResult.content[0].text : "";
					if (!toolResult.isError || text !== rpcRefusalSaid(refusal(tool, undefined, { delegate: undefined })))
						throw new Error(`Expected ${tool} refused alike, got ${JSON.stringify(toolResult)}`);
				}
				return OK;
			},
		},
		verifySignedProtectedMcpAllowed: {
			description: TEST_STEP,
			gwta: `verify protected mcp tool signed by {holder: ${DOMAIN_FAKE_HOLDER}} on port {port: ${DOMAIN_NUMBER}} succeeds`,
			action: async ({ holder, port }) => {
				const result = await callTool(String(port), "ProtectedStepper-protectedAction", { holder, action: "ProtectedStepper:invoke" });
				const toolResult = getToolResult(result);
				if (toolResult.isError) throw new Error(`Expected signed protected tool success, got ${JSON.stringify(result)}`);
				return OK;
			},
		},
		verifySignedMcpTamperedRefused: {
			description: TEST_STEP,
			gwta: `verify protected mcp tool signed by {holder: ${DOMAIN_FAKE_HOLDER}} on port {port: ${DOMAIN_NUMBER}} is refused when its body is not the one signed`,
			action: async ({ holder, port }) => {
				const url = `http://localhost:${port}/mcp`;
				await rpc(url, 1, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "capability-client", version: "1.0" } });
				const signedBody = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "ProtectedStepper-protectedAction", arguments: {} } });
				const headers = await new FakeInvoker(holder).sign({ method: "POST", url, headers: MCP_HEADERS, body: signedBody }, "ProtectedStepper:invoke", SIGNING_AS_ITSELF);
				const sent = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "ProtectedStepper-adminAction", arguments: {} } });
				const response = await fetch(url, { method: "POST", headers, body: sent });
				const text = await response.text();
				if (response.status !== REFUSED_INVOCATION || !text.includes("the presented digest is not of this request's body"))
					throw new Error(`Expected refusal, got ${response.status} ${text}`);
				return OK;
			},
		},
		verifyAdminMcpDenied: {
			description: TEST_STEP,
			gwta: `verify admin mcp tool signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}} on port {port: ${DOMAIN_NUMBER}} is denied`,
			action: async ({ holder, action, port }) => {
				const result = await callTool(String(port), "ProtectedStepper-adminAction", { holder, action });
				const toolResult = getToolResult(result);
				if (!toolResult.isError) {
					throw new Error(`Expected admin tool denial, got ${JSON.stringify(result)}`);
				}
				const first = toolResult.content?.[0];
				if (first?.type !== "text" || !first.text?.includes("the caller isn't allowed the action ProtectedStepper:admin")) {
					throw new Error(`Expected admin capability denial, got ${JSON.stringify(result)}`);
				}
				if (!first.text.includes(delegatorSaid(FAKE_DELEGATOR))) throw new Error(`Expected the key to request the action from, got ${JSON.stringify(result)}`);
				return OK;
			},
		},
	});
}

const CIRCLE = "https://a.example/federation/actors/circle";
const OTHER = "https://a.example/federation/actors/other";
const CONFINED_DOMAIN = "mcp-confined-records";
const ConfinedRecordsSchema = z.object({ audience: z.string().optional(), ids: z.array(z.string()) });

class AudienceConfinedStepper extends AStepper {
	description = "Tests that MCP preserves the capability's audience on reads.";
	cycles = {
		getConcerns: () => ({
			domains: [
				...testDomainDefinitions,
				noteDomainDefinition,
				declareDomain({ selectors: [CONFINED_DOMAIN], schema: ConfinedRecordsSchema, description: "The audience and Note ids returned to a confined caller" }),
			],
		}),
	};
	steps = declareSteps({
		seedNotes: {
			description: TEST_STEP,
			exact: "seed mcp audience notes",
			action: async () => {
				const store = this.getWorld().shared.getStore();
				const note = (name: string, accessLevel: AccessLevel, audience?: string) =>
					mergedAt(
						store,
						{
							"@type": NOTE_LABEL,
							[LinkRelations.ATTACHMENT.rel]: referenceTo(RESOURCE_LABEL, `urn:mcp-test:${name}`),
							author: "did:example:alice",
							name,
							...(audience === undefined ? {} : { [LinkRelations.AUDIENCE.rel]: referenceTo(RESOURCE_LABEL, audience) }),
							generatedAtTime: "2026-01-01T00:00:00.000Z",
						},
						accessLevel,
					);
				await note("public-note", Access.unrestricted);
				await note("opened-note", Access.disclosed);
				await note("circle-note", Access.confidential, CIRCLE);
				await note("other-note", Access.confidential, OTHER);
				await note("private-note", Access.confidential);
				return OK;
			},
		},
		readNotes: {
			description: TEST_STEP,
			exact: "read mcp audience notes",
			readsRecordsAt: Access.confidential,
			contract: { products: CONFINED_DOMAIN },
			action: async () => {
				const found = await this.getWorld()
					.shared.getStore()
					.readRecords({ label: NOTE_LABEL, accessLevel: AccessQuery.all, bound: pageBound(20), offset: 0 });
				return actionOKWithProducts({ audience: accessBound().audience, ids: found.vertices.map((vertex) => String(vertex.name)).sort() });
			},
		},
		acceptConfined: {
			description: TEST_STEP,
			exact: "accept confined mcp authority",
			action: async (_args, step) => {
				const delegate = new SessionAuthority(actualityClock());
				const delegateWorld = { ...this.getWorld(), runtime: { ...this.getWorld().runtime, keys: { [AUTHORITY_KEY]: delegate } } };
				const fakeAuth = new FakeAuthorityStepper();
				await fakeAuth.setWorld(delegateWorld, [fakeAuth]);
				await fakeAuth.steps.acceptAuthority.action({ holder: "member", actions: [readAction(Access.confidential)] }, step);
				heldAuthority(this.getWorld().runtime, "confined test").registerVerifier(
					stubVerifier({
						verify: async (evidence) => {
							const verdict = await delegate.verifyEvidence(evidence);
							return verdict.ok ? { ...verdict, audience: CIRCLE } : verdict;
						},
					}),
				);
				return OK;
			},
		},
		verifyConfinedRead: {
			description: TEST_STEP,
			gwta: `verify confined mcp read on port {port: ${DOMAIN_NUMBER}} reads only its audience`,
			action: async ({ port }) => {
				const toolResult = getToolResult(await callTool(String(port), "AudienceConfinedStepper-readNotes", { holder: "member", action: readAction(Access.confidential) }));
				const text = toolResult.content?.[0]?.text ?? "";
				if (toolResult.isError) throw new Error(`MCP readNotes failed: ${text}`);
				const parsed = JSON.parse(text) as { audience?: string; ids?: string[] };
				if (parsed.audience !== CIRCLE) throw new Error(`Expected audience ${CIRCLE}, got ${JSON.stringify(toolResult)}`);
				if (JSON.stringify(parsed.ids) !== JSON.stringify(["circle-note", "opened-note", "public-note"]))
					throw new Error(`Expected only circle, opened, and unrestricted notes, got ${JSON.stringify(parsed)}`);
				return OK;
			},
		},
	});
}

const mcpOptions = (port: number) => ({
	...DEF_PROTO_OPTIONS,
	moduleOptions: { [getStepperOptionName(WebServerStepper, "PORT")]: String(port), [getStepperOptionName(McpStepper, "PORT")]: String(port) },
});

const signedSteppers = [WebServerStepper, McpStepper, AuthorityStepper, FakeAuthorityStepper, ProtectedStepper, LogicStepper];

describe("McpStepper capability enforcement", () => {
	it("denies a protected tool to a caller that doesn't present authority", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/mcp-capability-denied.feature",
			content: `
serve mcp tools at "/mcp"
webserver is listening for "mcp capability denied"
verify protected mcp tool on port ${port} is denied
`,
		};
		const result = await passWithDefaults([feature], [WebServerStepper, McpStepper, ProtectedStepper, LogicStepper], mcpOptions(port));
		if (!result.ok) throw new Error(JSON.stringify(result.featureResults, null, 2));
		expect(result.ok).toBe(true);
	});

	it("allows a cross-origin call only from a page at a named origin, or in development at a loopback address", async () => {
		const port = await freePort();
		const [NAMED, LOOPBACK, OTHER] = ["https://example.org", "http://localhost:6274", "https://elsewhere.example"];
		const allowed: Record<string, string | null> = {};
		class PreflightStepper extends AStepper {
			description = "Sends the MCP endpoint a preflight from a page at each of several origins.";
			steps = declareSteps({
				preflights: {
					description: TEST_STEP,
					gwta: `preflights to the mcp endpoint on port {port: ${DOMAIN_NUMBER}}`,
					action: async ({ port }) => {
						for (const origin of [NAMED, LOOPBACK, OTHER])
							allowed[origin] = (await fetch(`http://localhost:${port}/mcp`, { method: "OPTIONS", headers: { origin } })).headers.get("access-control-allow-origin");
						return OK;
					},
				},
			});
		}
		const feature = {
			path: "/features/mcp-cors.feature",
			content: `serve mcp tools at "/mcp"\nwebserver is listening for "mcp cors"\npreflights to the mcp endpoint on port ${port}\n`,
		};
		const options = mcpOptions(port);
		const result = await passWithDefaults([feature], [WebServerStepper, McpStepper, PreflightStepper, LogicStepper], {
			...options,
			moduleOptions: { ...options.moduleOptions, [getStepperOptionName(WebServerStepper, "ORIGINS")]: NAMED },
		});
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);
		expect(allowed).toEqual({ [NAMED]: NAMED, [LOOPBACK]: LOOPBACK, [OTHER]: null });
	});

	it("ends a stream held open once a capability the authority it was opened under rests on is revoked", async () => {
		const port = await freePort();
		class HeldStreamStepper extends AStepper {
			description = "Holds an MCP stream open under a grant, and reads it to its end.";
			private reader?: ReadableStreamDefaultReader<Uint8Array>;
			steps = declareSteps({
				holdsStream: {
					description: TEST_STEP,
					gwta: `mcp stream on port {port: ${DOMAIN_NUMBER}} signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}} is held open`,
					action: async ({ port, holder, action }) => {
						const url = `http://localhost:${port}/mcp`;
						const response = await fetch(url, {
							headers: await new FakeInvoker(holder).sign({ method: "GET", url, headers: { accept: "text/event-stream" } }, action, SIGNING_AS_ITSELF),
						});
						if (response.status !== 200 || !response.body) return actionNotOK(`the stream responded ${response.status}`);
						this.reader = response.body.getReader();
						return OK;
					},
				},
				streamEnds: {
					description: TEST_STEP,
					exact: "held mcp stream ends",
					action: async () => {
						if (!this.reader) return actionNotOK("an mcp stream isn't held");
						while (!(await this.reader.read()).done);
						return OK;
					},
				},
			});
		}
		const feature = {
			path: "/features/mcp-stream-lapses.feature",
			content: `
serve mcp tools at "/mcp"
webserver is listening for "mcp stream lapses"
accept authority from "agent" for "ProtectedStepper:invoke"
mcp stream on port ${port} signed by "agent" for "ProtectedStepper:invoke" is held open
withdraw authority from "agent"
held mcp stream ends
`,
		};
		const result = await passWithDefaults([feature], [...signedSteppers, HeldStreamStepper], mcpOptions(port));
		expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
	});

	it("runs a signed call under what its request presented, verified over the whole request, body included", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/mcp-capability-signed.feature",
			content: `
serve mcp tools at "/mcp"
webserver is listening for "mcp capability signed"
accept authority from "agent" for "ProtectedStepper:invoke"
verify protected mcp tool signed by "agent" on port ${port} succeeds
verify protected mcp tool signed by "agent" on port ${port} is refused when its body is not the one signed
`,
		};
		const result = await passWithDefaults([feature], [WebServerStepper, McpStepper, AuthorityStepper, FakeAuthorityStepper, ProtectedStepper, LogicStepper], mcpOptions(port));
		if (!result.ok) throw new Error(JSON.stringify(result.featureResults, null, 2));
		expect(result.ok).toBe(true);
	});

	it("bounds what a call reads by the broadest read its caller holds, as it does over every transport", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/mcp-read-ceiling.feature",
			content: `
serve mcp tools at "/mcp"
webserver is listening for "mcp read ceiling"
accept authority from "reader" for "Read:${Access.unrestricted}"
accept authority from "owner" for "Read:${Access.confidential}"
verify mcp read signed by "reader" for "Read:${Access.unrestricted}" on port ${port} reads at "unrestricted"
verify mcp read signed by "owner" for "Read:${Access.confidential}" on port ${port} reads at "confidential"
`,
		};
		const result = await passWithDefaults([feature], signedSteppers, mcpOptions(port));
		if (!result.ok) throw new Error(JSON.stringify(result.featureResults, null, 2));
		expect(result.ok).toBe(true);
	});

	it("returns each caller its own result where two callers chose one id", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/mcp-callers-apart.feature",
			content: `
serve mcp tools at "/mcp"
webserver is listening for "mcp callers apart"
accept authority from "first" for "ProtectedStepper:wait"
accept authority from "second" for "ProtectedStepper:wait"
verify mcp calls by "first" and "second" with one id on port ${port} are each answered with their own result
`,
		};
		const result = await passWithDefaults([feature], signedSteppers, mcpOptions(port));
		if (!result.ok) throw new Error(JSON.stringify(result.featureResults, null, 2));
		expect(result.ok).toBe(true);
	});

	it("refuses a call that states another actuality, and serves one that states this one", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/mcp-actuality.feature",
			content: `
serve mcp tools at "/mcp"
webserver is listening for "mcp actuality"
verify an mcp call on port ${port} stating another actuality is refused, and one stating this one is served
`,
		};
		const result = await passWithDefaults([feature], [WebServerStepper, McpStepper, ProtectedStepper, LogicStepper], mcpOptions(port));
		if (!result.ok) throw new Error(JSON.stringify(result.featureResults, null, 2));
		expect(result.ok).toBe(true);
	});

	it("keeps what a signed caller may do least-privilege: a verified action opens only the tools that take it", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/mcp-capability-least-privilege.feature",
			content: `
serve mcp tools at "/mcp"
webserver is listening for "mcp capability least privilege"
accept authority from "agent" for "ProtectedStepper:invoke"
verify protected mcp tool signed by "agent" on port ${port} succeeds
verify admin mcp tool signed by "agent" for "ProtectedStepper:invoke" on port ${port} is denied
`,
		};
		const result = await passWithDefaults([feature], [WebServerStepper, McpStepper, AuthorityStepper, FakeAuthorityStepper, ProtectedStepper, LogicStepper], mcpOptions(port));
		if (!result.ok) throw new Error(JSON.stringify(result.featureResults, null, 2));
		expect(result.ok).toBe(true);
	});

	it("confines a read tool over MCP to the audience its capability names", async () => {
		const port = await freePort();
		const feature = {
			path: "/features/mcp-audience-confined.feature",
			content: `
serve mcp tools at "/mcp"
webserver is listening for "mcp audience confined"
accept confined mcp authority
seed mcp audience notes
verify confined mcp read on port ${port} reads only its audience
`,
		};
		const result = await passWithDefaults([feature], [WebServerStepper, McpStepper, AuthorityStepper, AudienceConfinedStepper, LogicStepper], mcpOptions(port));
		if (!result.ok) throw new Error(JSON.stringify(result.featureResults, null, 2));
		expect(result.ok).toBe(true);
	});
});

/** A call signed by `holder` for `action`, where one is given; otherwise one that doesn't present authority. */
type TSigned = { holder: string; action: string };

const MCP_HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };

async function callTool(port: string, toolName: string, signed?: TSigned): Promise<Record<string, unknown>> {
	const mcpUrl = `http://localhost:${port}/mcp`;
	await rpc(mcpUrl, 1, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "capability-client", version: "1.0" } });
	return await rpc(mcpUrl, 2, "tools/call", { name: toolName, arguments: {} }, signed);
}

async function rpc(url: string, id: number, method: string, params: Record<string, unknown>, signed?: TSigned): Promise<Record<string, unknown>> {
	const body = JSON.stringify({ jsonrpc: "2.0", id, method, params });
	const headers = signed ? await new FakeInvoker(signed.holder).sign({ method: "POST", url, headers: MCP_HEADERS, body }, signed.action, SIGNING_AS_ITSELF) : MCP_HEADERS;
	let response: Response;
	try {
		response = await fetch(url, { method: "POST", headers, body });
	} catch (error) {
		const detail = error instanceof Error ? `${error.message}${error.cause ? ` | cause: ${String(error.cause)}` : ""}` : String(error);
		throw new Error(`MCP ${method} fetch failed: ${detail}`);
	}
	if (!response.ok) {
		throw new Error(`MCP ${method} failed: ${response.status} ${await response.text()}`);
	}
	return (await response.json()) as Record<string, unknown>;
}

function getToolResult(response: Record<string, unknown>): { isError?: boolean; content?: Array<{ type?: string; text?: string }> } {
	return ((response.result as Record<string, unknown> | undefined) ?? response) as { isError?: boolean; content?: Array<{ type?: string; text?: string }> };
}
