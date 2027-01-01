// @vitest-environment jsdom
/**
 * Tests the wire-shape contract of `hypermedia.ts`: the type guards, link resolution, the `TConduit` accessor's failure
 * where a conduit isn't installed, and the conduit a test installs. It also tests `LiveConduit` against a replaced
 * `fetch`: a server that doesn't respond, the timeout, the retry interval and refusals. A regression in the contract
 * fails in this file. The component integration tests exercise `LiveConduit` against a running RPC service.
 */
import { TRACE_SEQ_PATH, VERDICT } from "@haibun/core/lib/domains/protocol.js";
import * as z from "zod";
import { heldOwnRootActions, requirementsOfCall } from "../controllers/registry-controller.js";
import "fake-indexeddb/auto";
import { ACTION_BEGIN, authorityRefusal, callAgain, notFromActuality, REFUSED_INVOCATION, refusalCarried, refusalSaid } from "@haibun/core/lib/rpc-wire.js";
import { openPageAuthority, pageMay } from "../authority/controllers/page-authority-controller.js";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { reads, acts, atLevel, type TLink } from "../domains/links.js";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { conduit, serverLastRespondedAt } from "../controllers/conduit-controller.js";
import { installConduit, installServedConduit, NO_CONDUIT_REFUSAL } from "../root.js";
import { unheldRefusal } from "@haibun/core/lib/domains/references.js";
import { ServerUnreachable, isServerUnreachable } from "@haibun/core/lib/rpc-wire.js";
import { PAGE_ACTUALITY, SERVED_SETTINGS, TestConduit, hydrate, servedWith, serveThePage, newPage } from "../../test/setup.js";
import { SHOW_STEPS_METHOD } from "@haibun/core/lib/step-discovery.js";

beforeEach(() => {
	newPage();
});

/** Returns a fetch that returns what `respond` returns for each call, given the call's address as text. */
const fakeFetch =
	(respond: (url: string, init: RequestInit | undefined) => Promise<Response>): typeof globalThis.fetch =>
	(input, init) =>
		respond(String(input), init);

/** Sets the page's own hydration, as a deployment serves it. */
function setHydration(payload: Record<string, unknown>): void {
	document.head.innerHTML = "";
	hydrate({ actualityId: PAGE_ACTUALITY, ...payload });
}

import { hydrateFromDom } from "../controllers/hydration-controller.js";
import { rpcAnswer, HANDSHAKE_PATH, hostHandshake } from "@haibun/core/lib/test/rpc-answer.js";
import { UNREACHABLE_RETRY_AFTER_MS } from "./live-conduit.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

const SHOW_THINGS = stepMethodName("SomeStepper", "showThings");
const DO_THING = stepMethodName("SomeStepper", "doThing");

/** The specifier of the copy of hypermedia.js that another bundle on the page loads. */
const BUNDLE_COPY = "@haibun/core/lib/rpc-wire.js?bundle=graph-view";

describe("whether a link reads or acts", () => {
	// A page can't read actuality through a step whose result actuality would record. Each link's required `asks` field
	// states whether the link reads or acts, so the constructors `reads` and `acts` are the only ways to make a link. The
	// compiler rejects a bare object as a link, so the error appears at build time instead of while a page follows it.
	it("states reading or acting, and can't be made without stating one", () => {
		expect(reads(SHOW_THINGS)).toEqual({ method: SHOW_THINGS, params: undefined, summary: undefined, asks: "read" });
		expect(acts(DO_THING, { id: "a" })).toMatchObject({ method: DO_THING, params: { id: "a" }, asks: "act" });
		// @ts-expect-error a bare method isn't a link, because it doesn't state whether it reads or acts
		const unstated: TLink = { method: SHOW_THINGS };
		expect(unstated.asks).toBeUndefined();
	});
});

