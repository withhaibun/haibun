/** The `Link` header of a response (RFC 8288): the links of the resource it serves, each to an absolute IRI. */
import { LDP_CONSTRAINED_BY } from "@haibun/core/lib/domains/vocabularies.js";

/** The relations a served resource's response states: its canonical address (RFC 6596), its other formats (the HTML standard's `alternate`), its type (RFC
 *  6903), the file it holds (RFC 4287's `enclosure`), and the constraints on its content (W3C Linked Data Platform 1.0 §4.2.1.6). */
export const SERVED_REL = { canonical: "canonical", alternate: "alternate", type: "type", enclosure: "enclosure", constrainedBy: LDP_CONSTRAINED_BY } as const;

/** A link of a response: what it reaches, how the resource relates to it, and the media type it is served as. */
export type TServedLink = { href: string; rel: (typeof SERVED_REL)[keyof typeof SERVED_REL]; type?: string };

/** Returns the header that states `links`. An IRI is written in its URL form, whose characters a header holds. */
export const linkHeader = (links: readonly TServedLink[]): string =>
	links.map(({ href, rel, type }) => `<${new URL(href).href}>; rel="${rel}"${type === undefined ? "" : `; type="${type}"`}`).join(", ");
