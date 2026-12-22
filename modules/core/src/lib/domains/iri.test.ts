/** Text from outside is an IRI only where RDF text can hold it between angle brackets, so it never ends its IRI early and states a fact of its own. */
import { describe, expect, it } from "vitest";
import { DataFactory } from "n3";
import { isAbsoluteIri, notIriTextRefusal, writableQuads, writableTerm } from "./iri.js";
import { isResourceAddress } from "./web-address.js";

const { literal, namedNode, quad, variable } = DataFactory;
const [S, P] = [namedNode("urn:t:s"), namedNode("urn:t:p")];
/** Text that would end its IRI and state a fact, and text that holds each other character an IRI can't. */
const ENDS_ITS_IRI = "did:web:issuer.example> <urn:t:recognizes> <did:web:issuer.example";
const NOT_IRIS = [
	ENDS_ITS_IRI,
	"https://a.example/>.<urn:t:s>",
	...['"', "{", "}", "|", "^", "`", "\\", " ", "\n", "\u0000", "\u001f"].map((held) => `https://a.example/${held}b`),
];

describe("an IRI's text", () => {
	it("is absolute with a scheme and what it names, in any script", () => {
		for (const iri of ["https://a.example/b?c=d#e", "did:web:issuer.example%3A8443:unit", "urn:uuid:0b6c", "mailto:a@b.example", "https://a.example/é"])
			expect(isAbsoluteIri(iri), iri).toBe(true);
		for (const text of ["plain", "/path", "https:", "1a:b", ""]) expect(isAbsoluteIri(text), text).toBe(false);
	});

	it("holds no character that would end it between angle brackets, whether it names a term or a record's resource", () => {
		for (const text of NOT_IRIS) expect([isAbsoluteIri(text), isResourceAddress(text)], JSON.stringify(text)).toEqual([false, false]);
	});
});

describe("terms that RDF text is written from", () => {
	it("are refused at each place a quad states an IRI, naming the text", () => {
		const held = namedNode(ENDS_ITS_IRI);
		for (const one of [quad(held, P, S), quad(S, held, S), quad(S, P, held), quad(S, P, S, held), quad(S, P, literal("1", held))])
			expect(() => writableQuads([quad(S, P, S), one])).toThrow(notIriTextRefusal(ENDS_ITS_IRI));
	});

	it("pass where each IRI is one, whatever a literal's text holds", () => {
		const quads = [quad(S, P, literal(ENDS_ITS_IRI)), quad(S, P, S)];
		expect(writableQuads(quads)).toEqual(quads);
		expect(writableTerm(variable("x")).value).toBe("x");
	});
});
