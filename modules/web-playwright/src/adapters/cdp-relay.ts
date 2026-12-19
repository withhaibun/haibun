/**
 * Copyright (c) Microsoft Corporation.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * Derived from Playwright 7b4b3b0828, packages/playwright-core/src/tools/mcp/cdpRelay.ts: the dispatch of
 * `CDPRelayServer` (`_handlePlaywrightMessage`, `_sendToCDPClient`, with `_handleCDPCommand` in the protocol's table) and of `ExtensionConnection`
 * (its commands and their results). Changed: formatted to haibun's style; its notes rewritten; the WebSocket server,
 * its two endpoints, the spawn of a local Chrome, the connect page, the browser registry, the connection timeout and
 * `debug` are dropped. Playwright's side is a `ConnectOverCDPTransport` in the instance's process, and the extension's side
 * is the call that holds it (`attach`) and the calls that carry its results (`receive`). `any` is typed as `unknown`.
 */

import * as z from "zod";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import type { ConnectOverCDPTransport } from "playwright";
import { ExtensionProtocolV2 } from "./cdp-relay-v2.js";
import type { CDPMessage } from "./browser-model.js";
import { EXTENSION_COMMAND, type TRelayMessage } from "./relay-wire.js";
import type { Tab, TBrowserRelay } from "../ports.js";
import { TabSchema, type TRelayAttachment } from "../domains/relay.js";

const CDPCommandSchema = z.object({ id: z.number(), sessionId: z.string().optional(), method: z.string(), params: z.unknown().optional() });
type CDPCommand = z.infer<typeof CDPCommandSchema>;

type TPending = { resolve: (result: unknown) => void; reject: (error: Error) => void; error: Error };
type TExtension = {
	emit: (message: TRelayMessage) => void;
	holder: string | undefined;
	pending: Map<number, TPending>;
	lastId: number;
	protocol: ExtensionProtocolV2;
	end: (reason: string) => void;
};

/**
 * A browser a person runs, driven through their extension: Playwright sends CDP to the relay, which handles what its tab
 * model holds and carries the rest to the extension as the chrome.* calls that do it. The relay holds one extension at a
 * time, for as long as the call that attached it stays open, and one CDP client drives it. The holder that attached it may
 * attach again, which ends the attachment it held: the server sees a call's end only once its connection closes, so
 * an extension that ends its attachment and attaches again may arrive first.
 */
/** The refusal for an attach while another browser is held: the relay holds one extension at a time. */
export const BROWSER_ALREADY_ATTACHED = "a browser is already attached, and the relay accepts only one extension at a time";
/** The reason an attachment ends when its holder attaches again. */
export const ATTACHED_AGAIN = "the extension attached again";
/** The reason an attachment ends when its extension ends it. */
export const ENDED_ATTACHMENT = "the extension ended its attachment";
/** The refusal for a result that arrives while no browser is attached. */
export const RESULTS_WITHOUT_BROWSER = "the relay received results but no browser is attached";
/** The refusal for a call to drive a browser while none is attached. */
export const NO_BROWSER_TO_DRIVE = "no browser is attached, so there is no browser to drive. Attach a browser through its extension first.";
/** The refusal for a second CDP client while the attached browser has one. */
export const CDP_CLIENT_DRIVING = "the attached browser already has a CDP client driving it, and the relay accepts only one";
/** The reason an attachment's Playwright client gives when it closes. */
export const PLAYWRIGHT_CLIENT_CLOSED = "Playwright's client closed";

/** The message a client sees when its extension ends, with the reason the attachment ended. */
export const extensionDisconnected = (reason: string): string => `Extension disconnected: ${reason}`;

/** The refusal for a result from a caller other than the holder that attached the browser. */
export const senderNotHolder = (sender: string): string => `${sender} isn't the caller that attached the browser, so the relay doesn't accept results from it`;

/** The refusal for a result whose command the relay didn't send, or whose result it already received. */
export const resultForUnsentCommand = (id: number): string => `a result arrived for command ${id}, which the relay didn't send or has already received a result for`;

export class BrowserRelay implements TBrowserRelay {
	private extension: TExtension | undefined;
	private cdpClient: ConnectOverCDPTransport | undefined;

	constructor(private readonly onError: (error: unknown) => void) {}

	/** What the relay holds: the extension attached, the key that attached it, and its tabs. */
	attachment(): TRelayAttachment {
		const extension = this.extension;
		if (!extension) return { attached: false, tabs: [] };
		return { attached: true, ...(extension.holder ? { holder: extension.holder } : {}), tabs: extension.protocol.model.tabs() };
	}

