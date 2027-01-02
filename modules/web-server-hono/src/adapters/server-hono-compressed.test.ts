/** Which replies the server compresses: the JSON reply to a call, where its caller accepts it, and no stream and no document. */
import { describe, expect, it } from "vitest";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { serverOfTest } from "../test/server-of-test.js";

const KEEPING = { merge: () => Promise.resolve() } as unknown as IQuadStore;
const TEXT = JSON.stringify({ steps: Array.from({ length: 200 }, (_, at) => ({ method: `Steps-${at}` })) });
const GZIP = "gzip";

describe("the reply to a request", () => {
	it.each([
		["a call's JSON", "post", MEDIA_TYPE.json, GZIP, GZIP],
		["a call's JSON whose caller doesn't accept it compressed", "post", MEDIA_TYPE.json, "identity", null],
		["a call's stream of lines", "post", MEDIA_TYPE.ndjson, GZIP, null],
		["a call's stream of events", "post", MEDIA_TYPE.eventStream, GZIP, null],
		["a document", "get", MEDIA_TYPE.json, GZIP, null],
	] as const)("is compressed for a call's JSON alone: %s", async (_what, method, type, accepts, encoding) => {
		const server = serverOfTest(KEEPING);
		server.addRoute(method, "/replies", { description: "replies", service: true }, (c) => c.body(TEXT, 200, { "Content-Type": type }));
		const response = await server.app.request("/replies", { method: method.toUpperCase(), headers: { "Accept-Encoding": accepts } });
		expect([response.status, response.headers.get("content-encoding")]).toEqual([200, encoding]);
		if (encoding !== null) expect((await response.arrayBuffer()).byteLength).toBeLessThan(TEXT.length / 5);
	});
});
