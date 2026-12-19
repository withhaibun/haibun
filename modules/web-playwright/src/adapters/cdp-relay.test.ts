/**
 * The relay between Playwright and a person's extension: the relay's tab model handles Playwright's CDP where it can, and
 * carries the rest to the extension as chrome.* calls; the extension's results and events come back. One extension and
 * one CDP client at a time, and a browser to drive only while one is attached.
 */
import { describe, it, expect } from "vitest";
import {
	ATTACHED_AGAIN,
	BROWSER_ALREADY_ATTACHED,
	BrowserRelay,
	CDP_CLIENT_DRIVING,
	ENDED_ATTACHMENT,
	NO_BROWSER_TO_DRIVE,
	PLAYWRIGHT_CLIENT_CLOSED,
	RESULTS_WITHOUT_BROWSER,
	extensionDisconnected,
	resultForUnsentCommand,
	senderNotHolder,
} from "./cdp-relay.js";
import { browserWideWithoutTab } from "./browser-model.js";
import type { TRelayMessage } from "./relay-wire.js";
import type { CDPMessage } from "./browser-model.js";

const TAB = { id: 7, index: 0, windowId: 1, active: true, pinned: false, url: "http://example.com/" };

const HOLDER = "did:key:zExtension";

/** An extension `holder` attached, held by the relay: what the relay sent it, and a way to end the attachment. */
function attached(relay: BrowserRelay, holder = HOLDER) {
	const sent: TRelayMessage[] = [];
	const ending = new AbortController();
	const held = relay.attach(
		(message) => void sent.push(message),
		ending.signal,
		() => undefined,
		holder,
	);
	return { sent, end: () => ending.abort(), held };
}

/** Playwright's side: what the relay sent it, a CDP command to send, and closing its client. */
function driven(relay: BrowserRelay) {
	const received: CDPMessage[] = [];
	let closed: string | undefined;
	const transport = relay.transport();
	transport.onmessage = (message) => void received.push(message as CDPMessage);
	transport.onclose = (reason) => void (closed = reason);
	return {
		received,
		send: (id: number, method: string, params?: object, sessionId?: string) => transport.send({ id, method, params, sessionId }),
		close: () => transport.close(),
		closed: () => closed,
	};
}

