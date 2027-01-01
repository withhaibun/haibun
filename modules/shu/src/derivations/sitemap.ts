/** The addresses of an instance's records as a crawler reads them (sitemaps.org protocol 0.9), and the file that names them (RFC 9309). */
import { esc } from "@haibun/core/lib/domains/document-content.js";
import { SITEMAP_NAMESPACE } from "@haibun/core/lib/domains/vocabularies.js";

/** The path of the sitemap index, and of the file that names it. Each is at the root, where a crawler looks and from where a sitemap may name every address. */
export const SITEMAP_ROUTE = "/sitemap.xml";
export const ROBOTS_ROUTE = "/robots.txt";
/** The parameter that names the type whose records a sitemap states. */
export const SITEMAP_TYPE = "type";

const written = (root: string, entry: string, addresses: readonly string[]): string =>
	`<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="${SITEMAP_NAMESPACE}">\n${addresses.map((address) => `<${entry}><loc>${esc(address)}</loc></${entry}>`).join("\n")}\n</${root}>\n`;

/** Returns the index that names each of the sitemaps at `addresses`. */
export const sitemapIndex = (addresses: readonly string[]): string => written("sitemapindex", "sitemap", addresses);
/** Returns the sitemap that names `addresses`. */
export const sitemap = (addresses: readonly string[]): string => written("urlset", "url", addresses);

/** Returns the file that lets a crawler read the site and names its sitemap. */
export const robotsText = (sitemapAt: string): string => `User-agent: *\nAllow: /\n\nSitemap: ${sitemapAt}\n`;
