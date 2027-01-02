/** What a visitor without an identity is served by each way into an instance, as the site's owner changes what visitors can read. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { AStepper } from "@haibun/core/lib/astepper.js";
import { EVERY_ACTION, readAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { constructorName } from "@haibun/core/lib/domains/constructor-name.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { actionNotOK, actionOKWithProducts, getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { ACTUALITY_HEADER, SSE_ROUTE, readNdjson } from "@haibun/core/lib/rpc-wire.js";
import { streamContext, type TStreamChunk } from "@haibun/core/lib/step-stream-context.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { actualityAt } from "@haibun/core/lib/transport/adapters/rpc-call.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import FakeAuthorityStepper, { FakeInvoker, SIGNING_AS_ITSELF } from "@haibun/core/lib/test/fake-authority.js";
import { heldTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { TEST_DOMAIN, declaresTestDomains } from "@haibun/core/lib/test/test-domains.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import { VISITORS_READ, WEB_SERVER_STEPPER, type TVisitorsRead } from "./domains/web-server.js";
import { VISITOR_ACCESS_WITHDRAWN } from "./machines/visitor-access.js";
import McpStepper from "./mcp-stepper.js";
import { servingInstance, type TServingInstance } from "./test/serving-instance.js";
import WebServerStepper from "./web-server-stepper.js";

/** What a call that follows the notes sends first. */
const FOLLOWING = "following";

class NotesStepper extends AStepper {
	description = "Reads what every reader may read, reads what some readers may read, holds a read open, and acts.";
	cycles = declaresTestDomains();
	steps = declareSteps({
		readUnrestricted: {
			description: TEST_STEP,
			gwta: "read the unrestricted notes",
			readsAt: Access.unrestricted,
			contract: { products: TEST_DOMAIN.pong },
			action: () => Promise.resolve(actionOKWithProducts({ pong: true })),
		},
		readConfidential: {
			description: TEST_STEP,
			gwta: "read the confidential notes",
			readsAt: Access.confidential,
			contract: { products: TEST_DOMAIN.pong },
			action: () => Promise.resolve(actionOKWithProducts({ pong: true })),
		},
		follow: {
			description: TEST_STEP,
			gwta: "follow the unrestricted notes",
			readsAt: Access.unrestricted,
			contract: {},
			action: async () => {
				const stream = streamContext.getStore();
				if (!stream) return actionNotOK("the notes are followed only in a streamed call");
				stream.emit({ status: FOLLOWING });
				await new Promise((resolve) => stream.signal.addEventListener("abort", resolve, { once: true }));
				return OK;
			},
		},
		act: { description: TEST_STEP, gwta: "write a note", capability: "NotesStepper:write", contract: { actionType: OUTSIDE_ACTION.send }, action: () => OK },
	});
}

const notes = (step: string): string => stepMethodName(constructorName(new NotesStepper()), step);
const SETS_ACCESS = stepMethodName(WEB_SERVER_STEPPER, "visitorsCanRead");

const bodyOf = ({ body, status }: Response): ReadableStream<Uint8Array> => {
	if (body === null) throw new Error(`the response ${status} holds no stream`);
	return body;
};

/** A caller that signs its requests for an action, or a visitor, which signs nothing. */
type TSigned = { holder: string; action: string } | "visitor";
const VISITOR: TSigned = "visitor";
const OWNER = { holder: "owner", action: EVERY_ACTION };
/** A caller whose own delegation holds the read that a visitor is given. */
const READER = { holder: "reader", action: readAction(Access.unrestricted) };
/** A caller whose own delegation holds an action and no read. */
const WRITER = { holder: "writer", action: "NotesStepper:write" };

