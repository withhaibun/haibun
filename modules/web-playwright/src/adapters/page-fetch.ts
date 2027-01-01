/** An HTTP request made with `fetch`, and its response as the endpoint returned it: text and JSON where the body is text, or the response's bytes and media type where the body is binary. */
import { JsonResponseSchema, type TCapturedResponse, type TJsonResponse } from "../domains/web-playwright.js";
import type { TPageFetch } from "../ports.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { limitedRequest, statedFetch } from "@haibun/core/lib/transport/adapters/endpoint-fetch.js";
import { RefusalError } from "@haibun/core/lib/domains/refusal-terms.js";
import { admitApart, isServedHere, refuseTurnOutside } from "@haibun/core/lib/domains/capability-context.js";
import { isSafeMethod } from "@haibun/core/lib/domains/http-method.js";
import { unboundRoute } from "@haibun/core/lib/transport/domains/turn-header.js";

/** Whether a response's media type names text or JSON, rather than binary bytes. */
function isTextMediaType(mediaType: string): boolean {
	if (mediaType === "") return true;
	if (mediaType.startsWith("text/")) return true;
	if (mediaType === "application/json" || mediaType.endsWith("+json")) return true;
	if (mediaType === "application/xml" || mediaType.endsWith("+xml")) return true;
	return (
		mediaType === "application/javascript" ||
		mediaType === "application/x-ndjson" ||
		mediaType === "application/n-quads" ||
		mediaType === "application/n-triples" ||
		mediaType === "application/x-www-form-urlencoded"
	);
}

/** Whether `headers` already sets an Accept header, regardless of case. */
const hasAcceptHeader = (headers: Record<string, string>): boolean => Object.keys(headers).some((key) => key.toLowerCase() === "accept");

const PAGE_FETCH_TIMEOUT_MS = 30_000;
/** The most bytes a request step reads of a response's body (review S2): a body past it is refused, rather than held whole in memory. */
export const PAGE_FETCH_BODY_BYTES = 64 * 1024 * 1024;

/** The refusal for a response body larger than the bytes a request step reads. */
export const responseBodyTooLarge = (limit: number): string => `the response's body is larger than ${limit} bytes, the most a request step reads`;

/** The start of the refusal of a request whose fetch failed, which names the method and the endpoint; the fetch's cause follows it. */
export const fetchFailedStart = (method: string, endpoint: string): string => `the fetch of ${method} ${endpoint} failed`;

export const fetchInPage: TPageFetch = async (request) => {
	const { endpoint, method, headers, postData } = request;
	const requestHeaders = hasAcceptHeader(headers) ? headers : { accept: "*/*", ...headers };
	// A request step's address comes from its arguments, so a caveat of the call in force bounds where it connects (review C2).
	const fetchStated = statedFetch(endpoint, "the endpoint a request step states");
	// In a turn that reads above unrestricted the address is this instance's own here, or a host that the deployment states its operator runs. A request step doesn't sign a call, whose envelope states the
	// turn, so a route of this instance acts outside the turn. Nor does the request state the actions that a person confirms before its call takes them.
	if (!isSafeMethod(method)) {
		const route = unboundRoute(method, new URL(endpoint).pathname);
		if (isServedHere(endpoint)) refuseTurnOutside(route);
		admitApart(route);
	}
	try {
		const sent = { method: method.toUpperCase(), headers: requestHeaders, ...(postData === undefined ? {} : { body: postData }) };
		const response = await limitedRequest(fetchStated, endpoint, sent, { withinMs: PAGE_FETCH_TIMEOUT_MS, mostBytes: PAGE_FETCH_BODY_BYTES });
		const responseHeaders = Object.fromEntries(response.headers.entries());
		const rawContentType = response.headers.get("content-type");
		const contentType = rawContentType === null ? "" : rawContentType;
		const firstPart = contentType.split(";")[0];
		const mediaType = firstPart === undefined ? "" : firstPart.trim().toLowerCase();
		const read = response.body;
		if (read === undefined) throw new Error(responseBodyTooLarge(PAGE_FETCH_BODY_BYTES));
		if (!isTextMediaType(mediaType)) {
			const bytes = Buffer.from(read);
			const captured: TCapturedResponse = {
				status: response.status,
				statusText: response.statusText,
				headers: responseHeaders,
				url: response.url || endpoint,
				text: "",
				...(bytes.byteLength > 0 ? { encodingFormat: mediaType } : {}),
			};
			return bytes.byteLength > 0 ? { captured, bytes, mediaType } : { captured };
		}
		// A text body is read once, as its text, and read again as JSON where it is JSON.
		const text = new TextDecoder().decode(read);
		let json: TJsonResponse | undefined;
		try {
			json = JsonResponseSchema.parse(JSON.parse(text));
		} catch {
			// A body that isn't JSON is its text alone.
		}
		const captured: TCapturedResponse = {
			status: response.status,
			statusText: response.statusText,
			headers: responseHeaders,
			url: response.url || endpoint,
			text,
			...(json === undefined ? {} : { json }),
		};
		return { captured };
	} catch (e) {
		if (e instanceof RefusalError) throw e;
		throw new Error(`${fetchFailedStart(method, endpoint)}: ${errorDetail(e)}`);
	}
};
