/** A download the page starts: expected before the action that causes it, and saved to a file once it arrives. */
import { actionNotOK, errorDetail } from "@haibun/core/lib/domains/util.js";
import { OK, type TActionResult } from "@haibun/core/lib/domains/protocol.js";
import { PAGE_USE } from "./page-hold.js";
import type { BrowserSession } from "./browser-session.js";

/** Expects the page's next download. Waiting for an event isn't an action on the page, so it doesn't hold the page from the action that causes it. */
export function expectDownload(session: BrowserSession): TActionResult {
	// The wait's outcome is held as data, so the step that receives the download reads its failure.
	const waiting = session.withPage((page) => ({ arrives: page.waitForEvent("download") }), PAGE_USE.read);
	session.expectedDownload = waiting.then(
		({ arrives }) =>
			arrives.then(
				(download) => ({ download }),
				(error: unknown) => ({ failed: errorDetail(error) }),
			),
		(error: unknown) => ({ failed: errorDetail(error) }),
	);
	return OK;
}

/** Saves the expected download to `file`, which the feature's end removes. */
export async function receiveDownload(session: BrowserSession, file: string): Promise<TActionResult> {
	const expected = session.expectedDownload;
	if (expected === undefined) return actionNotOK("no download is expected. Use `expect a download` before the step that starts the download, and then this step");
	const arrived = await expected;
	if ("failed" in arrived) return actionNotOK(`the expected download didn't arrive: ${arrived.failed}`);
	try {
		await arrived.download.saveAs(file);
		session.downloaded.push(file);
		return OK;
	} catch (e) {
		return actionNotOK(`the download wasn't saved to ${file}: ${errorDetail(e)}`);
	}
}
