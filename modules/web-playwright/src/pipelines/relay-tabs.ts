/** The attached browser's tabs as the steps return them, each read into its domain. */
import { BrowserTabSchema, BrowserTabTextSchema, type TBrowserTab, type TBrowserTabText, type TRelayAttachment } from "../domains/relay.js";
import type { TBrowserRelay } from "../ports.js";
import { unservedPageRefusal } from "./page-opening.js";

/** What is stated of `tab`: its title and its address too, where a step may read its page. */
const stated = <T extends { title?: string | undefined; url?: string | undefined }>({ title, url, ...tab }: T) =>
	unservedPageRefusal(url) === undefined ? { ...tab, title, url } : tab;

/** The tabs of the browser a person attached, through its relay. */
export class RelayTabs {
	constructor(private readonly relay: TBrowserRelay) {}

	/** What the relay holds, with the tabs the extension reported. */
	attachment(): TRelayAttachment {
		const held = this.relay.attachment();
		return { ...held, tabs: held.tabs.map((tab) => stated(tab)) };
	}

	/** Every tab open in the attached browser that states its id. */
	async list(): Promise<{ tabs: TBrowserTab[] }> {
		return { tabs: (await this.relay.listTabs()).filter((tab) => tab.id !== undefined).map((tab) => stated(BrowserTabSchema.parse(tab))) };
	}

	/** Reads what the tab shows. Throws where no web address served it. */
	async read(tabId: number): Promise<TBrowserTabText> {
		const read = BrowserTabTextSchema.parse(await this.relay.readTab(tabId));
		const refusal = unservedPageRefusal(read.url);
		if (refusal !== undefined) throw new Error(refusal);
		return read;
	}

	async open(url: string): Promise<TBrowserTab> {
		return BrowserTabSchema.parse(await this.relay.openTab(url));
	}
}
