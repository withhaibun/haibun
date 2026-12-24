/** What an instance keeps of the lines that serving a request logs before the request proves a key: a line on the console, of a bounded length, and no record. */
import { once } from "node:events";
import { connect } from "node:net";
import { describe, expect, it } from "vitest";
import { AStepper, CycleWhen } from "@haibun/core/lib/astepper.js";
import { UNPROVED_LINE_CHARS } from "@haibun/core/lib/steps/pipelines/event-logger.js";
import { localOrigin } from "@haibun/core/lib/domains/local-origin.js";
import { LOG_MESSAGE_FIELD, LOG_MESSAGE_LABEL } from "@haibun/core/lib/domains/log-message.js";
import { DOMAIN_NUMBER } from "@haibun/core/lib/domains/domains.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { LOG_LEVEL, OK } from "@haibun/core/lib/domains/protocol.js";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { RPC_ROUTE } from "@haibun/core/lib/rpc-wire.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import FakeAuthorityStepper, { FakeInvoker, SIGNING_AS_ITSELF } from "@haibun/core/lib/test/fake-authority.js";
import { DEF_PROTO_OPTIONS, freePort, getTestWorldWithOptions, testWithWorld } from "@haibun/core/lib/test/lib.js";
import { TEST_STEP } from "@haibun/core/lib/test/test-step.js";
import AuthorityStepper from "@haibun/core/steps/authority-stepper.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import ResourcesStepper from "@haibun/core/steps/resources-stepper.js";
import StorageFS from "@haibun/storage-fs/storage-fs-stepper.js";
import WebServerStepper from "@haibun/web-server-hono/web-server-stepper.js";
import GraphSourceStepper from "./graph-source-stepper.js";
import MonitorStepper from "./monitor-stepper.js";
import ShuStepper from "./shu-stepper.js";

const PORT = await freePort();
const ORIGIN = localOrigin(PORT);
const LONG_NAME = "x".repeat(4 * UNPROVED_LINE_CHARS);
/** What the step itself logs, which is a record, so a store that holds no record of the requests holds this one. */
const SAID_BY_THE_STEP = "the step sent its requests";

/** The messages of the records of what was logged, read once the feature ended. */
let recorded: string[] = [];

/** The key whose call proves it, and the action that call invokes. */
const [HOLDER, COUNTS_ACTION] = ["agent", "SendsRequestsStepper:counts"];
const COUNTS_METHOD = "SendsRequestsStepper-counts";

/** Posts `body` to the call of `method`, signed by HOLDER where `proved` says so, and returns the response's status. */
async function post(method: string, body: string, proved = false): Promise<number> {
	const request = { method: "POST", url: `${ORIGIN}${RPC_ROUTE}${method}`, headers: { "content-type": MEDIA_TYPE.json }, body };
	const headers = proved ? await new FakeInvoker(HOLDER).sign(request, COUNTS_ACTION, SIGNING_AS_ITSELF) : request.headers;
	return (await fetch(request.url, { ...request, headers })).status;
}

class SendsRequestsStepper extends AStepper {
	description = "Sends requests that prove no key and one that does, and reads what the instance keeps of them.";
	cyclesWhen = { endFeature: CycleWhen.LAST };
	cycles = {
		endFeature: async () => {
			const records = await readUpTo(this.getWorld().shared.getStore(), { accessLevel: AccessQuery.all, label: LOG_MESSAGE_LABEL }, MAX_PAGE_ROWS);
			recorded = records.map((record) => String(record[LOG_MESSAGE_FIELD.message]));
		},
	};
	steps = declareSteps({
		counts: { description: TEST_STEP, gwta: `counts to {count: ${DOMAIN_NUMBER}}`, capability: COUNTS_ACTION, action: () => Promise.resolve(OK) },
		sendRequests: {
			description: TEST_STEP,
			gwta: "send the requests",
			action: async () => {
				const socket = connect(PORT, "127.0.0.1").resume();
				socket.end("nonsense\r\n\r\n");
				await once(socket, "close");
				expect(await post(LONG_NAME, "{")).toBe(400);
				const call = JSON.stringify({ jsonrpc: "2.0", id: "1", method: COUNTS_METHOD, params: { count: "many" }, actualityId: this.getWorld().runtime.actualityId });
				expect(await post(COUNTS_METHOD, call)).toBeGreaterThanOrEqual(400);
				expect(await post(COUNTS_METHOD, call, true)).toBeGreaterThanOrEqual(400);
				this.getWorld().eventLogger.at(LOG_LEVEL.info, SAID_BY_THE_STEP);
				return OK;
			},
		},
	});
}

describe("what a request logs before it proves a key", () => {
	it("is a line of a bounded length on the console and isn't a record, where what a step or a proved caller's call logs is one", { timeout: 60_000 }, async () => {
		const world = getTestWorldWithOptions({
			...DEF_PROTO_OPTIONS,
			moduleOptions: { [getStepperOptionName(WebServerStepper, "PORT")]: String(PORT), [getStepperOptionName(WebServerStepper, "RPC")]: "true" },
		});
		const logged: string[] = [];
		world.eventLogger.subscribe((event) => void (event.kind === "log" && logged.push(event.message)), { kinds: ["log"] });
		const lines = [
			"Feature: Requests that prove no key",
			'webserver is listening for "unproved-request-logs"',
			`accept authority from "${HOLDER}" for "${COUNTS_ACTION}"`,
			"send the requests",
		];
		const features = [{ path: "/features/a.feature", content: lines.join("\n") }];
		const result = await testWithWorld(world, features, [
			Haibun,
			ResourcesStepper,
			WebServerStepper,
			ShuStepper,
			MonitorStepper,
			GraphSourceStepper,
			StorageFS,
			AuthorityStepper,
			FakeAuthorityStepper,
			SendsRequestsStepper,
		]);
		expect(result.ok, JSON.stringify(result.failure)).toBe(true);

		const ofRequests = (lines: string[]) => lines.filter((line) => /^RPC: |Parse Error|^x{9}/.test(line));
		const left = {
			lines: ofRequests(logged).length,
			longLines: ofRequests(logged).filter(({ length }) => length > UNPROVED_LINE_CHARS).length,
			records: ofRequests(recorded).length,
		};
		expect(left).toEqual({ lines: 4, longLines: 0, records: 0 });
		expect(recorded).toContain(SAID_BY_THE_STEP);
		expect(recorded.filter((message) => message.startsWith(`[RPC] ${COUNTS_METHOD}`))).toHaveLength(1);
	});
});
