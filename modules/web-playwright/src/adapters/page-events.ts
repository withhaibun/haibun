/** A page's traffic as its observer reads it: each request, each response with how long its exchange took, the text of each document a frame loaded, and each navigation of the page's main frame. */
import type { BrowserContext, Frame, Page, Request, Response } from "playwright";
import { outsideOrigin } from "../domains/browser-reach.js";
import type { TPageObserver, TPageRequest } from "../ports.js";

/** A request as its observer reads it. */
function requestOf(request: Request, page: Page): TPageRequest {
	const postData = request.postData();
	return {
		url: request.url(),
		method: request.method(),
		headers: request.headers(),
		...(postData === null ? {} : { postData }),
		frameUrl: request.frame().url(),
		pageUrl: page.url(),
	};
}

/** The resource type of a request for a frame's document. */
const DOCUMENT = "document";
/** The first status of a redirection, whose response holds no document, and the first status after them. */
const [REDIRECTION, CLIENT_ERROR] = [300, 400];

/** Sends `page`'s traffic to `observer` until the returned function is called. */
export function observePage(page: Page, observer: TPageObserver): () => void {
	const started = new Map<Request, number>();
	const onRequest = (request: Request) => {
		started.set(request, Date.now());
		observer.request(requestOf(request, page));
	};
	const onResponse = (response: Response) => {
		const request = response.request();
		const at = started.get(request);
		started.delete(request);
		const durationMs = at === undefined ? 0 : Date.now() - at;
		observer.response({ ...requestOf(request, page), url: response.url(), status: response.status(), statusText: response.statusText(), headers: response.headers(), durationMs });
		const redirects = response.status() >= REDIRECTION && response.status() < CLIENT_ERROR;
		if (request.resourceType() === DOCUMENT && !redirects) observer.document(response.text());
	};
	const onFrameNavigated = (frame: Frame) => {
		if (frame === page.mainFrame()) observer.navigated(frame.url());
	};
	page.on("request", onRequest);
	page.on("response", onResponse);
	page.on("framenavigated", onFrameNavigated);
	return () => {
		page.off("request", onRequest);
		page.off("response", onResponse);
		page.off("framenavigated", onFrameNavigated);
	};
}

/** What Chromium names as the failure of a request that a policy of its document refused. Firefox and WebKit report no such request. */
const REFUSED_BY_POLICY = "csp";

/** Sends `outside` the origin of each request and socket of the pages of `context` that its browser, held to `origins`, refuses. */
// C-DECISION: a request that the document's own policy refused isn't one the browser refused. The page reports those its own code makes, and the policy also refuses
// what a person's text names, such as the images of a mail in its frame, which no line of a feature is at fault for.
export function observeOutside(context: BrowserContext, origins: readonly string[], outside: (origin: string) => void): void {
	const requested = (address: string) => {
		const origin = outsideOrigin(origins, address);
		if (origin !== undefined) outside(origin);
	};
	context.on("requestfailed", (request) => {
		if (request.failure()?.errorText !== REFUSED_BY_POLICY) requested(request.url());
	});
	context.on("page", (page) => page.on("websocket", (socket) => requested(socket.url())));
}
