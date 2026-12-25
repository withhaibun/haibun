/**
 * The text of an IRI. Turtle, N-Quads and N3 write an IRI between angle brackets, and their grammar states which characters its text can't hold
 * (RDF 1.1 Turtle, the `IRIREF` production). Text that holds one of them would end its IRI early, and a reader would take what follows for statements.
 * So a value from outside names an IRI only where `isAbsoluteIri` holds, and each writer of RDF text passes what it writes through `writableTerm`.
 */
import type { Quad, Term } from "@rdfjs/types";

/** Text of an IRI: it holds none of the characters `IRIREF` excludes, and no white space or control character. */
const IRI_TEXT = /^[^\s\p{Cc}<>"{}|^`\\]*$/u;
/** The scheme an absolute IRI starts with (RFC 3986, section 3.1), with something after it. */
const SCHEME = /^[A-Za-z][A-Za-z\d+.-]*:./;

/** Returns whether text holds only what an IRI's text can. */
export const isIriText = (text: string): boolean => IRI_TEXT.test(text);

/** Each character that text loses its meaning by where an IRI ends with it: one `IRIREF` excludes, `%`, which starts an escape, and `#`, which starts a fragment. */
const NOT_LITERAL = /[\s\p{Cc}<>"{}|^`\\%#]/gu;
/** Returns text as an IRI can end with it, each character of NOT_LITERAL percent-encoded, which `decodeURIComponent` reverses. */
export const iriEndOf = (text: string): string => text.replace(NOT_LITERAL, encodeURIComponent);

/** Returns whether text is an absolute IRI. */
export const isAbsoluteIri = (text: string): boolean => SCHEME.test(text) && isIriText(text);

/** The refusal to write text as an IRI that an IRI can't hold. */
export const notIriTextRefusal = (text: string): string =>
	`${JSON.stringify(text)} can't be written as an IRI, because it holds a space, a control character or one of < > " { } | ^ \` \\. Percent-encode that character, or state the value as text.`;

/** Returns `term`, whose IRI, or whose datatype's, RDF text can hold. Throws for one it can't, since the library that writes the text doesn't check it. */
export function writableTerm<T extends Term>(term: T): T {
	if (term.termType === "NamedNode" && !isIriText(term.value)) throw new Error(notIriTextRefusal(term.value));
	if (term.termType === "Literal") writableTerm(term.datatype);
	if (term.termType === "Quad") for (const part of [term.subject, term.predicate, term.object, term.graph]) writableTerm(part);
	return term;
}

/** Returns `quads`, each of whose terms RDF text can hold. */
export const writableQuads = (quads: readonly Quad[]): Quad[] => quads.map(writableTerm);