describe("conduit accessor", () => {
	it("throws a message that names what installs a conduit where the page doesn't hold one", () => {
		expect(() => conduit()).toThrow(NO_CONDUIT_REFUSAL);
	});

	it("returns the conduit the page installed", () => {
		const installed = installConduit(new TestConduit(() => ({ _type: "Email" })));
		expect(conduit()).toBe(installed);
	});

	it("a page that has ended doesn't have a conduit installed", () => {
		installConduit(new TestConduit(() => ({})));
		newPage();
		expect(() => conduit()).toThrow(NO_CONDUIT_REFUSAL);
	});
});

describe("a stream that actuality refuses", () => {
	it("rejects with the refusal its last chunk holds, with the cause and the remedy, as a refused call does", async () => {
		const fetchWas = globalThis.fetch;
		serveThePage();
		const unheld = unheldRefusal({ label: "Note", id: "removed" });
		const refusal = { ...unheld, error: refusalSaid(unheld.refused, unheld.remedy), verdict: VERDICT.unknown };
		globalThis.fetch = fakeFetch(() => Promise.resolve(new Response(`${JSON.stringify({ status: "reading" })}\n${JSON.stringify(refusal)}\n`)));
		try {
			const chunks: unknown[] = [];
			const streamed = installServedConduit("", requirementsOfCall, heldOwnRootActions).followStream(acts(DO_THING), (chunk) => chunks.push(chunk), { why: "a refused stream" });
			await expect(streamed).rejects.toMatchObject({ refusal });
			expect(chunks, "the chunks before the refusal reach the reader").toEqual([{ status: "reading" }]);
		} finally {
			globalThis.fetch = fetchWas;
		}
	});
});

describe("the level a call reads at", () => {
	it("is stated in the envelope of a call whose link states one, and isn't stated where the link reads at every level its reader reads", async () => {
		const fetchWas = globalThis.fetch;
		newPage();
		serveThePage();
		const sent: Array<{ params?: unknown; readingAt?: unknown }> = [];
		globalThis.fetch = fakeFetch((_url, init) => {
			sent.push(JSON.parse(String(init?.body)) as { params?: unknown; readingAt?: unknown });
			return Promise.resolve(rpcAnswer({ ok: true }, 200));
		});
		try {
			const served = installServedConduit("", requirementsOfCall, heldOwnRootActions);
			await served.follow(atLevel(reads(SHOW_STEPS_METHOD, { label: "Email" }), Access.unrestricted), "a read at unrestricted", z.unknown());
			await served.follow(atLevel(reads(SHOW_STEPS_METHOD, { label: "Email" }), AccessQuery.all), "a read at every level", z.unknown());
			await served.followStream(atLevel(acts(SHOW_STEPS_METHOD), Access.disclosed), () => undefined, { why: "a stream at disclosed" });
			expect(sent.map(({ params, readingAt }) => [params, readingAt])).toEqual([
				[{ label: "Email" }, Access.unrestricted],
				[{ label: "Email" }, undefined],
				[{}, Access.unrestricted],
			]);
		} finally {
			globalThis.fetch = fetchWas;
		}
	});
});

describe("the place a call acts under", () => {
	it("isn't stated by a page's act, which actuality places, and a group's first act begins its place, under which each later act acts", async () => {
		const fetchWas = globalThis.fetch;
		newPage();
		serveThePage();
		const GROUP_PLACE = [0, -1, 7];
		const sent: Array<{ method: string; under?: unknown; seqPath?: unknown }> = [];
		globalThis.fetch = fakeFetch((_url, init) => {
			const envelope = JSON.parse(String(init?.body)) as { method: string; under?: unknown; seqPath?: unknown };
			sent.push(envelope);
			return Promise.resolve(rpcAnswer(envelope.under === ACTION_BEGIN ? { ok: true, [TRACE_SEQ_PATH]: [...GROUP_PLACE, 8] } : { ok: true }, 200));
		});
		try {
			const served = installServedConduit("", requirementsOfCall, heldOwnRootActions);
			await served.follow(acts(SHOW_STEPS_METHOD), "an act", z.unknown());
			await served.group("three acts", async (g) => {
				await Promise.all([g.follow(acts(SHOW_STEPS_METHOD), "the first", z.unknown()), g.follow(acts(SHOW_STEPS_METHOD), "sent before the first returned", z.unknown())]);
				await g.follow(reads(SHOW_STEPS_METHOD), "a read in the group", z.unknown());
				await g.follow(acts(SHOW_STEPS_METHOD), "the last", z.unknown());
			});
			expect(sent.map(({ method, under }) => [method, under])).toEqual([
				[SHOW_STEPS_METHOD, undefined],
				[SHOW_STEPS_METHOD, ACTION_BEGIN],
				[SHOW_STEPS_METHOD, GROUP_PLACE],
				[SHOW_STEPS_METHOD, undefined],
				[SHOW_STEPS_METHOD, GROUP_PLACE],
			]);
			expect(
				sent.some((envelope) => "seqPath" in envelope || envelope.method === ACTION_BEGIN),
				"a call doesn't state its own path, and a group doesn't send the handshake",
			).toBe(false);
		} finally {
			globalThis.fetch = fetchWas;
			newPage();
		}
	});
});

