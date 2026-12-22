/** Values as EYE holds them in Prolog, which a session's rows and a translated check's facts take. */
import type { Literal, Term } from "@rdfjs/types";
import { writableTerm } from "@haibun/core/lib/domains/iri.js";
import { XSD } from "@haibun/core/lib/domains/vocabularies.js";
import type { TReasonerValue } from "./reasoning.js";

/** The text of a number and of a boolean. */
const [NUMBER, BOOLEAN] = [/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i, /^(?:true|false)$/];
/** The datatypes EYE holds as Prolog numbers and booleans, in place of `literal/2`, each with the text of its values. */
const NATIVE: ReadonlyMap<string, RegExp> = new Map([
	[XSD.integer, NUMBER],
	[XSD.decimal, NUMBER],
	[XSD.boolean, BOOLEAN],
]);
const quotedAtom = (text: string): string => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

/** The refusal of a number's or a boolean's literal whose text is neither, which EYE would read as Prolog of its own. */
export const notNativeRefusal = ({ value, datatype }: Literal): string =>
	`the text ${JSON.stringify(value)} isn't a value of ${datatype.value}. Correct the value where it is stated.`;

/** Whether a value is an IRI or a literal, rather than a string, a number or a list. */
const isTerm = (value: TReasonerValue): value is Term => typeof value === "object" && "termType" in value;

/** Returns a value as EYE holds it in Prolog: an IRI as a quoted atom in angle brackets, a number or a boolean as itself, a list
 *  as a list, and another literal or a string as `literal/2` with its language or datatype. */
export function prologOf(value: TReasonerValue): string {
	if (typeof value === "number") return String(value);
	if (typeof value === "string") return `literal(${quotedAtom(value)}, type(${quotedAtom(`<${XSD.string}>`)}))`;
	if (!isTerm(value)) return `[${value.map(prologOf).join(", ")}]`;
	if (value.termType === "NamedNode") return quotedAtom(`<${writableTerm(value).value}>`);
	if (value.termType !== "Literal")
		throw new Error(`the host returned the value ${value.value}, which is a ${value.termType}, and a session accepts only a named node or a literal.`);
	const native = NATIVE.get(value.datatype.value);
	if (native !== undefined) {
		if (!native.test(value.value)) throw new Error(notNativeRefusal(value));
		return value.value;
	}
	const text = quotedAtom(value.value);
	if (value.language !== "") return `literal(${text}, lang(${quotedAtom(value.language)}))`;
	return `literal(${text}, type(${quotedAtom(`<${writableTerm(value.datatype).value}>`)}))`;
}

/** Returns a term of a fact as a translated check holds it: a blank node as a constant by its label, and any other term as EYE holds it. */
export const factTermOf = (term: Term): string => (term.termType === "BlankNode" ? quotedAtom(`_:${term.value}`) : prologOf(term));
