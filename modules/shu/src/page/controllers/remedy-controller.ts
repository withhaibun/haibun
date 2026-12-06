/** The remedies a refusal's control performs: a reload through the page's remedies port, deleting what the device caches of
 *  actuality, and opening the page's authority. */
import { pageRemedies } from "../root.js";
import { pageDeviceStore } from "../client-cache/controllers/device-controller.js";
import { pageDrawer } from "./page-cell-controller.js";
import { PAGE_DRAWER } from "../domains/settings.js";
import type { TRemedy } from "@haibun/core/lib/rpc-wire.js";

/** Performs a reload remedy. The page reads the client, actuality and the reader's authority again as it starts, so each
 *  reload reloads the page. */
export const reloadFor = (_what: Extract<TRemedy, { do: "reload" }>["what"]): void => pageRemedies().reloadPage();

/** Opens the page strip's authority panel: the key the page signs with, the actions delegated to it and the principals. */
export const openAuthority = (): void => pageDrawer.set(PAGE_DRAWER.ACCESS);

/** Deletes what the device caches of the actuality the page reads, then reloads the page, which reads actuality from the site. */
export async function forgetCached(): Promise<void> {
	await pageDeviceStore().clear();
	pageRemedies().reloadPage();
}
