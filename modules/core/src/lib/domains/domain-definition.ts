/**
 * The shape of a domain as a stepper declares it and as actuality registers it: its schema, its coercer and comparator, the
 * properties of a source domain, and the members a quantifier ranges over.
 */
import type { TComparisonOperator } from "../steps/domains/statement-ast.js";
import type { TValueWriter } from "../steps/domains/value-text.js";
import * as z from "zod";
import type { TDeclarationOrigin, TDeclaredOrigin } from "./declared-at.js";
import type { TOrigin } from "./protocol.js";
import type { TListDeclaration, TListItem, TListQuery } from "./lists.js";
import type { TWorld } from "../actuality/domains/world.js";
import type { TDomainTopology } from "./domain-topology.js";
import type { TDomainUi } from "./domain-preview.js";

/** Parses a step value, or another proto, into the domain's native representation. */
type TDomainCoercer = (proto: import("./protocol.js").TStepValue) => import("./protocol.js").TStepValueValue;

/** Comparator between two coerced domain values. */
type TDomainComparator = (value: import("./protocol.js").TStepValueValue, baseline: import("./protocol.js").TStepValueValue) => number;

/** The checks an in-place property evaluator takes: the comparison operators a variable's comparison steps state, a glob's match
 *  (`matches`) and whether the property is there (`exists`). */
export type TPropertyOperator = Extract<TComparisonOperator, "eq" | "lt" | "gt" | "contains"> | "matches" | "exists";

/** What evaluating a property in place returned: the verdict, the byte length of the value behind it, and the value itself where
 *  it is small and unrestricted, as a count or a state is, so a refused comparison states what it read. */
export type TPropertyVerdict = { matches: boolean; byteLength: number; read?: string };

/** A custom element's name, as the HTML standard states it: a lower-case letter first, a hyphen, and lower-case letters alone. */
const CUSTOM_ELEMENT_NAME = /^[a-z][a-z0-9._\u00b7\u00c0-\uffff]*-[a-z0-9._\u00b7\u00c0-\uffff-]*$/;
/** Whether `tag` is a valid custom element's name, which a domain's UI component and an extension's tag are. */
export const isCustomElementName = (tag: string): boolean => CUSTOM_ELEMENT_NAME.test(tag);

/** A concern as a CURIE: a prefix and a local name, as `shu:actions-bar` names the element `shu-actions-bar`. */
const CURIE_SOURCE = "[a-z][a-z0-9]*:[a-z][a-z0-9-]*";
const CONCERN_CURIE = new RegExp(`^${CURIE_SOURCE}$`);
/** Whether `value` is a concern's CURIE, by which a page target names an element. */
export const isConcernCurie = (value: string): boolean => CONCERN_CURIE.test(value);

declare const CONCERN_TARGET: unique symbol;
/** A declared page element as a line writes it: `shu:chat-input`, or `shu:graph-node "a@test.com"` where keyed. Only `declareTargets` returns one. */
export type TConcernTarget = string & { readonly [CONCERN_TARGET]: true };
/** The target of a keyed concern, as a line writes it for one key. */
export type TKeyedConcernTarget = (key: string) => TConcernTarget;
/** A page element a stepper declares: its concern's CURIE, whether each element of it states a key that identifies it among the elements
 *  of its concern, whether it is a fault, which a page draws where something failed, and what it is. */
export const ConcernTargetSchema = z
	.object({ concern: z.string().regex(CONCERN_CURIE), keyed: z.boolean(), fault: z.literal(true).optional(), description: z.string().min(1) })
	.strict();
export type TConcernTargetDeclaration = z.infer<typeof ConcernTargetSchema> & { readonly origin: TDeclaredOrigin };
/** The page attribute that states an element's concern, and the attribute that states its key where its concern is keyed. */
export const CONCERN_ATTRIBUTE = { concern: "data-concern", key: "data-concern-key" } as const;

/** A target as a line writes it: a concern's CURIE, followed by its key as a JSON string where the concern is keyed. */
const WRITTEN_TARGET = new RegExp(`^(${CURIE_SOURCE})(?: ("(?:[^"\\\\]|\\\\.)*"))?$`);
/** What a written target states: its concern, and its key where it states one. */
export type TWrittenTarget = { concern: string; key?: string };
// X-DECISION: a keyed target writes its key as a JSON string, so a key that holds a quote or a backslash reads back unchanged.
/** Returns the target `concern` writes for `key`. */
export const keyedTargetOf = (concern: string, key: string): string => `${concern} ${JSON.stringify(key)}`;
/** Returns the concern and the key a written target states, or undefined where `value` isn't one. */
export function writtenTargetOf(value: string): TWrittenTarget | undefined {
	const written = WRITTEN_TARGET.exec(value);
	if (written === null) return undefined;
	const [, concern, key] = written;
	if (concern === undefined) return undefined;
	return key === undefined ? { concern } : { concern, key: z.string().parse(JSON.parse(key)) };
}
/** The highest code point of a C0 control character, and the code point of DEL, which a CSS string escapes by its code point. */
const LAST_C0_CONTROL = 0x1f;
const DELETE = 0x7f;
/** Returns `char` as a CSS string writes it: a quote or a backslash after a backslash, a control character as a backslash, its
 *  code point in hexadecimal and a space, and any other character as it is. */