describe("what a visitor without an identity can read", () => {
	let served: TServingInstance;
	const files = heldTempDir("visitor-files-");

	beforeAll(async () => {
		writeFileSync(join(files, "page.txt"), "A page of the site");
		served = await servingInstance({
			steppers: [Haibun, LogicStepper, AuthorityStepper, FakeAuthorityStepper, NotesStepper, McpStepper],
			options: { [getStepperOptionName(WebServerStepper, "RPC")]: "true" },
			reads: [files],
			lines: [
				...[OWNER, READER, WRITER].map(({ holder, action }) => `accept authority from "${holder}" for "${action}"`),
				'serve mcp tools at "/mcp"',
				`serve files at "/files" from "${files}"`,
			],
		});
	});
	afterAll(() => served.stop());

	const requested = async (path: string, signed: TSigned, sent: { headers?: Record<string, string>; body?: string } = {}): Promise<Response> => {
		const request = { method: sent.body === undefined ? "GET" : "POST", url: `${served.origin}${path}`, headers: {}, ...sent };
		const headers = signed === VISITOR ? request.headers : await new FakeInvoker(signed.holder).sign(request, signed.action, SIGNING_AS_ITSELF);
		return fetch(request.url, { ...request, headers });
	};
	let calls = 0;
	const called = async (method: string, signed: TSigned, fields: Record<string, unknown> = {}): Promise<Response> =>
		requested(`/rpc/${method}`, signed, {
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ jsonrpc: "2.0", id: String(++calls), method, params: {}, actualityId: await actualityAt(served.origin), ...fields }),
		});
	const visitorsRead = async (reads: TVisitorsRead, signed: TSigned = OWNER): Promise<boolean> => (await called(SETS_ACCESS, signed, { params: { reads } })).ok;
	/** Calls a step as an MCP client calls a tool. Its refusal is in the reply. */
	const calledAsTool = async (name: string): Promise<boolean> => {
		const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } });
		const replied = await requested("/mcp", VISITOR, { headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body });
		const { result } = (await replied.json()) as { result: { isError?: boolean } };
		return result.isError !== true;
	};

	/** The streams that a caller holds open, by the way each is opened. */
	const STREAMS = {
		"actuality's events": async (signed: TSigned) => requested(SSE_ROUTE, signed, { headers: { [ACTUALITY_HEADER]: await actualityAt(served.origin) } }),
		"MCP notices": (signed: TSigned) => requested("/mcp", signed, { headers: { accept: "text/event-stream" } }),
		"a streamed call": (signed: TSigned) => called(notes("follow"), signed, { stream: true }),
	};
	/** The first chunk that a streamed call sends. */
	const firstChunk = async (response: Response): Promise<TStreamChunk | undefined> => {
		for await (const chunk of readNdjson<TStreamChunk>(bodyOf(response))) return chunk;
		return undefined;
	};
	/** Whether a response serves what was requested. */
	const isServed = async (response: Promise<Response>): Promise<boolean> => {
		const { ok, body } = await response;
		await body?.cancel();
		return ok;
	};
	/** The id of a call that a visitor sends again after each change, so a reply that the instance kept from before the change would be returned. */
	const SENT_AGAIN = { id: "sent again" };
	/** Each way into the instance, with whether a visitor to an open site is served by it, and a request of a visitor by it. */
	const WAYS: Record<string, { open: boolean; serves: () => Promise<boolean> }> = {
		"a step that reads unrestricted records": { open: true, serves: () => isServed(called(notes("readUnrestricted"), VISITOR, SENT_AGAIN)) },
		"a step that reads confidential records": { open: false, serves: () => isServed(called(notes("readConfidential"), VISITOR, { readingAt: Access.confidential })) },
		"a step that acts": { open: false, serves: () => isServed(called(notes("act"), VISITOR)) },
		"the step that opens the site": { open: false, serves: () => visitorsRead(VISITORS_READ.unrestricted, VISITOR) },
		"an MCP tool that reads unrestricted records": { open: true, serves: () => calledAsTool(notes("readUnrestricted")) },
		"an MCP tool that reads confidential records": { open: false, serves: () => calledAsTool(notes("readConfidential")) },
		"an MCP tool that acts": { open: false, serves: () => calledAsTool(notes("act")) },
		"a served file": { open: true, serves: () => isServed(requested("/files/page.txt", VISITOR)) },
		"actuality's events": { open: true, serves: () => isServed(STREAMS["actuality's events"](VISITOR)) },
		"a streamed call": { open: true, serves: async () => (await firstChunk(await STREAMS["a streamed call"](VISITOR)))?.status === FOLLOWING },
	};

	/** Whether each way serves a visitor now. */
	const servesVisitor = async (): Promise<Record<string, boolean>> =>
		Object.fromEntries(await Promise.all(Object.entries(WAYS).map(async ([way, { serves }]) => [way, await serves()] as const)));
	const closed = Object.fromEntries(Object.keys(WAYS).map((way) => [way, false]));
	const open = Object.fromEntries(Object.entries(WAYS).map(([way, { open }]) => [way, open]));

	it("is nothing until the owner opens the site, then its unrestricted records and files alone, and nothing again once the owner closes it", async () => {
		expect(await servesVisitor(), "as the feature starts").toEqual(closed);
		expect(await visitorsRead(VISITORS_READ.unrestricted)).toBe(true);
		expect(await servesVisitor(), "once the site is open").toEqual(open);
		expect(await visitorsRead(VISITORS_READ.none)).toBe(true);
		expect(await servesVisitor(), "once the site is closed").toEqual(closed);
	});

	it("is set by a caller that holds every action alone", async () => {
		for (const signed of [VISITOR, READER, WRITER]) expect(await visitorsRead(VISITORS_READ.unrestricted, signed)).toBe(false);
		expect(await servesVisitor()).toEqual(closed);
	});

	it.each(Object.entries(STREAMS))(
		"ends %s that a visitor's access holds open once the site is closed, and not those that a caller's own delegation holds open",
		async (_, opens) => {
			await visitorsRead(VISITORS_READ.unrestricted);
			const [visitor, writer, reader] = await Promise.all([opens(VISITOR), opens(WRITER), opens(READER)]);
			const ENDED = () => "ended";
			const readerEnds = reader.text().then(ENDED, ENDED);
			await visitorsRead(VISITORS_READ.none);
			await Promise.all([visitor.text(), writer.text()]);
			const readsOn = called(notes("readUnrestricted"), READER).then(({ ok }) => (ok ? "still open" : "refused"));
			expect(await Promise.race([readerEnds, readsOn])).toBe("still open");
		},
	);

	it("tells a visitor's streamed call why it ended", async () => {
		await visitorsRead(VISITORS_READ.unrestricted);
		const chunks = readNdjson<TStreamChunk>(bodyOf(await STREAMS["a streamed call"](VISITOR)));
		expect((await chunks.next()).value?.status).toBe(FOLLOWING);
		await visitorsRead(VISITORS_READ.none);
		const rest: TStreamChunk[] = [];
		for await (const chunk of chunks) rest.push(chunk);
		expect(rest.at(-1)?.error).toBe(VISITOR_ACCESS_WITHDRAWN);
	});
});