/** Let the relay's awaited handoffs run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the browser relay", () => {
	it("takes a tab's removal and a debugger's detachment as the browser reports them, with each second and third argument beside the first", () => {
		const relay = new BrowserRelay(() => undefined);
		const first = attached(relay);
		relay.receive([{ method: "chrome.tabs.onCreated", params: [TAB] }], HOLDER);
		expect(() => relay.receive([{ method: "chrome.tabs.onRemoved", params: [7, { windowId: 1, isWindowClosing: false }] }], HOLDER)).not.toThrow();
		expect(() => relay.receive([{ method: "chrome.debugger.onDetach", params: [{ tabId: 7 }, "canceled_by_user", undefined] }], HOLDER)).not.toThrow();
		first.end();
	});

	it("doesn't drive a browser while one isn't attached, and holds one extension at a time", async () => {
		const reported: unknown[] = [];
		const relay = new BrowserRelay((e) => void reported.push(e));
		expect(() => relay.transport()).toThrow(NO_BROWSER_TO_DRIVE);
		const first = attached(relay);
		await expect(
			relay.attach(
				() => undefined,
				new AbortController().signal,
				() => undefined,
				"did:key:zAnother",
			),
		).rejects.toThrow(BROWSER_ALREADY_ATTACHED);
		driven(relay);
		expect(() => relay.transport(), "and one CDP client").toThrow(CDP_CLIENT_DRIVING);
		first.end();
		await first.held;
		expect(() => relay.transport(), "the attachment ended").toThrow(NO_BROWSER_TO_DRIVE);
		expect(reported.map(String), "ended before its handshake, which is reported").toEqual([
			"Error: the extension disconnected before it finished its first report of its tabs: the extension ended its attachment",
		]);
	});

	it("returns Playwright's results once the extension's first report ends, attaching its tabs and forwarding the rest", async () => {
		const reported: unknown[] = [];
		const relay = new BrowserRelay((e) => void reported.push(e));
		expect(relay.attachment(), "the relay doesn't hold an attachment before an extension attaches").toEqual({ attached: false, tabs: [] });
		const extension = attached(relay);
		const playwright = driven(relay);
		playwright.send(1, "Browser.getVersion");
		await settle();
		expect(playwright.received, "the relay doesn't return a result before the handshake").toEqual([]);
		relay.receive(
			[
				{ method: "chrome.tabs.onCreated", params: [TAB] },
				{ method: "extension.initialized", params: [] },
			],
			HOLDER,
		);
		await settle();
		expect(playwright.received[0]).toMatchObject({ id: 1, result: { protocolVersion: "1.3" } });

		playwright.send(2, "Target.setAutoAttach", { autoAttach: true });
		await settle();
		expect(extension.sent[0], "the relay attaches the tab in its model").toEqual({ id: 1, method: "chrome.debugger.attach", params: [{ tabId: 7 }, "1.3"] });
		relay.receive([{ id: 1, result: {} }], HOLDER);
		await settle();
		expect(extension.sent[1]).toEqual({ id: 2, method: "chrome.debugger.sendCommand", params: [{ tabId: 7 }, "Target.getTargetInfo"] });
		relay.receive([{ id: 2, result: { targetInfo: { targetId: "T7", type: "page" } } }], HOLDER);
		await settle();
		expect(playwright.received).toContainEqual({
			method: "Target.attachedToTarget",
			params: { sessionId: "pw-tab-1", targetInfo: { targetId: "T7", type: "page", attached: true }, waitingForDebugger: false },
		});
		expect(playwright.received).toContainEqual({ id: 2, result: {} });
		expect(relay.attachment(), "what the relay holds: the holder, and the tab it drives").toEqual({
			attached: true,
			holder: HOLDER,
			tabs: [{ id: TAB.id, url: TAB.url, attached: true }],
		});

		playwright.send(3, "Runtime.evaluate", { expression: "1+1" }, "pw-tab-1");
		await settle();
		expect(extension.sent[2], "a tab's command reaches its tab").toEqual({
			id: 3,
			method: "chrome.debugger.sendCommand",
			params: [{ tabId: 7 }, "Runtime.evaluate", { expression: "1+1" }],
		});
		relay.receive(
			[
				{ id: 3, result: { result: { value: 2 } } },
				{ method: "chrome.debugger.onEvent", params: [{ tabId: 7 }, "Page.loadEventFired", { timestamp: 1 }] },
			],
			HOLDER,
		);
		await settle();
		expect(playwright.received).toContainEqual({ id: 3, sessionId: "pw-tab-1", result: { result: { value: 2 } } });
		expect(playwright.received, "a tab's event reaches Playwright on the tab's session").toContainEqual({
			sessionId: "pw-tab-1",
			method: "Page.loadEventFired",
			params: { timestamp: 1 },
		});
		expect(reported).toEqual([]);
		extension.end();
		await extension.held;
	});

	it("carries the extension's refusal of a command to Playwright, and ends Playwright's side with the attachment", async () => {
		const reported: unknown[] = [];
		const relay = new BrowserRelay((e) => void reported.push(e));
		const extension = attached(relay);
		const playwright = driven(relay);
		relay.receive([{ method: "extension.initialized", params: [] }], HOLDER);
		playwright.send(1, "Storage.getCookies");
		await settle();
		expect(playwright.received[0], "a browser command without an attached tab is refused").toMatchObject({
			id: 1,
			error: { message: browserWideWithoutTab("Storage.getCookies") },
		});
		expect(() => relay.receive([{ id: 99, result: {} }], HOLDER), "a result for a command never sent").toThrow(resultForUnsentCommand(99));
		expect(() => relay.receive([{ method: "extension.initialized", params: [] }], "did:key:zAnother"), "another key that may attach doesn't speak for it").toThrow(
			senderNotHolder("did:key:zAnother"),
		);
		extension.end();
		await extension.held;
		expect(playwright.closed(), "Playwright's side closes with the extension's attachment").toMatch(extensionDisconnected(ENDED_ATTACHMENT));
		expect(() => relay.receive([{ method: "extension.initialized", params: [] }], HOLDER), "and a browser isn't attached to send results").toThrow(RESULTS_WITHOUT_BROWSER);
	});

	it("ends a holder's attachment when that holder attaches again, and refuses a caller that didn't prove a key", async () => {
		const relay = new BrowserRelay(() => undefined);
		const first = attached(relay);
		const playwright = driven(relay);
		const again = attached(relay);
		await first.held;
		expect(playwright.closed(), "Playwright's side of the first is closed").toBe(extensionDisconnected(ATTACHED_AGAIN));
		expect(() => driven(relay), "and the second is driven").not.toThrow();
		await expect(
			relay.attach(
				() => undefined,
				new AbortController().signal,
				() => undefined,
				undefined,
			),
		).rejects.toThrow(BROWSER_ALREADY_ATTACHED);
		again.end();
		await again.held;
	});

	it("keeps the attachment when Playwright's client closes, and sends the extension a detach of the debugger from the tab it drove", async () => {
		const relay = new BrowserRelay(() => undefined);
		const extension = attached(relay);
		const playwright = driven(relay);
		relay.receive(
			[
				{ method: "chrome.tabs.onCreated", params: [TAB] },
				{ method: "extension.initialized", params: [] },
			],
			HOLDER,
		);
		playwright.send(1, "Target.setAutoAttach", { autoAttach: true });
		await settle();
		relay.receive([{ id: 1, result: {} }], HOLDER);
		await settle();
		relay.receive([{ id: 2, result: { targetInfo: { targetId: "T7", type: "page" } } }], HOLDER);
		await settle();
		playwright.close();
		await settle();
		expect(playwright.closed(), "Playwright's side closes").toBe(PLAYWRIGHT_CLIENT_CLOSED);
		expect(extension.sent.at(-1), "the debugger leaves the tab").toEqual({ id: 3, method: "chrome.debugger.detach", params: [{ tabId: TAB.id }] });
		expect(relay.attachment(), "and the extension stays attached, its tab in the model").toEqual({
			attached: true,
			holder: HOLDER,
			tabs: [{ id: TAB.id, url: TAB.url, attached: false }],
		});
		expect(() => driven(relay), "so the next client drives it").not.toThrow();
		extension.end();
		await extension.held;
	});
});