	/** Holds one extension, attached by `holder`, until `signal` aborts or the extension ends it: `emit` sends each command
	 *  for it, and `held` runs once the relay holds it. Another holder's extension is refused while one is held. */
	async attach(emit: (message: TRelayMessage) => void, signal: AbortSignal, held: () => void, holder: string | undefined): Promise<void> {
		const attached = this.extension;
		if (attached && (holder === undefined || attached.holder !== holder)) throw new Error(BROWSER_ALREADY_ATTACHED);
		if (attached) this.detach(attached, ATTACHED_AGAIN);
		const ended = Promise.withResolvers<string>();
		const extension: TExtension = {
			emit,
			holder,
			pending: new Map(),
			lastId: 0,
			protocol: new ExtensionProtocolV2((method, params) => this.command(method, params), this.onError),
			end: (reason) => ended.resolve(reason),
		};
		this.extension = extension;
		held();
		if (signal.aborted) ended.resolve(ENDED_ATTACHMENT);
		else signal.addEventListener("abort", () => ended.resolve(ENDED_ATTACHMENT), { once: true });
		this.detach(extension, await ended.promise);
	}

	/** What the attached extension sends: the result of each command the relay sent it, and the chrome events of its tabs.
	 *  Only the holder that attached it sends them, so another key that may attach doesn't speak for its extension. */
	receive(messages: readonly TRelayMessage[], sender: string | undefined): void {
		const extension = this.extension;
		if (!extension) throw new Error(RESULTS_WITHOUT_BROWSER);
		if (sender !== extension.holder) throw new Error(senderNotHolder(sender === undefined ? "an unsigned call" : sender));
		for (const message of messages) {
			if (message.id !== undefined) {
				const pending = extension.pending.get(message.id);
				if (!pending) throw new Error(resultForUnsentCommand(message.id));
				extension.pending.delete(message.id);
				if (message.error) {
					pending.error.message = message.error;
					pending.reject(pending.error);
				} else pending.resolve(message.result);
			} else if (message.method) extension.protocol.handleExtensionEvent(message.method, message.params);
		}
	}

	/** Playwright's side: the transport of `connectOverCDP` to the attached browser. */
	transport(): ConnectOverCDPTransport {
		const extension = this.extension;
		if (!extension) throw new Error(NO_BROWSER_TO_DRIVE);
		if (this.cdpClient) throw new Error(CDP_CLIENT_DRIVING);
		// Playwright's client is held while actuality's steps act in the attached browser. Its closing takes the debugger
		// off the tabs and keeps the attachment, so the next client drives them again.
		const client: ConnectOverCDPTransport = {
			send: (message) => void this.handlePlaywrightMessage(extension, CDPCommandSchema.parse(message)),
			close: () => {
				if (this.cdpClient !== client) return;
				this.cdpClient = undefined;
				client.onclose?.(PLAYWRIGHT_CLIENT_CLOSED);
				void extension.protocol.model.disconnectOverCDP();
			},
		};
		this.cdpClient = client;
		extension.protocol.model.connectOverCDP((message) => client.onmessage?.(message));
		return client;
	}

	/** Every tab open in the attached browser, as the extension lists it. */
	async listTabs(): Promise<Tab[]> {
		return z.array(TabSchema).parse(await this.command("chrome.tabs.query", [{}]));
	}

	/** A tab's title, its address and the text its page shows, read by the extension without the debugger. */
	async readTab(tabId: number): Promise<unknown> {
		return await this.command(EXTENSION_COMMAND.readTab, [tabId]);
	}

	/** Opens a tab at `url`, which the relay may then drive as it drives a tab it creates. */
	async openTab(url: string): Promise<Tab> {
		const tab = TabSchema.parse(await this.command("chrome.tabs.create", [{ url }]));
		this.extension?.protocol.model.onTabCreated(tab);
		return tab;
	}

	/** Closes a tab of the attached browser. */
	async closeTab(tabId: number): Promise<void> {
		await this.command("chrome.tabs.remove", [tabId]);
	}

	private command(method: string, params: unknown): Promise<unknown> {
		const extension = this.extension;
		if (!extension) throw new Error("no browser is attached, so the command can't be sent. Attach a browser through its extension first.");
		const id = ++extension.lastId;
		extension.emit({ id, method, params });
		const error = new Error(`Protocol error: ${method}`);
		return new Promise((resolve, reject) => {
			extension.pending.set(id, { resolve, reject, error });
		});
	}

	/** Ends an attachment: the call that holds it returns, its commands are refused, and Playwright's side is closed. */
	private detach(extension: TExtension, reason: string): void {
		if (this.extension !== extension) return;
		this.extension = undefined;
		extension.end(reason);
		for (const pending of extension.pending.values()) pending.reject(new Error(reason));
		extension.pending.clear();
		extension.protocol.onExtensionDisconnect(reason);
		const client = this.cdpClient;
		this.cdpClient = undefined;
		client?.onclose?.(extensionDisconnected(reason));
	}

	private async handlePlaywrightMessage(extension: TExtension, message: CDPCommand): Promise<void> {
		const { id, sessionId, method, params } = message;
		try {
			// The relay holds a CDP command until the extension's first report of its tabs ends.
			await extension.protocol.ready();
			const result = await extension.protocol.handleCDPCommand(method, params, sessionId);
			this.sendToCDPClient({ id, sessionId, result });
		} catch (e) {
			this.sendToCDPClient({ id, sessionId, error: { message: errorDetail(e) } });
		}
	}

	private sendToCDPClient(message: CDPMessage): void {
		this.cdpClient?.onmessage?.(message);
	}
}