const cssStringChar = (char: string): string => {
	if (char === '"' || char === "\\") return `\\${char}`;
	const code = char.charCodeAt(0);
	return code <= LAST_C0_CONTROL || code === DELETE ? `\\${code.toString(16)} ` : char;
};
/** Returns a CSS attribute selector that matches the attribute `name` whose whole value is `value`. The value is written as a CSS
 *  string, so a value such as a URL, an email or a text with quotes matches as it is. */
export const attributeSelector = (name: string, value: string): string => `[${name}="${Array.from(value, cssStringChar).join("")}"]`;
/** Returns the CSS selector of the elements a written target finds: its concern, and its key where it states one. */
export const concernSelector = ({ concern, key }: TWrittenTarget): string =>
	`${attributeSelector(CONCERN_ATTRIBUTE.concern, concern)}${key === undefined ? "" : attributeSelector(CONCERN_ATTRIBUTE.key, key)}`;
/** The refusal of a value that isn't a written page target, which gives examples of one. */
export const invalidPageTargetRefusal = (target: string): string => `${target} isn't a valid page target. Write one such as shu:chat-submit or shu:graph-node "a@test.com"`;

/** Returns the CSS selector of the elements `target` finds, as a page's own script selects them. Throws for a value that isn't a
 *  written target. */
export function targetSelector(target: string): string {
	const written = writtenTargetOf(target);
	if (written === undefined) throw new Error(invalidPageTargetRefusal(target));
	return concernSelector(written);
}
/** The refusal of a tag that isn't a custom element's name, so no concern can be derived from it. */
export const notCustomElementNameRefusal = (tag: string): string => `${tag} isn't a custom element's name, so no concern can be derived from it`;

/** The concern a custom element's name states: the part before its first hyphen as the prefix, and the rest as the local name.
 *  Throws for a name that isn't a custom element's. */
export function concernOfElement(tag: string): string {
	if (!isCustomElementName(tag)) throw new Error(notCustomElementNameRefusal(tag));
	const at = tag.indexOf("-");
	return `${tag.slice(0, at)}:${tag.slice(at + 1)}`;
}

/** A property of a source domain that a statement reads or checks: a page's text, a file's text. `read` copies the value,
 *  within `maxBytes` bytes; the declarations check refuses a property that omits `maxBytes`. `evaluate` checks a
 *  comparison without copying; a comparison of an operator it doesn't state goes through `read`. */
export type TSourceProperty = {
	/** The value domain of the property: a registered domain key, or one of `string`, `number`, `boolean`, `json`. */
	domain: string;
	/** The schema checking the property value or the arguments of a keyed access, where it isn't just its domain's. */
	schema?: z.ZodType;
	/** Whether the property takes a subkey, as `x.map.key` reads it. */
	keyed?: boolean;
	/** The largest payload a read into Node may copy. */
	maxBytes: number;
	/** Reads the property value of `subject`, the domain's value, within `maxBytes`, refusing where it holds more. */
	read: (subject: unknown, world: TWorld, subpath?: readonly string[]) => Promise<unknown>;
	/** Checks a comparison of the property without copying its value, returning the verdict and the byte length. Returns
	 *  undefined for an operator it doesn't state, so the step reads the value and compares it, within `maxBytes`. */
	evaluate?: (subject: unknown, operator: TPropertyOperator, expected: unknown, world: TWorld, subpath?: readonly string[]) => Promise<TPropertyVerdict | undefined>;
};

/** The word a line, a view and the parser use for one record of a domain, and for any number of them. */
export type TCommonNoun = { singular: string; plural: string };

