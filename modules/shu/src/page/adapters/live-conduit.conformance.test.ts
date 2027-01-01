// @vitest-environment jsdom
// Runs one specification against both implementations of the page's conduit. LiveConduit sends each call over /rpc.
// TestConduit returns results from a function the test supplies.
import { RELOAD } from "@haibun/core/lib/rpc-wire.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { heldOwnRootActions, requirementsOfCall } from "../controllers/registry-controller.js";
import { ACTION_BEGIN } from "@haibun/core/lib/rpc-wire.js";
import { hostHandshake } from "@haibun/core/lib/test/rpc-answer.js";
import { installServedConduit } from "../root.js";
import { type TStreamChunk } from "../domains/links.js";
import { TestConduit, PAGE_ACTUALITY, newPage, serveThePage } from "../../test/setup.js";
import { describeConduit, type TConduitUnderTest } from "../../test/conduit-conformance.js";
import { rpcAnswer } from "@haibun/core/lib/test/rpc-answer.js";

type TArranged = { answer?: unknown; failure?: string; chunks?: TStreamChunk[] };

/** Holds the result a case arranged for each method, and records each call made to a step. Both harnesses share it. */
function arrangements(): {
	of: (method: string) => TArranged;
	asked: () => Array<{ method: string; params: Record<string, unknown> }>;
	record: (method: string, params: Record<string, unknown>) => void;
	answers: TConduitUnderTest["answers"];
	fails: TConduitUnderTest["fails"];
	streams: TConduitUnderTest["streams"];
} {
	const by = new Map<string, TArranged>();
	const calls: Array<{ method: string; params: Record<string, unknown> }> = [];
	return {
		of: (method) => by.get(method) ?? {},
		asked: () => calls,
		record: (method, params) => calls.push({ method, params }),
		answers: (method, answer) => by.set(method, { answer }),
		fails: (method, failure) => by.set(method, { failure }),
		streams: (method, chunks) => by.set(method, { chunks }),
	};
}

describeConduit("returning results from a test's own function", () => {
	const arranged = arrangements();
	const conduit = new TestConduit((method, params) => {
		arranged.record(method, params);
		const one = arranged.of(method);
		if (one.failure !== undefined) throw new Error(one.failure);
		if (one.chunks !== undefined) return one.chunks;
		return one.answer;
	});
	return { conduit, ...arranged };
});

const line = (chunk: unknown): Uint8Array => new TextEncoder().encode(`${JSON.stringify(chunk)}\n`);

describeConduit("over a running service", () => {
	const arranged = arrangements();
	const fetchWas = globalThis.fetch;
	newPage();
	serveThePage();
	globalThis.fetch = ((url: string, init: { body: string }) => {
		const envelope = JSON.parse(init.body) as { method: string; params: Record<string, unknown> };
		if (envelope.method === ACTION_BEGIN) return Promise.resolve(rpcAnswer({ ...hostHandshake(1, "did:site:1"), actualityId: PAGE_ACTUALITY }, 200));
		arranged.record(envelope.method, envelope.params);
		const one = arranged.of(envelope.method);
		if (one.failure !== undefined) return Promise.resolve(rpcAnswer({ error: one.failure, remedy: RELOAD.client, verdict: VERDICT.refuted }, 422));
		if (one.chunks !== undefined) {
			const stream = new ReadableStream<Uint8Array>({
				start(control) {
					for (const chunk of one.chunks ?? []) control.enqueue(line(chunk));
					control.close();
				},
			});
			return Promise.resolve(new Response(stream, { status: 200, headers: { "Content-Type": "application/x-ndjson" } }));
		}
		return Promise.resolve(rpcAnswer(one.answer, 200));
	}) as unknown as typeof globalThis.fetch;
	return {
		conduit: installServedConduit("", requirementsOfCall, heldOwnRootActions),
		...arranged,
		done: () => {
			globalThis.fetch = fetchWas;
		},
	};
});
