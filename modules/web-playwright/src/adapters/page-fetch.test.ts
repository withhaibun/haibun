import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchInPage, PAGE_FETCH_BODY_BYTES } from "./page-fetch.js";

const request = { endpoint: "http://localhost:9/body", method: "GET", headers: {}, postData: undefined };
/** Replaces the global fetch with one that returns `response` for each request. */
const answering = (response: Response) => vi.stubGlobal("fetch", () => Promise.resolve(response));
/** The most a piece of the streamed body holds, which a test shares among its pieces. */
const PIECE_BYTES = PAGE_FETCH_BODY_BYTES / 4;

afterEach(() => vi.unstubAllGlobals());

describe("a request step's response body", () => {
	it("is read whole where it is within the limit, as text", async () => {
		answering(new Response("hello", { headers: { "content-type": "text/plain" } }));
		expect((await fetchInPage(request)).captured.text).toBe("hello");
	});

	it("is refused where its stated length passes the limit, before a piece is read", async () => {
		answering(new Response("", { headers: { "content-length": String(PAGE_FETCH_BODY_BYTES + 1) } }));
		await expect(fetchInPage(request)).rejects.toThrow(`past the ${PAGE_FETCH_BODY_BYTES} bytes a request step reads`);
	});

	it("is refused where its pieces pass the limit without a stated length", async () => {
		const piece = new Uint8Array(PIECE_BYTES);
		let sent = 0;
		const body = new ReadableStream<Uint8Array>(
			{
				pull: (controller) => {
					controller.enqueue(piece);
					if (++sent > 8) controller.close();
				},
			},
			{ highWaterMark: 0 },
		);
		answering(new Response(body));
		await expect(fetchInPage(request)).rejects.toThrow(`past the ${PAGE_FETCH_BODY_BYTES} bytes a request step reads`);
		expect(sent, "the read ended at the first piece past the limit").toBe(5);
	});
});
