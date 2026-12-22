/** The text of RDF statements, which N3.js writes: Turtle, whose IRIs its prefixes abbreviate, or N-Quads. */
import { Writer } from "n3";
import type { Quad } from "@rdfjs/types";
import { writableQuads } from "../../domains/iri.js";
import type { MEDIA_TYPE } from "../../domains/media-types.js";

/** The media types of the RDF text this module writes. */
export type TRdfTextType = (typeof MEDIA_TYPE)["turtle" | "nQuads"];

/** Returns the text of quads as `mediaType`. Throws for a quad whose IRI the text can't hold. */
export function rdfText(quads: readonly Quad[], mediaType: TRdfTextType, prefixes: Readonly<Record<string, string>> = {}): string {
	const writer = new Writer({ format: mediaType, prefixes: { ...prefixes } });
	writer.addQuads(writableQuads(quads));
	const written: string[] = [];
	writer.end((error, result) => {
		if (error) throw error;
		if (result === undefined) throw new Error("N3.js finished writing the quads but returned no text");
		written.push(result);
	});
	return written.join("");
}
