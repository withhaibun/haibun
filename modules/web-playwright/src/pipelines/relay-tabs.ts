/** The attached browser's tabs as the steps return them, each read into its domain. */
import { BrowserTabSchema, BrowserTabTextSchema, type TBrowserTab, type TBrowserTabText } from "../domains/relay.js";
import type { TBrowserRelay } from "../ports.js";

/** The tabs of the browser a person attached, through its relay. */
export class RelayTabs {
	constructor(private readonly relay: TBrowserRelay) {}

	/** Every tab open in the attached browser that states its id. */
	async list(): Promise<{ tabs: TBrowserTab[] }> {
		return { tabs: (await this.relay.listTabs()).filter((tab) => tab.id !== undefined).map((tab) => BrowserTabSchema.parse(tab)) };
	}

	async read(tabId: number): Promise<TBrowserTabText> {
		return BrowserTabTextSchema.parse(await this.relay.readTab(tabId));
	}

	async open(url: string): Promise<TBrowserTab> {
		return BrowserTabSchema.parse(await this.relay.openTab(url));
	}
}
