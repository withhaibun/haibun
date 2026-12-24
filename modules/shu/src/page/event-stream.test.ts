// @vitest-environment jsdom
/**
 * The page's event stream, as the root installs it: every view reads the installed stream, and a page that ended doesn't
 * hold one. `test/event-stream-conformance.ts` holds the one specification of what a stream sends a subscriber, and
 * `event-stream.conformance.integration.test.ts` runs both adapters against it. The stream's status follows the stream.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { RELOAD, SSE_ROUTE } from "@haibun/core/lib/rpc-wire.js";
import { hasEventStream, installCarriedEventStream, installServedEventStream, NO_EVENT_STREAM_REFUSAL, pageEventStream, streamRefusal, streamStatus } from "./root.js";
import { STREAM_STATUS } from "./machines/event-stream.js";
import { endPage } from "./adapters/page-held.js";
import { awaitsStream } from "./controllers/event-stream-controller.js";
import { PAGE_ACTUALITY, hydrate, newPage, servedWith } from "../test/setup.js";
import { hydrateFromDom } from "./controllers/hydration-controller.js";

beforeEach(() => {
	endPage();
});

describe("the page's event stream", () => {
	it("throws with a message that names what installs one where the page doesn't hold one", () => {
		expect(hasEventStream()).toBe(false);
		expect(() => pageEventStream()).toThrow(NO_EVENT_STREAM_REFUSAL);
	});

	it("is the installed stream, until the page ends", () => {
		const stream = installCarriedEventStream();
		expect(pageEventStream()).toBe(stream);
		endPage();
		expect(hasEventStream()).toBe(false);
	});

	it("states its status: open as it opens, reconnecting after a break, open again, and closed once closed", () => {
		const stream = installCarriedEventStream();
		expect(streamStatus().state.get()).toBe(STREAM_STATUS.OPEN);
		stream.disconnect();
		expect(streamStatus().state.get()).toBe(STREAM_STATUS.RECONNECTING);
		stream.reconnect();
		expect(streamStatus().state.get()).toBe(STREAM_STATUS.OPEN);
		stream.close();
		expect(streamStatus().state.get()).toBe(STREAM_STATUS.CLOSED);
	});

	it("states the site's refusal and its reason, and isn't awaited, so a page whose stream is refused states it in place of staying busy", async () => {
		newPage();
		const hydration = hydrate({ actualityId: PAGE_ACTUALITY, settings: servedWith({ streamReconnectAfterMs: 1 }) });
		hydrateFromDom();
		vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ error: "the caller doesn't hold a read" }, { status: 403 })));
		installServedEventStream(SSE_ROUTE).connect();
		await vi.waitFor(() => expect(streamStatus().state.get()).toBe(STREAM_STATUS.REFUSED));
		expect(streamRefusal().get()).toEqual({
			error: `the stream at ${new URL(SSE_ROUTE, location.origin).href} was refused: HTTP 403, {"error":"the caller doesn't hold a read"}`,
			remedy: RELOAD.client,
		});
		expect(awaitsStream(streamStatus().state.get())).toBe(false);
		vi.unstubAllGlobals();
		hydration.remove();
	});
});
