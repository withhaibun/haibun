/**
 * A URL read into its parts, as the WHATWG URL Standard names them, so a line reads one part of an address a response or a page
 * states, such as a query parameter a redirect carries.
 */
import * as z from "zod";

/** The domain of a URL's parts. */
export const DOMAIN_URL_PARTS = "url-parts";

/** A URL's parts, each by the name the URL Standard's `URL` interface gives it, and each query parameter by its name, holding its last
 *  value where the query repeats it. */
export const UrlPartsSchema = z.object({
	href: z.string(),
	origin: z.string(),
	protocol: z.string(),
	host: z.string(),
	hostname: z.string(),
	port: z.string(),
	pathname: z.string(),
	search: z.string(),
	hash: z.string(),
	searchParams: z.record(z.string(), z.string()),
});

/** A URL's text, read into its parts. Text that isn't a URL is refused. */
export const ParsedUrlSchema = z.url().transform((text): z.output<typeof UrlPartsSchema> => {
	const { href, origin, protocol, host, hostname, port, pathname, search, hash, searchParams } = new URL(text);
	return { href, origin, protocol, host, hostname, port, pathname, search, hash, searchParams: Object.fromEntries(searchParams) };
});