export type TDomainDefinition = {
	/** Where the definition was declared. Its class's ontology node and each axiom the class states cite it. */
	readonly origin: TDeclaredOrigin;
	selectors: string[];
	/** The common noun of the records of a domain whose records the store persists, singular and plural. A domain that doesn't
	 *  persist records states none: its term names a value, not a kind of record. Every persisted domain states one, which the step
	 *  rules refuse a domain without, so a line's noun and a view's label come from the declaration and not from the type's name. */
	noun?: TCommonNoun;
	schema: z.ZodType;
	/** The readable properties of a source domain, by the name a path into the domain's value takes them. A record type
	 *  doesn't declare these: its fields the store reads directly are its properties. */
	properties?: Record<string, TSourceProperty>;
	coerce?: TDomainCoercer;
	comparator?: TDomainComparator;
	values?: string[];
	/** Whether a word names a member of a domain whose members are the registered entries. The members are too many to
	 *  list in a step's description, so this function checks a bare word and `values` doesn't. */
	names?: (term: string) => boolean;
	/** Whether its value is the term its line writes and not a variable or an environment value the term names. */
	written?: boolean;
	/** Whether the words of a connective that `term`, as its line writes it, holds outside quotes are its own, as the `and` of a class expression or between two items of a list is.
	 *  The bare term of a domain that doesn't state this doesn't hold a connective, since the connective there joins two statements. */
	holdsConnectives?: (term: string) => boolean;
	/** Whether a written domain reads the value of a variable its line names in backticks, as a composed record's data is read, while a
	 *  bare or a quoted term stays the term its line writes. */
	readsVariable?: true;
	/** Whether a parameter of this domain takes a value of any domain unchanged, as a string, a variable's value and a waypoint's
	 *  argument do, so the value isn't coerced or refused. */
	takesAny?: boolean;
	/** Whether each `{name}` in its written term is given the value `name` resolves to, as a variable's name is. */
	filled?: boolean;
	/** How a text a line states for a parameter of this domain takes the value of each `{name}` in it, where the domain's text has a syntax of its own, as a query has. A domain
	 *  that states none takes each value as its text, and as JSON where the text is JSON. */
	writes?: TValueWriter;
	/** Returns why a term a line writes isn't a value of this domain, with what to write in its place, or undefined where it is
	 *  one. `origin` states whether the line quotes the term or names a variable by it. The resolver calls it as a line resolves, so a line that writes a refused term
	 *  doesn't resolve. */
	refuses?: (term: string, steppers: readonly import("../steps/domains/stepper.js").AStepper[], origin: TOrigin) => string | undefined;
	/** Returns a term a line writes in the notations a reader checks it by, such as a formal notation and a plain-English
	 *  reading. Validating a line returns each reading, which the step input shows beside the line. */
	reading?: (term: string) => string;
	/** Returns the terms that complete a term a line writes, such as the names that begin with its last word. Validating a
	 *  line whose term this domain refuses returns them, which the step input offers in place of the term. */
	completions?: (term: string) => string[];
	/** Returns what a step's line, events and record state in place of a value of this domain, in the step's line and in each statement the line holds. It applies to a
	 *  value too large to repeat, such as a file's bytes, and to one that isn't recorded, such as the token of an invite's link. */
	recordedAs?: (value: unknown) => string;
	description: string;
	/** The media type of the domain's description, where the domain declares one. A surface that shows the description renders it
	 *  in that media, as a markdown description renders through `<shu-markdown>`. */
	descriptionMedia?: string;
	/** The stepper that registered this domain. registerDomains sets it. */
	stepperName?: string;
	/** The hypermedia topology (label, id, property rels, edges, indexes) or a ranges-only topology. Undefined for a domain that doesn't declare a topology. */
	topology?: TDomainTopology;
	/** UI metadata such as slot, component, JS source and preview. Hypermedia renderers such as the SHU SPA read it. Its `component` names a
	 *  custom element, which `registerDomains` checks with `isCustomElementName`, since a page renders the name as markup. Its `preview`
	 *  names the read a form calls with a term of the domain. */
	ui?: TDomainUi;
	/** The list its products hold, for a domain whose products hold one, which the list combinators read. */
	list?: TListDeclaration;
	/** The members a quantifier ranges over, for a domain whose members a read returns. */
	members?: TDomainMembers;
};

/**
 * The members of a domain that a read returns, each a list's item: its id, which a quantifier binds to its variable, and its fields,
 * which a statement reads as `variable.field`. `read` returns the members that ended by `endedBy`, the epoch time in milliseconds at
 * which the quantifier's step started, so a step doesn't range over itself, its parts or a later step. A domain that states
 * `indexed` takes the query of a list combinator's filters, order, offset and limit, and its store applies it. A filter or an order
 * of a field it doesn't index is refused. A domain that doesn't state `indexed` returns every member, and each combinator's listing
 * applies to them.
 */
export type TDomainMembers = { indexed?: readonly string[]; read: (world: TWorld, endedBy: number, query: TListQuery) => Promise<TListItem[]> };

/** A domain as registration holds it. Registration supplies a coercer from the schema where the definition doesn't state one. */
/** A domain as actuality registers it: its definition, its coercer, and where `declareDomain` was called for it, which its declaration
 *  links as its source. */
/** A registered domain, whose origin registration resolved to its module's source or its feature's step. */
export type TRegisteredDomain = Omit<TDomainDefinition, "origin"> & { readonly origin: TDeclarationOrigin; coerce: TDomainCoercer };