describe("a server that does not respond", () => {
	// A page holds when the site last responded and whether a timeout marked the site unreachable. Each case starts from
	// a page that doesn't hold either, and sets up its own situation.
	beforeEach(() => {
		newPage();
		document.head.innerHTML = "";
		serveThePage();
	});

	// A request without a response doesn't indicate a fault in the request. The page reports the server as unreachable
	// and reads what the device holds. Every other failure, including an error the server returns, remains a fault.
	it("raises ServerUnreachable when the request cannot be made, and isServerUnreachable finds it through a chain of causes", async () => {
		const fetchWas = globalThis.fetch;
		globalThis.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
		try {
			const conduit = installServedConduit("", requirementsOfCall, heldOwnRootActions);
			const err = await conduit.follow(acts(SHOW_STEPS_METHOD), "test", z.unknown()).then(
				() => undefined,
				(e: unknown) => e,
			);
			expect(err).toBeInstanceOf(ServerUnreachable);
			expect(isServerUnreachable(err)).toBe(true);
			expect(isServerUnreachable(new Error("wrapped", { cause: err }))).toBe(true);
			expect(String((err as Error).message)).toContain(`/rpc/${SHOW_STEPS_METHOD}`);
		} finally {
			globalThis.fetch = fetchWas;
		}
	});

	it("detects the server not responding in a failure from another bundle's copy of the conduit", async () => {
		// A second bundle loads its own copy of the wire module, so its conduit throws its own ServerUnreachable class.
		const otherBundle: typeof import("@haibun/core/lib/rpc-wire.js") = await import(/* @vite-ignore */ BUNDLE_COPY);
		expect(otherBundle.ServerUnreachable).not.toBe(ServerUnreachable);
		expect(isServerUnreachable(new Error("wrapped", { cause: new otherBundle.ServerUnreachable(HANDSHAKE_PATH, new TypeError("Failed to fetch")) }))).toBe(true);
		expect(isServerUnreachable(new Error("refused"))).toBe(false);
	});

	it("fails a call to a path the server doesn't serve with the server's status and text, and throws the error of a refusal actuality returns", async () => {
		const fetchWas = globalThis.fetch;
		try {
			globalThis.fetch = () => Promise.resolve(new Response("404 Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=UTF-8" } }));
			await expect(installServedConduit("", requirementsOfCall, heldOwnRootActions).follow(reads(SHOW_STEPS_METHOD), "test", z.unknown())).rejects.toThrow(
				notFromActuality(SHOW_STEPS_METHOD, 404, "text/plain; charset=UTF-8", "404 Not Found").error,
			);
			globalThis.fetch = () => Promise.resolve(rpcAnswer({ ok: false, error: "no such step", remedy: callAgain(SHOW_STEPS_METHOD), verdict: VERDICT.refuted }, 422));
			await expect(installServedConduit("", requirementsOfCall, heldOwnRootActions).follow(reads(SHOW_STEPS_METHOD), "test", z.unknown())).rejects.toThrow("no such step");
		} finally {
			globalThis.fetch = fetchWas;
		}
	});

	it("states what the page was doing ahead of actuality's refusal, and keeps the refusal's remedy", async () => {
		const fetchWas = globalThis.fetch;
		const remedy = { do: "request", action: `Read:${Access.confidential}` } as const;
		try {
			globalThis.fetch = () =>
				Promise.resolve(rpcAnswer({ ok: false, error: `${SHOW_STEPS_METHOD}: capability Read:${Access.confidential} required`, remedy, verdict: VERDICT.refuted }, 403));
			const refused = await installServedConduit("", requirementsOfCall, heldOwnRootActions)
				.follow(reads(SHOW_STEPS_METHOD), "read Note:n1", z.unknown())
				.catch((err: unknown) => refusalCarried(err));
			expect(refused).toMatchObject({ error: `read Note:n1: ${SHOW_STEPS_METHOD}: capability Read:${Access.confidential} required`, remedy });
		} finally {
			globalThis.fetch = fetchWas;
		}
	});

	it("releases the page's authority where actuality refuses it for failing verification, as for a revoked authority", async () => {
		const fetchWas = globalThis.fetch;
		const HELD = "Stepper:held";
		await openPageAuthority(undefined, [HELD]);
		try {
			globalThis.fetch = () => Promise.resolve(rpcAnswer(authorityRefusal("the presented authority failed verification: revoked"), REFUSED_INVOCATION));
			await expect(installServedConduit("", requirementsOfCall, heldOwnRootActions).follow(reads(SHOW_STEPS_METHOD), "test", z.unknown())).rejects.toThrow("revoked");
			expect(pageMay(HELD), "the page doesn't hold the authority actuality refused").toBe(false);
		} finally {
			globalThis.fetch = fetchWas;
		}
	});

	it("records when the server last responded, and doesn't record a time where the server never responded", async () => {
		const fetchWas = globalThis.fetch;
		newPage();
		serveThePage();
		globalThis.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
		try {
			await expect(installServedConduit("", requirementsOfCall, heldOwnRootActions).follow(acts(SHOW_STEPS_METHOD), "test", z.unknown())).rejects.toThrow();
			expect(serverLastRespondedAt(), "a page that hasn't reached a server doesn't hold such a time").toBeUndefined();
			// The second part starts a new page, so the state the first part left doesn't affect it.
			newPage();
			serveThePage();
			// An error the server returns still counts as a response, so a reader sees that the page reached the server.
			globalThis.fetch = () => Promise.resolve(rpcAnswer({ error: "no such step", remedy: callAgain(SHOW_STEPS_METHOD), verdict: VERDICT.refuted }, 422));
			const before = Date.now();
			await expect(installServedConduit("", requirementsOfCall, heldOwnRootActions).follow(acts(SHOW_STEPS_METHOD), "test", z.unknown())).rejects.toThrow();
			expect(serverLastRespondedAt() ?? 0).toBeGreaterThanOrEqual(before);
		} finally {
			globalThis.fetch = fetchWas;
			newPage();
		}
	});

	it("reports a server that accepts a request without responding as unreachable, at the timeout", async () => {
		// A call that doesn't receive a response or a refusal would leave the calling view empty without a reason, and the
		// reading wouldn't fall back to what the device holds. The timeout bounds that call.
		const fetchWas = globalThis.fetch;
		setHydration({ settings: servedWith({ responseTimeoutMs: 40 }) });
		hydrateFromDom();
		let taken = 0;
		globalThis.fetch = fakeFetch((_url, init) => {
			taken += 1;
			// The fake accepts the call and doesn't respond, as a stopped site does. The promise settles only when the timeout
			// aborts it.
			return new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "TimeoutError")), { once: true }));
		});
		try {
			const began = Date.now();
			const err = await installServedConduit("", requirementsOfCall, heldOwnRootActions)
				.follow(acts(SHOW_STEPS_METHOD), "test", z.unknown())
				.then(
					() => undefined,
					(e: unknown) => e,
				);
			expect(taken, "the call was made").toBeGreaterThan(0);
			expect(err, "and reported as the site not responding, so a reading falls back to what the device holds").toBeInstanceOf(ServerUnreachable);
			expect(Date.now() - began, "within the timeout the deployment set, instead of never").toBeLessThan(4000);
		} finally {
			globalThis.fetch = fetchWas;
			document.head.innerHTML = "";
		}
	});

	it("continues an act past the timeout where the host responds to the handshake, since the host is running the act", async () => {
		const fetchWas = globalThis.fetch;
		setHydration({ settings: servedWith({ responseTimeoutMs: 30 }) });
		hydrateFromDom();
		// The act's response follows the handshake, which the page sends only once the act passes the timeout, as a step that reads a
		// cold reasoner on a loaded host responds after the timeout.
		const handshake = Promise.withResolvers<void>();
		globalThis.fetch = fakeFetch((url) => {
			if (!String(url).endsWith(HANDSHAKE_PATH)) return handshake.promise.then(() => rpcAnswer({ ok: true }, 200));
			handshake.resolve();
			return Promise.resolve(rpcAnswer(hostHandshake(0, "did:site:0"), 200));
		});
		try {
			expect(await installServedConduit("", requirementsOfCall, heldOwnRootActions).follow(acts(SHOW_STEPS_METHOD), "test", z.unknown()), "the act's response").toEqual({
				ok: true,
			});
		} finally {
			globalThis.fetch = fetchWas;
			document.head.innerHTML = "";
		}
	});

	it("keeps the timeout on a call a reader's signal can stop, and states a stopped call as stopped, not as the site unreachable", async () => {
		const fetchWas = globalThis.fetch;
		setHydration({ settings: servedWith({ responseTimeoutMs: 40 }) });
		hydrateFromDom();
		// As fetch does, the fake refuses a call whose signal stopped before it, and a call whose signal stops while it waits.
		globalThis.fetch = fakeFetch(
			(_url, init) =>
				new Promise((_resolve, reject) => {
					if (init?.signal?.aborted) reject(init.signal.reason);
					init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
				}),
		);
		const outcome = (signal: AbortSignal) =>
			installServedConduit("", requirementsOfCall, heldOwnRootActions)
				.follow(reads(SHOW_STEPS_METHOD), "test", z.unknown(), signal)
				.then(
					() => undefined,
					(e: unknown) => e,
				);
		try {
			expect(await outcome(new AbortController().signal), "a signal the reader doesn't use leaves the timeout").toBeInstanceOf(ServerUnreachable);
			newPage();
			setHydration({ settings: servedWith({ responseTimeoutMs: 60_000 }) });
			hydrateFromDom();
			const reader = new AbortController();
			const stopped = outcome(reader.signal);
			reader.abort();
			expect(await stopped, "the reader stopped the call").not.toBeInstanceOf(ServerUnreachable);
		} finally {
			globalThis.fetch = fetchWas;
			document.head.innerHTML = "";
		}
	});

	it("reports a server whose response stalls after its headers as unreachable, since the timeout bounds the whole response", async () => {
		// A timeout while the body arrives reports the server as not responding, as a timeout before the headers does. An
		// aborted request would otherwise reach the page as a fault.
		const fetchWas = globalThis.fetch;
		setHydration({ settings: servedWith({ responseTimeoutMs: 40 }) });
		hydrateFromDom();
		globalThis.fetch = fakeFetch((_url, init) => {
			const stalled = new ReadableStream<Uint8Array>({
				start: (controller) => init?.signal?.addEventListener("abort", () => controller.error(new DOMException("The user aborted a request.", "AbortError")), { once: true }),
			});
			return Promise.resolve(new Response(stalled, { status: 200, headers: { "content-type": "application/json" } }));
		});
		try {
			const err = await installServedConduit("", requirementsOfCall, heldOwnRootActions)
				.follow(acts(SHOW_STEPS_METHOD), "test", z.unknown())
				.then(
					() => undefined,
					(e: unknown) => e,
				);
			expect(err, "a stalled response reports the server as not responding").toBeInstanceOf(ServerUnreachable);
		} finally {
			globalThis.fetch = fetchWas;
			document.head.innerHTML = "";
		}
	});

	it("applies the timeout to a request the page awaits and doesn't apply one to a stream, which stays open while actuality writes to it", async () => {
		const fetchWas = globalThis.fetch;
		setHydration({ settings: servedWith({ responseTimeoutMs: 30 }) });
		hydrateFromDom();
		const bounds: Array<boolean> = [];
		globalThis.fetch = fakeFetch((url, init) => {
			bounds.push(init?.signal !== undefined);
			return new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")), { once: true }));
		});
		try {
			await expect(installServedConduit("", requirementsOfCall, heldOwnRootActions).follow(acts(SHOW_STEPS_METHOD), "a read the page awaits", z.unknown())).rejects.toThrow();
			expect(bounds.at(-1), "a read the page awaits carries a timeout").toBe(true);
			// The call that opens an action carries a timeout like any other awaited call. This part starts a page that
			// hasn't found the site unreachable.
			newPage();
			serveThePage();
			const awaited = bounds.length;
			const streaming = installServedConduit("", requirementsOfCall, heldOwnRootActions)
				.followStream(acts(SHOW_STEPS_METHOD), () => undefined, { why: "actuality's own stream" })
				// The stream stays open until the test ends, and its end at teardown is the test's, not a failure it reads.
				.catch((endedAtTeardown: unknown) => endedAtTeardown);
			await vi.waitFor(() => expect(bounds.length, "the stream's request").toBeGreaterThan(awaited));
			expect(bounds.at(-1), "and a stream doesn't carry one, so a timeout doesn't close it while actuality writes to it").toBe(false);
			void streaming;
		} finally {
			globalThis.fetch = fetchWas;
			document.head.innerHTML = "";
		}
	});

	it("issues one request per retry interval, not one per read, so concurrent reads fall back instead of each timing out", async () => {
		const fetchWas = globalThis.fetch;
		newPage();
		setHydration({ settings: servedWith({ responseTimeoutMs: 60 }) });
		hydrateFromDom();
		let made = 0;
		globalThis.fetch = fakeFetch((_url, init) => {
			made += 1;
			return new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")), { once: true }));
		});
		try {
			const conduit = installServedConduit("", requirementsOfCall, heldOwnRootActions);
			await expect(conduit.follow(reads(SHOW_STEPS_METHOD), "the first read", z.unknown())).rejects.toThrow();
			const afterFirst = made;
			const began = Date.now();
			await Promise.all(Array.from({ length: 8 }, () => expect(conduit.follow(reads(SHOW_STEPS_METHOD), "a view reading", z.unknown())).rejects.toThrow()));
			expect(made, "the following reads didn't call fetch, since the first read's timeout stands for them").toBe(afterFirst);
			expect(Date.now() - began, "so they didn't wait for the timeout again").toBeLessThan(60);
		} finally {
			globalThis.fetch = fetchWas;
			newPage();
			document.head.innerHTML = "";
		}
	});

	it("issues a request again after the retry interval, so a server that recovers is detected", async () => {
		const fetchWas = globalThis.fetch;
		newPage();
		setHydration({ settings: servedWith({ responseTimeoutMs: 40 }) });
		hydrateFromDom();
		let made = 0;
		// The fake accepts the call and doesn't respond, so the timeout marks the site unreachable.
		globalThis.fetch = fakeFetch((_url, init) => {
			made += 1;
			return new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")), { once: true }));
		});
		try {
			const conduit = installServedConduit("", requirementsOfCall, heldOwnRootActions);
			await expect(conduit.follow(reads(SHOW_STEPS_METHOD), "the first read", z.unknown())).rejects.toThrow();
			expect(made).toBe(1);
			await expect(conduit.follow(reads(SHOW_STEPS_METHOD), "a read within the span", z.unknown())).rejects.toThrow();
			expect(made, "the page doesn't call the site within the span, since the first call's timeout stands for it").toBe(1);
			vi.useFakeTimers({ toFake: ["Date"] });
			vi.setSystemTime(Date.now() + UNREACHABLE_RETRY_AFTER_MS);
			await expect(conduit.follow(reads(SHOW_STEPS_METHOD), "a read after it", z.unknown())).rejects.toThrow();
			expect(made, "and the page calls the site again after the span").toBe(2);
		} finally {
			vi.useRealTimers();
			globalThis.fetch = fetchWas;
			newPage();
			document.head.innerHTML = "";
		}
	});

	it("issues an act within that span, since a reader requested the act and a read's timeout isn't its result", async () => {
		// A question a reader types into the ask pane reaches the server even where a view's read timed out a moment
		// before. The page would otherwise refuse to send the reader's question.
		const fetchWas = globalThis.fetch;
		newPage();
		setHydration({ settings: servedWith({ responseTimeoutMs: 40 }) });
		hydrateFromDom();
		const asked: string[] = [];
		globalThis.fetch = fakeFetch((url, init) => {
			asked.push(new URL(String(url)).pathname);
			return new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")), { once: true }));
		});
		try {
			const conduit = installServedConduit("", requirementsOfCall, heldOwnRootActions);
			await expect(conduit.follow(reads(SHOW_STEPS_METHOD), "a view reading", z.unknown())).rejects.toThrow();
			const afterRead = asked.length;
			await expect(conduit.follow(acts("chatWithContext"), "the reader's question", z.unknown())).rejects.toThrow();
			expect(asked.slice(afterRead), "the page sent the act, then the handshake at the timeout").toEqual(["/rpc/chatWithContext", HANDSHAKE_PATH]);
		} finally {
			globalThis.fetch = fetchWas;
			newPage();
			document.head.innerHTML = "";
		}
	});

	it("issues a request again immediately after one the network refused, since that failure doesn't need a wait", async () => {
		const fetchWas = globalThis.fetch;
		let made = 0;
		globalThis.fetch = fakeFetch(() => {
			made += 1;
			return Promise.reject(new TypeError("Failed to fetch"));
		});
		try {
			const conduit = installServedConduit("", requirementsOfCall, heldOwnRootActions);
			await expect(conduit.follow(acts(SHOW_STEPS_METHOD), "the first read", z.unknown())).rejects.toThrow();
			await expect(conduit.follow(acts(SHOW_STEPS_METHOD), "the read after it", z.unknown())).rejects.toThrow();
			expect(made, "each call reached fetch, since the network refusal returned at once").toBeGreaterThan(1);
		} finally {
			globalThis.fetch = fetchWas;
			newPage();
		}
	});

	it("reports a request the caller aborted as the caller's, not as an unreachable server", async () => {
		const fetchWas = globalThis.fetch;
		setHydration({ settings: SERVED_SETTINGS });
		hydrateFromDom();
		const requested = Promise.withResolvers<void>();
		globalThis.fetch = fakeFetch((url, init) => {
			requested.resolve();
			// The fake responds to the call that opens an action. It accepts the streamed read and doesn't respond, so only
			// the reader's abort settles that read.
			return new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("stopped", "AbortError")), { once: true }));
		});
		try {
			const stopping = new AbortController();
			const following = installServedConduit("", requirementsOfCall, heldOwnRootActions)
				.followStream(acts(SHOW_STEPS_METHOD), () => undefined, { why: "a reader reading", signal: stopping.signal })
				.then(
					() => undefined,
					(e: unknown) => e,
				);
			await requested.promise;
			stopping.abort();
			const err = await following;
			expect(err, "a reader's abort doesn't show whether the site responds").not.toBeInstanceOf(ServerUnreachable);
		} finally {
			globalThis.fetch = fetchWas;
			document.head.innerHTML = "";
		}
	});

	it("an error the server returns isn't unreachability", async () => {
		const fetchWas = globalThis.fetch;
		globalThis.fetch = () => Promise.resolve(rpcAnswer({ error: "no such step", remedy: callAgain(SHOW_STEPS_METHOD), verdict: VERDICT.refuted }, 422));
		try {
			const err = await installServedConduit("", requirementsOfCall, heldOwnRootActions)
				.follow(acts(SHOW_STEPS_METHOD), "test", z.unknown())
				.then(
					() => undefined,
					(e: unknown) => e,
				);
			expect(isServerUnreachable(err)).toBe(false);
		} finally {
			globalThis.fetch = fetchWas;
		}
	});
});
