// @vitest-environment jsdom
/**
 * Locks `setupShuTest` behaviour: installs both services, default dispatch
 * throws with a precise message naming the unconfigured method, custom
 * dispatch is honoured, emit reaches eventStream subscribers, and teardown
 * un-installs.
 */
import { RELOAD } from "@haibun/core/lib/rpc-wire.js";
import * as z from "zod";
import { describe, it, expect, beforeEach } from "vitest";
import { acts } from "./domains/links.js";
import { conduit } from "./controllers/conduit-controller.js";
import { rpcAnswer } from "@haibun/core/lib/test/rpc-answer.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { NO_CONDUIT_REFUSAL, NO_EVENT_STREAM_REFUSAL, pageAuthorityPort, pageEventStream } from "./root.js";
import { setupShuTest, unconfiguredDispatchRefusal } from "../test/setup.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const CONFIGURED = stepMethodName("Nothing", "configured");

beforeEach(() => {
	// Each test re-runs setupShuTest; state doesn't leak between cases.
});

describe("setupShuTest", () => {
	it("installs a conduit and an event stream, so conduit() and pageEventStream() don't throw", () => {
		setupShuTest();
		expect(conduit()).toBeDefined();
		expect(pageEventStream()).toBeDefined();
	});

	it("default dispatch throws with the missing method name when a test doesn't configure `dispatch`", async () => {
		setupShuTest();
		await expect(conduit().follow(acts(CONFIGURED), "test", z.unknown())).rejects.toThrow(unconfiguredDispatchRefusal(CONFIGURED));
	});

	it("custom dispatch returns wire results to follow()", async () => {
		setupShuTest({ dispatch: (method) => ({ _type: method }) });
		const rep = await conduit().follow(acts("X"), "test", z.object({ _type: z.string() }));
		expect(rep._type).toBe("X");
	});

	it("emit reaches eventStream subscribers in order", () => {
		const h = setupShuTest();
		const seen: number[] = [];
		pageEventStream().subscribe((e) => seen.push(e.id as number));
		h.emit({ id: 1 });
		h.emit({ id: 2 });
		expect(seen).toEqual([1, 2]);
	});

	it("teardown un-installs both services, subsequent accessor calls throw", () => {
		const h = setupShuTest();
		h.teardown();
		expect(() => conduit()).toThrow(NO_CONDUIT_REFUSAL);
		expect(() => pageEventStream()).toThrow(NO_EVENT_STREAM_REFUSAL);
	});

	it("a second setupShuTest replaces the prior instances cleanly", () => {
		setupShuTest();
		const first = conduit();
		const second = setupShuTest();
		expect(conduit()).not.toBe(first);
		expect(pageEventStream()).toBe(second.eventStream);
	});

	it("answers the calls after `answers` through its dispatch", async () => {
		const page = setupShuTest();
		page.answers((method) => ({ _type: method }));
		expect(await conduit().follow(acts(CONFIGURED), "test", z.object({ _type: z.string() }))).toEqual({ _type: CONFIGURED });
	});

	it("answers a call over HTTP as the site does, and restores the page's fetch at teardown", async () => {
		const before = globalThis.fetch;
		const page = setupShuTest({ site: (method, params) => rpcAnswer({ method, params }, 200) });
		const answered = z.object({ method: z.string(), params: z.object({ n: z.number() }) });
		expect(await conduit().follow(acts(CONFIGURED, { n: 1 }), "test", answered)).toEqual({ method: CONFIGURED, params: { n: 1 } });
		page.siteAnswers(() => rpcAnswer({ error: "boom", remedy: RELOAD.client, verdict: VERDICT.refuted }, 422));
		await expect(conduit().follow(acts(CONFIGURED), "test", answered)).rejects.toThrow("boom");
		page.teardown();
		expect(globalThis.fetch).toBe(before);
	});

	it("holds the actions `may` states", () => {
		setupShuTest({ may: (action) => action === `Read:${Access.unrestricted}` });
		expect([`Read:${Access.unrestricted}`, `Read:${Access.confidential}`].map((action) => pageAuthorityPort().may(action))).toEqual([true, false]);
	});
});
