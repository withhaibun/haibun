/**
 * The shape of a domain as a stepper declares it and as actuality registers it: its schema, its coercer and comparator, the
 * properties of a source domain, and the members a quantifier ranges over.
 */
import type { TComparisonOperator } from "../steps/domains/statement-ast.js";
import type * as z from "zod";
import type { TDeclarationOrigin, TDeclaredOrigin } from "./declared-at.js";
import type { TListDeclaration, TListItem, TListQuery } from "./lists.js";
import type { TWorld } from "../actuality/domains/world.js";
import type { TDomainTopology } from "./domain-topology.js";

/** Where a value is coerced: the seqPath of the step it fills, the path of the feature that states it, and the steppers. A
 *  call from a transport doesn't have a feature, so its path is undefined. */
export type TCoercionSite = { seqPath: import("./protocol.js").TSeqPath; path: string | undefined; steppers: import("../steps/domains/stepper.js").AStepper[] };

/** Parses a step value, or another proto, into the domain's native representation. A domain whose value depends on the
 *  step it fills, as `statement`'s does, reads the site. */
type TDomainCoercer = (proto: import("./protocol.js").TStepValue, site?: TCoercionSite) => import("./protocol.js").TStepValueValue;

/** Comparator between two coerced domain values. */
type TDomainComparator = (value: import("./protocol.js").TStepValueValue, baseline: import("./protocol.js").TStepValueValue) => number;

/** The checks an in-place property evaluator takes: the comparison operators a variable's comparison steps state, a glob's match
 *  (`matches`) and whether the property is there (`exists`). */
export type TPropertyOperator = Extract<TComparisonOperator, "eq" | "lt" | "gt" | "contains"> | "matches" | "exists";

/** What evaluating a property in place returned: the verdict, the byte length of the value behind it, and the value itself where
 *  it is small and public, as a count or a state is, so a refused comparison states what it read. */
export type TPropertyVerdict = { matches: boolean; byteLength: number; read?: string };

/** A custom element's name, as the HTML standard states it: a lower-case letter first, a hyphen, and lower-case letters alone. */
const CUSTOM_ELEMENT_NAME = /^[a-z][a-z0-9._\u00b7\u00c0-\uffff]*-[a-z0-9._\u00b7\u00c0-\uffff-]*$/;
/** Whether `tag` is a valid custom element's name, which a domain's UI component and an extension's tag are. */
export const isCustomElementName = (tag: string): boolean => CUSTOM_ELEMENT_NAME.test(tag);

/** A concern as a CURIE: a prefix and a local name, as `shu:actions-bar` names the element `shu-actions-bar`. */
const CONCERN_CURIE = /^[a-z][a-z0-9]*:[a-z][a-z0-9-]*$/;
/** Whether `value` is a concern's CURIE, by which a page target names an element. */
export const isConcernCurie = (value: string): boolean => CONCERN_CURIE.test(value);
/** The concern a custom element's name states: the part before its first hyphen as the prefix, and the rest as the local name.
 *  Throws for a name that isn't a custom element's. */
export function concernOfElement(tag: string): string {
	if (!isCustomElementName(tag)) throw new Error(`${tag} isn't a custom element's name, so it doesn't state a concern`);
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

export type TDomainDefinition = {
	/** Where the definition was declared. Its class's ontology node and each axiom the class states cite it. */
	readonly origin: TDeclaredOrigin;
	selectors: string[];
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
	// U-DECISION: a domain states that it holds a list of statements, so core's statement reads a conjunction's and a disjunction's
	// statements without naming the logic module's domains.
	/** Whether its written term is a list of statements its commas separate, as a conjunction's or a disjunction's is, so a
	 *  line's statement parses each of them. */
	statements?: true;
	/** Whether a written domain reads the value of a variable its line names in backticks, as a composed record's data is read, while a
	 *  bare or a quoted term stays the term its line writes. */
	readsVariable?: true;
	/** Whether a parameter of this domain takes a value of any domain unchanged, as a string, a variable's value and a waypoint's
	 *  argument do, so the value isn't coerced or refused. */
	takesAny?: boolean;
	/** Whether each `{name}` in its written term is given the value `name` resolves to, as a variable's name is. */
	filled?: boolean;
	/** Returns why a term a line writes isn't a value of this domain, with what to write in its place, or undefined where it is
	 *  one. The resolver calls it as a line resolves, so a line that writes a refused term doesn't resolve. */
	refuses?: (term: string, steppers: readonly import("../steps/domains/stepper.js").AStepper[]) => string | undefined;
	/** Returns a term a line writes in the notations a reader checks it by, such as a formal notation and a plain-English
	 *  reading. Validating a line returns each reading, which the step input shows beside the line. */
	reading?: (term: string) => string;
	/** Returns the terms that complete a term a line writes, such as the names that begin with its last word. Validating a
	 *  line whose term this domain refuses returns them, which the step input offers in place of the term. */
	completions?: (term: string) => string[];
	/** Returns what a step's record states in place of a value of this domain. It applies to a value too large to repeat
	 *  in a step's line, events and record, such as a file's bytes. */
	recordedAs?: (value: unknown) => string;
	description: string;
	/** The stepper that registered this domain. registerDomains sets it. */
	stepperName?: string;
	/** The hypermedia topology (label, id, property rels, edges, indexes) or a ranges-only topology. Undefined for a domain that doesn't declare a topology. */
	topology?: TDomainTopology;
	/** UI metadata such as slot, component and JS source. Hypermedia renderers such as the SHU SPA read it. Its `component` names a
	 *  custom element, which `registerDomains` checks with `isCustomElementName`, since a page renders the name as markup. */
	ui?: Record<string, unknown>;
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
