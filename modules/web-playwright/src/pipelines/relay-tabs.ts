/** The attached browser's tabs as the steps return them, each read into its domain. */
import { BrowserTabSchema, BrowserTabTextSchema, type TBrowserTab, type TBrowserTabText } from "../domains/relay.js";
import { isLocalFileAddress } from "@haibun/core/lib/domains/web-address.js";
import type { TBrowserRelay } from "../ports.js";
import { UNHELD_FILE_PAGE } from "./page-opening.js";

/** The tabs of the browser a person attached, through its relay. */
export class RelayTabs {
	constructor(private readonly relay: TBrowserRelay) {}

	/** Every tab open in the attached browser that states its id. */
	async list(): Promise<{ tabs: TBrowserTab[] }> {
		return { tabs: (await this.relay.listTabs()).filter((tab) => tab.id !== undefined).map((tab) => BrowserTabSchema.parse(tab)) };
	}

	/** Reads what the tab shows. Throws where it shows a file of the host. */
	async read(tabId: number): Promise<TBrowserTabText> {
		const read = BrowserTabTextSchema.parse(await this.relay.readTab(tabId));
		if (read.url !== undefined && isLocalFileAddress(read.url)) throw new Error(UNHELD_FILE_PAGE);
		return read;
	}

	async open(url: string): Promise<TBrowserTab> {
		return BrowserTabSchema.parse(await this.relay.openTab(url));
	}
}
