/**
 * What actuality records of a page's traffic: an HTTP trace artifact for each request and response it records, an
 * observation of each response, and a VisitedPage record for each navigation of the page's main frame. The trace of the feature in
 * flight takes the name of each file the page requested, which may name a browser bundle's output, and of each bundle a document the
 * page loaded holds within itself, as the document's `INLINED_BUNDLES_ATTRIBUTE` states them.
 */
import { runEngineWrite } from "@haibun/core/lib/records/domains/engine-writes.js";
import { registeredPaths, type IRouteRegistry } from "@haibun/core/lib/actuality.js";
import { HttpObservations } from "@haibun/core/lib/pipelines/http-observations.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { INLINED_BUNDLES_ATTRIBUTE } from "@haibun/core/lib/domains/digest.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { PRESENTED_ASSERTION_HEADER, SIGNATURE_HEADER } from "@haibun/core/lib/domains/signature-header.js";
import { OBSCURED_VALUE } from "@haibun/core/lib/steps/domains/secrets.js";
import { HttpTraceArtifact } from "@haibun/core/lib/domains/protocol.js";
import { WEBSERVER } from "@haibun/web-server-hono/domains/web-server.js";
import { VISITED_PAGE_LABEL } from "../domains/web-playwright.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { asksToRead, isHttpExchange, isRecorded } from "../derivations/http-exchange.js";
import type { TPageObserver, TPageRequest } from "../ports.js";

const ID_RADIX = 36;

/** The trace of an exchange: the frame that made it where it isn't the page, the page, and the exchange's own fields. */
function traceOf({ frameUrl, pageUrl }: TPageRequest, fields: Record<string, unknown>) {
	const frameURL = frameUrl === pageUrl ? undefined : frameUrl;
	return { frameURL, requestingPage: pageUrl, requestingURL: frameURL === undefined ? pageUrl : `frame ${frameURL} on ${pageUrl}`, ...fields };
}

/** The headers whose value lets a reader of it act as the page's person: a credential, a session's cookie, or a request's signature. */
const CREDENTIAL_HEADERS: readonly string[] = [
	"authorization",
	"proxy-authorization",
	"cookie",
	"set-cookie",
	"x-api-key",
	"x-goog-api-key",
	SIGNATURE_HEADER,
	PRESENTED_ASSERTION_HEADER,
];

/** An exchange's headers with each credential obscured. Such a value is often one actuality doesn't hold as a secret, so it is obscured by
 *  its header's name. */
const withoutCredentials = (headers: Record<string, string>): Record<string, string> =>
	Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, CREDENTIAL_HEADERS.includes(name.toLowerCase()) ? OBSCURED_VALUE : value]));

/** The file names an element of a document states as the bundles the document holds within itself. */
const INLINED_BUNDLES = new RegExp(`${INLINED_BUNDLES_ATTRIBUTE}="([^"]*)"`, "g");

/** The name of the file an address names: the last segment of its path, or the address itself where it doesn't parse. */
const fileNameOf = (url: string): string => (URL.canParse(url) ? new URL(url).pathname.split("/").at(-1) : undefined) ?? url;

/** The reads of documents' texts that haven't ended, which a caller waits for before a feature's trace is read. */
export type TDocumentReads = { reading(read: Promise<void>): void; settled(): Promise<void> };

/** Returns the reads of documents that haven't ended. */
export function documentReads(): TDocumentReads {
	const pending = new Set<Promise<void>>();
	return {
		reading: (read) => {
			pending.add(read);
			void read.finally(() => pending.delete(read));
		},
		settled: async () => {
			while (pending.size > 0) await Promise.all(pending);
		},
	};
}

/** The observer of the page `pageKey` names among actuality's pages. Each visit it writes states that page. `documents` holds each read of
 *  a document's text until it ends. */
export function pageObserver(world: TWorld, pageKey: string, documents: TDocumentReads): TPageObserver {
	const registry = world.runtime[WEBSERVER] as IRouteRegistry | undefined;
	const routes = registry === undefined ? new Set<string>() : registeredPaths(registry);
	const observed = new HttpObservations(world, routes);
	let navigateCount = 0;
	const failed = (what: string) => (error: unknown) => world.eventLogger.error(`recording ${what} of page ${pageKey} failed: ${errorDetail(error)}`);
	const trace = (httpEvent: "request" | "response", request: TPageRequest, fields: Record<string, unknown>) =>
		world.eventLogger.emit(
			HttpTraceArtifact.parse({
				id: `http-trace-${Date.now()}-${Math.random().toString(ID_RADIX).slice(2, 11)}`,
				timestamp: Date.now(),
				kind: "artifact",
				artifactType: "http-trace",
				level: "debug",
				httpEvent,
				trace: traceOf(request, fields),
			}),
		);
	return {
		request(request) {
			world.runtime.featureEffects?.loaded(fileNameOf(request.url));
			if (!isRecorded(request)) return;
			trace("request", request, { method: request.method, headers: withoutCredentials(request.headers), postData: request.postData });
		},
		response(response) {
			// A read isn't recorded as actuality's activity, and its blip states how often the page reads.
			if (isHttpExchange(response.url) && asksToRead(response.method, response.postData)) observed.blip(response);
			if (!isRecorded(response)) return;
			trace("response", response, { status: response.status, statusText: response.statusText, headers: withoutCredentials(response.headers) });
			const { url, status, durationMs, method } = response;
			void observed.record({ url, status, durationMs, method }, "client").catch(failed(`the response from ${url}`));
		},
		document(text) {
			// A document whose text can't be read, as one whose page closed first, may hold a bundle within itself, so the feature reads every bundle.
			documents.reading(
				text.then(
					(held) => {
						for (const [, names] of held.matchAll(INLINED_BUNDLES)) for (const name of (names ?? "").split(" ")) if (name !== "") world.runtime.featureEffects?.loaded(name);
					},
					(error: unknown) => {
						world.eventLogger.debug(`the document of page ${pageKey} couldn't be read, so its feature reads every browser bundle: ${errorDetail(error)}`);
						world.runtime.featureEffects?.loadedUnseen();
					},
				),
			);
		},
		unobserved() {
			world.runtime.featureEffects?.loadedUnseen();
		},
		navigated(url) {
			// A page event's listener doesn't wait, so each record is written in the background.
			// One VisitedPage per navigation, identified by its page, its ordinal and its time rather than its address, so the record
			// never shares an id with shu's address-keyed columns; its name is the address without the view's hash, which names the
			// page itself. It is written at confidential, the one level its type declares.
			const [name] = url.split("#");
			const visited = { "@type": VISITED_PAGE_LABEL, accessLevel: Access.confidential, page: pageKey, navigation: navigateCount, name, generatedAtTime: recordTime(world) };
			void runEngineWrite(() => world.shared.getStore().create(visited)).catch(failed(`the visit to ${url}`));
			navigateCount++;
		},
	};
}
