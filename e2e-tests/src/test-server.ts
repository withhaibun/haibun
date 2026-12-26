import { READS_NOTHING_ITSELF } from "@haibun/core/lib/domains/actions.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import nodeFS, { appendFileSync, rmSync, writeFileSync, readFileSync } from "fs";
import { packageLocation } from "@haibun/core/lib/adapters/workspace-lib.js";
import { createRequire } from "module";
import { HANDSHAKE_TIMEOUT_MS, handshakeAt } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import { endpointFetch } from "@haibun/core/lib/transport/adapters/endpoint-fetch.js";
import type { Context } from "@haibun/web-server-hono/defs.js";
import { setCookie } from "@haibun/web-server-hono/cookie.js";

import { actionNotOK, actionOK, actionOKWithProducts, getFromRuntime } from "@haibun/core/lib/domains/util.js";
import { createEnumDomainDefinition, DOMAIN_BEARER_TOKEN, DOMAIN_LINK, DOMAIN_STEP_METHOD, DOMAIN_ROUTE, DOMAIN_TEXT } from "@haibun/core/lib/domains/domains.js";
import { DOMAIN_STEP_SUMMARIES, SHOW_STEPS_ACTION, SHOW_STEPS_METHOD, readStepSummaries, type TStepSummaries } from "@haibun/core/lib/step-discovery.js";
import { JsonObjectSchema } from "@haibun/core/lib/domains/json-text.js";
import type { IStepperCycles } from "@haibun/core/lib/astepper.js";
import { OK, RECORDED_STATUS, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { WEBSERVER } from "@haibun/web-server-hono/domains/web-server.js";
import { REFUSAL_META } from "@haibun/web-server-hono/pipelines/mcp.js";
import type { TRequestHandler, IWebServer } from "@haibun/web-server-hono/defs.js";
import { restRoutes } from "./rest.js";
import { createDynamicAuthMiddleware, authSchemes, type TSchemeType, type AuthSchemeLogout } from "./authSchemes.js";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { FakeInvoker, DOMAIN_FAKE_HOLDER, SIGNING_AS_ITSELF } from "@haibun/core/lib/test/fake-authority.js";
import { TEST_DOMAIN, testDomainDefinitions } from "@haibun/core/lib/test/test-domains.js";
import { refusedResult, REFUSED_CALL_STATUS, RpcRefusalSchema, StructuredRefusalSchema } from "@haibun/core/lib/rpc-wire.js";
import { unserved } from "@haibun/core/lib/transport/pipelines/remote-host.js";
import { z } from "zod";
import { holds, parameter, PRODUCTS, RELATION_NAMESPACE, type TRelation } from "@haibun/core/lib/steps/domains/contract.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { DOMAIN_JSON, DOMAIN_JSON_OBJECT, DOMAIN_STATEMENT } from "@haibun/core/lib/domains/domains.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { AccessQuery, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { SEQ_PATH_FIELD, calledOf, actualityFeatureOf, formatRecordName } from "@haibun/core/lib/seq-path.js";
import { equalTo, readUpTo, recordOf } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { runRegistry } from "@haibun/core/lib/step-registry.js";
import { nextSeqPath, proveStep, stepperContext } from "@haibun/core/lib/step-dispatch.js";
import { streamContext, streamOver } from "@haibun/core/lib/step-stream-context.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";

/** The times a step's record states once the step ended. */
const EndedSchema = z.object({ generatedAtTime: z.string(), endedAtTime: z.string() });

/** The QR code page's drawing library, from the installed `qrcanvas` package, so the page doesn't reach a CDN. */
const QRCANVAS_SCRIPT = createRequire(import.meta.url).resolve("qrcanvas/lib/qrcanvas.min.js");

/** The holder that signs a call and the action that the call invokes. `post` sends the call unsigned when the signer is undefined. */
type TSigner = { holder: string; action: string } | undefined;

/** Builds an RPC message that calls `method` with empty params. The message carries the actuality id that a handshake with the origin of `url` returns. */
const rpcCall = async (url: string, id: string, method: string, params: Record<string, unknown> = {}) => ({
	id,
	method,
	params,
	actualityId: (await handshakeAt(new URL(url).origin, endpointFetch(url, CALLED_HOST), HANDSHAKE_TIMEOUT_MS)).actualityId,
});

/** What names the host a test step calls, as a refusal of a connection to another host states it. */
const CALLED_HOST = "the address a test step calls";

/** Posts a JSON-RPC message to `url`. FakeInvoker signs the request when `signer` is defined. */
async function post(url: string, message: Record<string, unknown>, signer: TSigner): Promise<Response> {
	const body = JSON.stringify({ jsonrpc: "2.0", ...message });
	const headers = { "content-type": MEDIA_TYPE.json, accept: `${MEDIA_TYPE.json}, ${MEDIA_TYPE.eventStream}` };
	return endpointFetch(url, CALLED_HOST)(url, {
		method: "POST",
		headers: signer ? await new FakeInvoker(signer.holder).sign({ method: "POST", url, headers, body }, signer.action, SIGNING_AS_ITSELF) : headers,
		body,
	});
}

async function mcpRpc(url: string, id: number, method: string, params: Record<string, unknown>, signer?: TSigner): Promise<Record<string, unknown>> {
	const response = await post(url, { id, method, params }, signer);
	if (!response.ok) throw new Error(`MCP ${method} failed: ${response.status} ${await response.text()}`);
	return (await response.json()) as Record<string, unknown>;
}

type TMcpResult = { isError?: boolean; content?: Array<{ type?: string; text?: string }>; _meta?: Record<string, unknown> };
function mcpToolResult(response: Record<string, unknown>): TMcpResult {
	return ((response.result as Record<string, unknown> | undefined) ?? response) as TMcpResult;
}

async function mcpListTools(url: string): Promise<Array<{ name?: string }>> {
	await mcpRpc(url, 1, "initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "haibun-e2e-client", version: "1.0" } });
	const response = await mcpRpc(url, 2, "tools/list", {});
	return (response.result as { tools?: Array<{ name?: string }> } | undefined)?.tools ?? [];
}

/** Calls show steps over MCP, signed by `holder` for SHOW_STEPS_ACTION. Returns the summaries of the steps in the response that `holder` may call. */
async function mcpShownSteps(url: string, holder: string): Promise<TStepSummaries> {
	const response = await mcpRpc(url, 3, "tools/call", { name: SHOW_STEPS_METHOD, arguments: {} }, { holder, action: SHOW_STEPS_ACTION });
	const returned = mcpText(response);
	if (!returned) throw new Error(`${SHOW_STEPS_METHOD} didn't return text: ${JSON.stringify(response)}`);
	const shown = readStepSummaries(JSON.parse(returned));
	return { ...shown, steps: shown.steps.filter((step) => step.callable) };
}

async function mcpCallTool(url: string, toolName: string, signer?: TSigner): Promise<Record<string, unknown>> {
	await mcpListTools(url);
	return await mcpRpc(url, 4, "tools/call", { name: toolName, arguments: {} }, signer);
}

/** Returns the text of the first content item in a tool call response. Returns an empty string when that item isn't text. */
const mcpText = (response: Record<string, unknown>): string => {
	const content = mcpToolResult(response).content?.[0];
	return content?.type === "text" ? (content.text ?? "") : "";
};

/** The signer a line states: its holder and the action it signs for, or none where the line states neither. */
const signerOf = (holder: string | undefined, action: string | undefined): TSigner => (holder === undefined || action === undefined ? undefined : { holder, action });

/** A route the test server starts by its name. */
const DOMAIN_TEST_ROUTE = "test-route";
const TEST_ROUTES = [
	"tally",
	"upload",
	"download",
	"qrcanvas",
	"create auth token",
	"check auth",
	"auth login",
	"auth logout",
	"auth resources",
	"auth resource get",
	"auth resource delete",
] as const;
type TTestRoute = (typeof TEST_ROUTES)[number];
declare module "@haibun/core/lib/domains.js" {
	interface DomainTypes {
		[DOMAIN_TEST_ROUTE]: TTestRoute;
		[DOMAIN_PACKAGE_SOURCE]: string;
	}
}

/** An authentication scheme the test server applies to its protected routes. */
const DOMAIN_AUTH_SCHEME = "test-auth-scheme";

/** A source of a package of this repository, by the package's path of it. */
const DOMAIN_PACKAGE_SOURCE = "test-package-source";

/** A node a line names, and a node placed under it. */
const DOMAIN_NODE = "test-node";
const DOMAIN_PLACED_NODE = "test-placed-node";
/** A node placed under another, directly or through nodes between them. */
const BELOW_PREDICATE = `<${RELATION_NAMESPACE}below>`;
const BELOW: TRelation = {
	name: "below",
	phrase: "{a} is below {b}",
	rules: `{ (?a ?b) ${BELOW_PREDICATE} true . (?b ?c) ${BELOW_PREDICATE} true } => { (?a ?c) ${BELOW_PREDICATE} true } .`,
};

const cycles = (ts: TestServer): IStepperCycles => ({
	getConcerns: () => ({
		domains: [
			...testDomainDefinitions,
			createEnumDomainDefinition({
				name: DOMAIN_AUTH_SCHEME,
				values: Object.keys(authSchemes),
				description: "An authentication scheme the test server applies to its protected routes",
			}),
			createEnumDomainDefinition({ name: DOMAIN_TEST_ROUTE, values: [...TEST_ROUTES], description: "A route the test server starts by its name" }),
			declareDomain({
				selectors: [DOMAIN_PACKAGE_SOURCE],
				schema: z.string(),
				description: "A source of a package, such as @haibun/e2e-tests/once-pages/page/view.ts",
				written: true,
			}),
			declareDomain({ selectors: [DOMAIN_NODE], schema: z.string(), description: "A node a line names", written: true }),
			declareDomain({ selectors: [DOMAIN_PLACED_NODE], schema: z.object({ id: z.string() }), description: "A node placed under another" }),
		],
		relations: [BELOW],
	}),
	startFeature: () => {
		ts.tallied = 0;
		ts.resources = [
			{ id: 1, name: "Ignore 1" },
			{ id: 2, name: "Include 2" },
			{ id: 3, name: "Include 3" },
		];
		ts.currentAuthScheme = undefined;
		ts.authSchemeHandler = undefined;
	},
	endFeature: () => {
		for (const [file, contents] of ts.appended) writeFileSync(file, contents);
		ts.appended.clear();
		return Promise.resolve();
	},
});

/** The records of the actuality's steps that called `called`, as `Stepper.action`. */
const recordsCalling = async (world: TWorld, called: string) =>
	readUpTo(world.shared.getStore(), { accessLevel: AccessQuery.all, label: SEQ_PATH_LABEL, filters: equalTo({ [SEQ_PATH_FIELD.called]: called }) }, MAX_PAGE_ROWS);

/** The record of the step at `path` in the actuality's feature. */
const recordAt = async (world: TWorld, path: number[]) =>
	recordOf(world.shared.getStore(), SEQ_PATH_LABEL, formatRecordName({ actuality: actualityFeatureOf(world.tag), path }), AccessQuery.all);

class TestServer extends AStepper {
	description = "Adds test routes to the web server and declares capability-protected steps. Its RPC and MCP steps call steps at a URL and check each response.";
	cycles = cycles(this);
	steppers: AStepper[] = [];
	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		this.steppers = steppers;
	}
	toDelete: { [name: string]: string } = {};
	/** Each source a line appended to, by its path, with the contents it held before, which the feature's end writes again. */
	appended = new Map<string, string>();

	/** The auth scheme that the dynamic auth middleware applies to protected routes. The `make auth scheme` step sets it. The middleware responds 401 without a scheme. */
	currentAuthScheme?: TSchemeType;
	/** The handler of the current auth scheme. The logout route calls its logout. */
	authSchemeHandler?: AuthSchemeLogout;
	/** Auth middleware created once. It reads currentAuthScheme on each request. */
	private dynamicAuthMiddleware?: ReturnType<typeof createDynamicAuthMiddleware>;

	authToken: string | undefined;

	basicAuthCreds: undefined | { username: string; password: string } = { username: "foo", password: "bar" };

	resources: { id: number; name: string }[] = [];

	endedFeatures() {
		if (Object.keys(this.toDelete).length > 0) {
			this.getWorld().eventLogger.info(`removing ${JSON.stringify(this.toDelete)}`);
			for (const td of Object.values(this.toDelete)) {
				rmSync(td);
			}
		}
	}

	/** Creates the dynamic auth middleware on the first call and returns it. */
	private getDynamicAuthMiddleware() {
		if (!this.dynamicAuthMiddleware) {
			this.dynamicAuthMiddleware = createDynamicAuthMiddleware(this);
		}
		return this.dynamicAuthMiddleware;
	}

	/** A handler that responds under the auth scheme the server applies. */
	private guarded(route: TRequestHandler): TRequestHandler {
		const auth = this.getDynamicAuthMiddleware();
		return async (c) => {
			let response: Response | undefined;
			const early = await auth(c, async () => {
				response = await route(c);
			});
			return early ?? response ?? c.text("Unauthorized", 401);
		};
	}

	/** Each route the server starts by its name: its handler, its HTTP method, and whether it responds under the auth scheme. The login route
	 *  sets the token the scheme reads, so it responds outside the scheme. */
	private routes(): Record<TTestRoute, { handler: TRequestHandler; method: "get" | "post" | "delete"; guarded: boolean }> {
		const rest = restRoutes(this);
		return {
			tally: { handler: this.tally, method: "get", guarded: false },
			upload: { handler: this.upload, method: "post", guarded: false },
			download: { handler: this.download, method: "get", guarded: false },
			qrcanvas: { handler: this.qrcanvasScript, method: "get", guarded: false },
			"create auth token": { handler: rest.createAuthToken, method: "get", guarded: false },
			"check auth": { handler: rest.checkAuth, method: "get", guarded: true },
			"auth login": { handler: rest.logIn, method: "post", guarded: false },
			"auth logout": { handler: rest.logOut, method: "get", guarded: true },
			"auth resources": { handler: rest.resources, method: "get", guarded: true },
			"auth resource get": { handler: rest.resourceGet, method: "get", guarded: true },
			"auth resource delete": { handler: rest.resourceDelete, method: "delete", guarded: true },
		};
	}

	/** The requests the tally route received in the feature. A served request is refused each read of records, so the count is the
	 *  server's own, which its response states. */
	tallied = 0;

	tally: TRequestHandler = async (c: Context): Promise<Response> => {
		this.tallied += 1;
		const cur = this.tallied;
		this.getWorld().eventLogger.info(`tally ${cur}`);
		const username = c.req.query("username");
		await this.getWorld().clock.wait(Math.random() * 2000);
		setCookie(c, "userid", String(username));
		return c.html(`<h1>Counter test</h1>tally: ${cur}<br />username ${username} `);
	};

	qrcanvasScript: TRequestHandler = (c: Context): Promise<Response> =>
		Promise.resolve(c.body(readFileSync(QRCANVAS_SCRIPT, "utf-8"), 200, { "Content-Type": MEDIA_TYPE.javascript }));

	download: TRequestHandler = (c: Context): Promise<Response> => {
		if (!this.toDelete.uploaded) {
			return Promise.resolve(c.text("A file hasn't been uploaded. Upload a file before downloading it.", 404));
		}

		this.toDelete.downloaded = "/tmp/test-downloaded.jpg";
		const fileBuffer = readFileSync(this.toDelete.uploaded);
		const filename = this.toDelete.uploaded.split("/").pop() ?? "download";
		return Promise.resolve(new Response(fileBuffer, { status: 200, headers: { "Content-Type": MEDIA_TYPE.bytes, "Content-Disposition": `attachment; filename="${filename}"` } }));
	};

	upload: TRequestHandler = async (c: Context): Promise<Response> => {
		const body = await c.req.parseBody();
		const uploaded = body["upload"];

		if (!uploaded || !(uploaded instanceof File)) {
			return c.text("The request didn't include a file in the upload field. Send a file in that field.", 400);
		}

		const uploadPath = `/tmp/upload-${Date.now()}.${uploaded.name}.uploaded`;
		const buffer = await uploaded.arrayBuffer();
		writeFileSync(uploadPath, Buffer.from(buffer));
		this.toDelete.uploaded = uploadPath;

		return c.html('<a id="to-download" href="/download">Uploaded file</a>');
	};

	steps = declareSteps({
		placeNode: {
			capability: READS_NOTHING_ITSELF,
			gwta: `place a node under {parent: ${DOMAIN_NODE}}`,
			description: "Returns a node placed under the parent, whose contract states that the node is below the parent.",
			contract: { products: DOMAIN_PLACED_NODE, states: [holds(BELOW, PRODUCTS, parameter("parent"))] },
			action: async ({ parent }) => actionOKWithProducts({ id: `${String(parent)}/node` }),
		},
		protectedRpcPing: {
			gwta: "protected rpc ping",
			description: "Returns a pong of true to a caller that holds the TestServer:protected capability.",
			capability: "TestServer:protected",
			contract: { products: TEST_DOMAIN.pong },
			action: async () => actionOKWithProducts({ pong: true }),
		},
		protectedAdminRpcPing: {
			gwta: "protected admin rpc ping",
			description: "Passes a call from a caller that holds the TestServer:admin capability.",
			capability: "TestServer:admin",
			action: async () => OK,
		},
		rpcPing: {
			capability: READS_NOTHING_ITSELF,
			gwta: "rpc ping",
			description: "Returns a pong of true to a caller over RPC.",
			contract: { products: TEST_DOMAIN.pong },
			action: async () => actionOKWithProducts({ pong: true }),
		},
		rpcCall: {
			capability: "TestServer:calls",
			gwta: `rpc call {method: ${DOMAIN_STEP_METHOD}} to {url: ${DOMAIN_LINK}}( with {params: ${DOMAIN_JSON}})?( in reply to {question: ${DOMAIN_TEXT}})?( signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}})?`,
			description:
				"Calls the method over RPC at the URL, with the params, as the reply to the question and signed by the holder for the action where the line states them, as a caller outside this process, and returns what the call returned. The step is refused with the cause and the remedy of the response where the endpoint refuses the call, and fails where the endpoint refuses the call's authority or the response has another status.",
			contract: { products: DOMAIN_JSON_OBJECT, changes: [] },
			action: async ({ method, url, params, question, holder, action }) => {
				const at = `${url}${method}`;
				const message = await rpcCall(at, "rpc-call", method, params === undefined ? {} : JsonObjectSchema.parse(params));
				const response = await post(at, question === undefined ? message : { ...message, askedIn: question }, signerOf(holder, action));
				const body: unknown = await response.json();
				const refused = StructuredRefusalSchema.safeParse(body);
				// The endpoint refused the call, so what the call states is unknown, as a call this process refuses is.
				if (response.status === REFUSED_CALL_STATUS && refused.success) return { ...refusedResult(refused.data), verdict: VERDICT.unknown };
				return response.ok
					? actionOKWithProducts(JsonObjectSchema.parse(body))
					: unserved({ reason: `the call of ${method} returned the status ${response.status}: ${JSON.stringify(body)}`, refusal: RpcRefusalSchema.safeParse(body).data });
			},
		},
		mcpCall: {
			capability: "TestServer:calls",
			gwta: `mcp call {toolName: ${DOMAIN_STEP_METHOD}} to {url: ${DOMAIN_LINK}}( signed by {holder: ${DOMAIN_FAKE_HOLDER}} for {action: ${TEST_DOMAIN.action}})?`,
			description:
				"Calls the tool of the MCP endpoint at the URL, signed by the holder for the action where the line states them, as a caller outside this process, and returns what the tool returned. Where the tool's result is an error, returns the refusal the result carries, or fails with its text.",
			contract: { products: DOMAIN_JSON_OBJECT, changes: [] },
			action: async ({ toolName, url, holder, action }) => {
				const response = await mcpCallTool(url, toolName, signerOf(holder, action));
				const { isError, _meta } = mcpToolResult(response);
				return isError
					? unserved({ reason: mcpText(response), refusal: RpcRefusalSchema.safeParse(_meta?.[REFUSAL_META]).data })
					: actionOKWithProducts(JsonObjectSchema.parse(JSON.parse(mcpText(response))));
			},
		},
		mcpShownSteps: {
			capability: "TestServer:calls",
			gwta: `mcp steps shown by {url: ${DOMAIN_LINK}} to {holder: ${DOMAIN_FAKE_HOLDER}}`,
			description: "Lists the tools the MCP endpoint at the URL holds, and returns the steps the endpoint shows to the holder that the holder may call.",
			contract: { products: DOMAIN_STEP_SUMMARIES },
			action: async ({ url, holder }) => {
				await mcpListTools(url);
				return actionOKWithProducts(await mcpShownSteps(url, holder));
			},
		},
		noRecordLeftBy: {
			gwta: `no record of {method: ${DOMAIN_STEP_METHOD}} is left by {statement: ${DOMAIN_STATEMENT}}`,
			description: "Proves the statement, and proves that the records of the method's step hold the same count before and after it. Fails where the statement fails.",
			action: async ({ statement, method }, featureStep) => {
				const world = this.getWorld();
				const { stepperName, stepName } = runRegistry(world).named(method).descriptor;
				const called = calledOf(stepperName, stepName);
				const before = (await recordsCalling(world, called)).length;
				const proved = await proveStep(stepperContext(world, this.steppers), { ...itemAt(statement, 0), seqPath: nextSeqPath(world, featureStep.seqPath), isSubStep: true });
				if (!proved.ok) return actionNotOK(`the statement failed: ${proved.errorMessage}`);
				const after = (await recordsCalling(world, called)).length;
				return after === before ? actionOK() : actionNotOK(`the statement wrote ${after - before} records of ${method}`);
			},
		},
		twoCallersProve: {
			gwta: `two callers prove {statement: ${DOMAIN_STATEMENT}} at once`,
			description:
				"Proves the statement with two callers at once, and proves that the two callers' records overlap in time. A caller's failed proof, or a call that starts after the other ends, fails the step.",
			action: async ({ statement }, featureStep) => {
				const world = this.getWorld();
				const ctx = stepperContext(world, this.steppers);
				const paths = [nextSeqPath(world, featureStep.seqPath), nextSeqPath(world, featureStep.seqPath)];
				const proved = await Promise.all(paths.map((seqPath) => proveStep(ctx, { ...itemAt(statement, 0), seqPath, isSubStep: true })));
				if (!proved.every((result) => result.ok)) return actionNotOK(`a caller's proof failed: ${proved.map((result) => result.errorMessage).join("; ")}`);
				const [first, second] = await Promise.all(paths.map((path) => recordAt(world, path)));
				const span = (record: unknown) => EndedSchema.parse(record);
				const [a, b] = [span(first), span(second)];
				const interleaved = a.generatedAtTime <= b.endedAtTime && b.generatedAtTime <= a.endedAtTime;
				return interleaved ? actionOK() : actionNotOK(`the second caller's call started at ${b.generatedAtTime}, after the first caller's call ended at ${a.endedAtTime}`);
			},
		},
		stoppedCall: {
			gwta: `call to {statement: ${DOMAIN_STATEMENT}} that its caller stops ends as stopped`,
			description:
				"Proves the statement through a stream that its caller ends, and proves that the call's record holds the stopped status. A call that ends as the other status fails the step.",
			action: async ({ statement }, featureStep) => {
				const world = this.getWorld();
				const stopping = new AbortController();
				const stream = streamOver(() => undefined, stopping);
				stream.end("its caller left");
				const seqPath = nextSeqPath(world, featureStep.seqPath);
				const ran = await streamContext.run(stream, () => proveStep(stepperContext(world, this.steppers), { ...itemAt(statement, 0), seqPath, isSubStep: true }));
				const status = (await recordAt(world, seqPath))?.[SEQ_PATH_FIELD.actionStatus];
				return !ran.ok && status === RECORDED_STATUS.stopped ? actionOK() : actionNotOK(`the call its caller stopped ended as ${String(status)}`);
			},
		},
		startRoute: {
			gwta: `start the {route: ${DOMAIN_TEST_ROUTE}} route at {loc: ${DOMAIN_ROUTE}}`,
			description:
				"Adds the route named at the location. The tally route counts each request it receives. The upload route saves the file a request holds, and the download route sends it. The qrcanvas route serves the drawing library of the installed qrcanvas package. The create auth token, auth login and auth logout routes set and clear the server's auth token. The check auth, auth resources, auth resource get and auth resource delete routes respond under the auth scheme the server applies.",
			action: ({ route, loc }, featureStep) => {
				const { handler, method, guarded } = this.routes()[route];
				try {
					const served = guarded ? this.guarded(handler) : handler;
					getFromRuntime<IWebServer>(this.getWorld().runtime, WEBSERVER).addRoute(
						method,
						loc,
						{ description: `e2e test server ${route} route ${method.toUpperCase()} ${loc}` },
						served,
					);
					return actionOK();
				} catch (error) {
					return actionNotOK(`${featureStep.in}: ${error instanceof Error ? error.message : String(error)}`);
				}
			},
		},
		appendToSource: {
			gwta: `append {text: ${DOMAIN_TEXT}} to the source {where: ${DOMAIN_PACKAGE_SOURCE}} until the feature ends`,
			description:
				"Appends the text as a line to the source a package's path names, such as @haibun/e2e-tests/once-pages/page/view.ts. The feature's end writes the source as it was before its first append.",
			action: ({ text, where }) => {
				const file = packageLocation(where, process.cwd(), nodeFS);
				if (!this.appended.has(file)) this.appended.set(file, readFileSync(file, "utf-8"));
				appendFileSync(file, `${text}\n`);
				return actionOK();
			},
		},
		changeServerAuthToken: {
			gwta: `change server auth token to {token: ${DOMAIN_BEARER_TOKEN}}`,
			description: "Changes the server's auth token to the one named.",
			action: (args, _vstep) => {
				const { token } = args as { token: string };
				this.authToken = token;
				return actionOK();
			},
		},
		setAuthScheme: {
			gwta: `make auth scheme {scheme: ${DOMAIN_AUTH_SCHEME}}`,
			description:
				"Sets the auth scheme the dynamic auth middleware applies to the server's protected routes to the one named, and holds its handler, which the logout route calls.",
			action: (args, _vstep) => {
				const { scheme } = args as { scheme: string };
				this.currentAuthScheme = scheme as TSchemeType;
				this.authSchemeHandler = authSchemes[scheme as TSchemeType](this);
				return OK;
			},
		},
	});
}

export default TestServer;
