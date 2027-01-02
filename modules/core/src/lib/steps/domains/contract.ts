/**
 * A step's contract: what a call of the step produces, what it states about its parameters and products, what must hold before
 * it, the writes beyond its products, and whether it rests on input from outside actuality. A step that returns products or writes
 * records declares `contract`, and every reader reads its products through `contractProducts`: dispatch, the registry, discovery,
 * the JSON Schema a step exposes, the page's catalogue, the context harvest and the logic module's producer rules. A statement is a
 * term built from consts: a relation declared once, applied to the step's parameters, its products, the call's principal and the
 * fields of record types. The browser imports this module.
 */
import * as z from "zod";
import { DOMAIN_CLAUSE, DomainKeySchema, normalizeDomainKey } from "../../domains/domains.js";
import type { TVerdict } from "../../domains/protocol.js";
import type { TRecordName, WRITE_VERB } from "../../records/domains/unit.js";
import { isRead, leavesRecord } from "../../domains/actions.js";
import { HAIBUN_URN, OUTSIDE_ACTION, type TOutsideAction } from "../../domains/vocabularies.js";
import { isPersisted, levelsOf, topologyEdges, type AccessLevel, type TDomainTopology, type THypermediaTopology, type TRecordNamespace } from "../../domains/resources.js";

/** The key of the form that names the statement parameter whose products a step returns as its own. */
const OF = "of";

/** The products a step's call returns, in one of three forms: the domain of its products; a map of each product field to its
 *  domain; or `{ of: <statement parameter> }`, for a step that returns the products of the statement it runs, which take the
 *  domain that the statement's last step names. */
type TContractProducts<D extends string = string> = D | { readonly [OF]: string } | Readonly<Record<string, D>>;

/** A field of a record type: the type's stored label and a key of its schema, so a renamed field fails to compile. */
export type TField = { readonly persistedAs: string; readonly key: string };

/** An edge of a relation that statements name, which a record of any type holds, such as `mentions`. */
type TRelationChange = { readonly relation: string };
/** Every field and edge of a record type whose records a step writes whole. */
type TRecordChange = { readonly persistedAs: string; readonly key?: never };
/** Every field and edge of a record of the type the step's parameter `typeOf` names, as a step that takes the type it writes does. */
type TTypeOfChange = { readonly typeOf: string };
/** Every field and edge of a record of each type the units a step gives the store name, as a step that writes the records its
 *  input holds does. */
type TUnitsGivenChange = { readonly unitsGiven: true };
/** A write beyond a step's products: a field of a record type, an edge of a relation that a record of any type holds, every field
 *  and edge of a record type, of the type a parameter names, or of the types of the units the step gives the store. */
export type TChange = TField | TRelationChange | TRecordChange | TTypeOfChange | TUnitsGivenChange;
/** Returns the change of the edges of `relation` from a record of any type. */
export const relationChange = (relation: string): TRelationChange => ({ relation });
/** Returns the change of every field and edge of the records of the type stored as `persistedAs`. */
export const recordChange = (persistedAs: string): TRecordChange => ({ persistedAs });
/** Returns the change of every field and edge of a record of the type the step's parameter `parameter` names. */
export const typeOfChange = (parameter: string): TTypeOfChange => ({ typeOf: parameter });
/** The change of every field and edge of a record of each type the units the step gives the store name. */
export const UNITS_GIVEN: TUnitsGivenChange = { unitsGiven: true };
/** Whether a change lists a record type whole. */
export const isRecordChange = (change: TChange): change is TRecordChange => "persistedAs" in change && !("key" in change);
/** Whether a change lists a field of a record type or a relation. */
const isListedChange = (change: TChange): change is TField | TRelationChange => "relation" in change || "key" in change;

/** Returns the field `key` of the record type that `definition` declares. */
export function field<S extends z.ZodObject>(definition: { readonly schema: S; readonly topology: { readonly persistedAs: string } }, key: keyof z.infer<S> & string): TField {
	return { persistedAs: definition.topology.persistedAs, key };
}

/** Returns the edge `key` of the record type `definition` declares, as a field a contract states complete, so a check reads the
 *  records the edge reaches. Throws where the type doesn't declare the edge. */
export function edge(definition: { readonly topology: Pick<THypermediaTopology, "persistedAs" | "properties" | "edges"> }, key: string): TField {
	const { topology } = definition;
	if (topologyEdges(topology)[key] === undefined) throw new Error(`${topology.persistedAs} doesn't declare the edge ${key}. Name an edge its topology declares.`);
	return { persistedAs: topology.persistedAs, key };
}

/** A relation that statements share, declared once as a named const by the stepper whose rules state it: its name, its phrase,
 *  and the N3 rules that derive it, which are empty where the relation is a recorded fact. The phrase is the sentence of a
 *  statement that holds, such as `{capability} is revoked`, and its placeholders name the relation's places in order, which are
 *  its arity. A negated statement reads as the phrase inside the `not that` combinator (`NOT_THAT_GWTA`). */
export type TRelation = { readonly name: string; readonly phrase: string; readonly rules: string };

/** The phrase of the `not that` combinator, which states the negation of a step's line and of a statement of facts. */
export const NOT_THAT_GWTA = `not that {statements: ${DOMAIN_CLAUSE}}`;
/** The place of `NOT_THAT_GWTA` that holds the negated statement. */
export const NEGATED_PLACE = "statements";

/** A derivation of a record's id from the call's values of its arguments, as a named function, whose name the notation states. */
export type TDerivation = (...values: string[]) => string;

/** The record of a type whose id a derivation returns over the call's values of its arguments. */
export type TDerived = { readonly persistedAs: string; readonly derivation: TDerivation; readonly args: readonly TContractArgument[] };

/** What a statement's argument names: a parameter of the step by its name, the call's products, the call's principal by its IRI or as
 *  its record, a field, or the record a derivation names. */
export type TContractArgument =
	| { readonly parameter: string }
	| { readonly products: true }
	| { readonly principal: true; readonly asRecord?: true }
	| TField
	| { readonly derived: TDerived };

/** A statement: a relation applied to its arguments, or its negation. */
export type TStatement = { readonly relation: TRelation; readonly args: readonly TContractArgument[]; readonly negated: boolean };

/** Returns the statement that `relation` holds of `args`. */
export const holds = (relation: TRelation, ...args: TContractArgument[]): TStatement => ({ relation, args, negated: false });
/** Returns the statement that `relation` doesn't hold of `args`. */
export const doesntHold = (relation: TRelation, ...args: TContractArgument[]): TStatement => ({ relation, args, negated: true });
/** The argument that names the step's parameter `name`. */
export const parameter = (name: string): TContractArgument => ({ parameter: name });
/** The argument that names the call's products, and the one that names the call's principal. */
export const PRODUCTS: TContractArgument = { products: true };
export const PRINCIPAL: TContractArgument = { principal: true };
/** The argument that names the call's principal as the Principal record its DID names, which an edge to a Principal reaches, such as
 *  a capability's controller. Actuality acting as itself is `ACTUALITY_PRINCIPAL`, which a rule states by its IRI. */
export const PRINCIPAL_RECORD: TContractArgument = { principal: true, asRecord: true };
/** Returns the argument that names the record of the type `definition` declares whose id `derivation` returns over the call's
 *  values of `args`, which a check reads by its typed CURIE. Throws where the derivation is anonymous. */
export function derived(definition: { readonly topology: { readonly persistedAs: string } }, derivation: TDerivation, ...args: TContractArgument[]): TContractArgument {
	if (derivation.name === "") throw new Error("a derived argument's derivation is anonymous, and its notation names it. Declare the derivation as a named function");
	return { derived: { persistedAs: definition.topology.persistedAs, derivation, args } };
}
/** The principal of a call that actuality makes as itself, which holds every action. */
export const ACTUALITY_PRINCIPAL = HAIBUN_URN.actuality;

/** The verbs dispatch writes a step's products with: a record the store doesn't hold, or fields merged into what it holds. */
export type TProductsVerb = typeof WRITE_VERB.create | typeof WRITE_VERB.merge;

/** The parts of a step's contract that a read and a write both state. A descriptor's contract names its domains by their keys.
 *  `states` holds over the parameters and the products, and `requires` over recorded facts before the call. `complete` lists
 *  the fields whose records this instance holds in full: a check reads the records an argument names, and the records each
 *  listed edge reaches, and a negated statement over fields the list holds is proved where those records don't derive it
 *  and each record the statement names is held.
 *  `assumed` states that the products rest on a model's output or a parser's reading of outside input, so every fact they hold
 *  carries the assumption. */
type TContractParts<D extends string> = {
	readonly products?: TContractProducts<D>;
	readonly assumed?: true;
	readonly states?: readonly TStatement[];
	readonly requires?: readonly TStatement[];
	readonly complete?: readonly TField[];
};

/** A step's contract. `changes` lists the fields of the writes beyond the products, empty where its only writes are its products.
 *  `written` names the verb dispatch writes the products with, as one record of the stored type of their domain, once `states`
 *  holds over them; a step that writes its own products declares it too. `actionType` states the schema.org Action type of what the
 *  step does outside the store, where it differs from the type its stepper's `declareSteps` states. A step is a read where it writes
 *  nothing and does nothing outside the store, which `isRead` derives. */
export type TStepContract<D extends string = string> = TContractParts<D> & {
	readonly read?: never;
	readonly written?: TProductsVerb;
	readonly changes?: readonly TChange[];
	readonly actionType?: TOutsideAction;
};

/** A contract as a descriptor carries it: its products, its `requires` and `states` statements as their sentences, `read`, which
 *  states whether the step is a read as `isRead` derives it, its `actionType` outside the store, `assumed` where its products rest on outside input, and
 *  `changes`, the types its contract names whose records it writes or removes beyond its products, and `changesAnyType` where it changes
 *  records of a type its contract doesn't name: one a parameter or the units given name, or one that holds a relation. A call that requests a read names such a
 *  step, and actuality returns the result of a read over a transport without recording a step. The statement form of the
 *  products has the shape of a map of one field, `of`, which `contractProducts` reads as the statement form. */
export const StepContractSchema = z.object({
	read: z.boolean(),
	actionType: z.enum(Object.values(OUTSIDE_ACTION)).optional(),
	assumed: z.literal(true).optional(),
	products: z.union([DomainKeySchema, z.record(z.string(), DomainKeySchema)]).optional(),
	changes: z.array(z.string().min(1)).min(1).optional(),
	changesAnyType: z.literal(true).optional(),
	requires: z.array(z.string().min(1)).optional(),
	states: z.array(z.string().min(1)).optional(),
});
export type TContractSentences = z.infer<typeof StepContractSchema>;
/** A contract as a page's fixture states it: its products, and its statements' sentences, without the domain keys' brand. */
export type TStatedContract = {
	readonly read: boolean;
	readonly actionType?: TOutsideAction;
	readonly products?: TContractProducts;
	readonly changes?: readonly string[];
	readonly requires?: readonly string[];
	readonly states?: readonly string[];
};

/** The heading of each kind of a contract's statements, as a reader reads it: what holds before a call, and what holds after it. */
const CONTRACT_SAID = { requires: "Before the call", states: "After the call" } as const;

/** What a contract states of products that rest on outside input. */
export const ASSUMED_SAID = "Its products rest on outside input, and each fact they hold is assumed.";

/** What a contract states of a read that actuality records, a ViewAction. */
export const RECORDED_READ_SAID = "Actuality records each call.";

/** The lines that state a descriptor's contract: what it requires and states, its assumption, and that actuality records a read. */
export const contractLines = (contract: TContractSentences | undefined): string[] => [
	...(["requires", "states"] as const).flatMap((check) => {
		const sentences = contract?.[check];
		return sentences === undefined ? [] : [`${CONTRACT_SAID[check]}: ${sentences.join("; ")}.`];
	}),
	...(contract?.assumed ? [ASSUMED_SAID] : []),
	...(contract?.read && leavesRecord({ contract }) ? [RECORDED_READ_SAID] : []),
];

/** A step's description with its contract's sentences, as a control's tooltip and accessible description state it. */
export const describedWithContract = ({ description, contract }: { readonly description: string; readonly contract?: TContractSentences }): string =>
	[description, ...contractLines(contract)].join(" ");

/** The products a contract declares, in the one form it states: the domain, the domain of each field, or the statement
 *  parameter. A step without a contract has an empty form. */
type TDeclaredProducts<D extends string = string> = { readonly domain?: D; readonly fields?: Readonly<Record<string, D>>; readonly of?: string };

const isStatementProducts = (products: object): products is { readonly [OF]: string } => {
	const keys = Object.keys(products);
	return keys.length === 1 && keys[0] === OF;
};

/** Returns the products the contract of a step or a descriptor declares. */
export function contractProducts<D extends string>({ contract }: { readonly contract?: Pick<TStepContract<D>, "products"> }): TDeclaredProducts<D> {
	const products = contract?.products;
	if (products === undefined) return {};
	if (typeof products === "string") return { domain: products };
	if (isStatementProducts(products)) return { of: products[OF] };
	return { fields: products as Readonly<Record<string, D>> };
}

/** Whether the contract declares what its step's products are, by a domain or by fields, so the step has a result schema. A step that returns its statement's
 *  products doesn't: the statement declares them. */
export function declaresProducts(step: { readonly contract?: Pick<TStepContract, "products"> }): boolean {
	const { domain, fields } = contractProducts(step);
	return domain !== undefined || fields !== undefined;
}

/** Returns each domain the contract declares its products in: the domain, or the domain of each field. */
export function productDomains(step: { readonly contract?: Pick<TStepContract, "products"> }): string[] {
	const { domain, fields } = contractProducts(step);
	if (domain !== undefined) return [domain];
	return fields === undefined ? [] : Object.values(fields);
}

/** A domain as a write's products read it: its topology, which states a stored type and its level where it declares one. */
type TProductsDomain = { readonly topology?: TDomainTopology };

/** The refusal of a write whose products are in a domain that the domains a step reads don't hold, which names the domain. */
export const unreadProductsDomainRefusal = (domain: string): string =>
	`a write's products are in the domain ${domain}, which the domains read don't hold. Read the domains of the stepper that declares it`;

/** The refusal of a write whose changes name a stored type that the domains a step reads don't store, which names the type. */
export const unstoredChangeRefusal = (persistedAs: string): string =>
	`a write's changes name the type ${persistedAs}, which the domains read don't store. Read the domains of the stepper that declares it`;

/**
 * Returns the levels at which a step's call writes records: the level each stored type of its products declares where its
 * contract declares `written`, and the level of each type its `changes` names, whole or by a field. A route that calls the
 * step, and a page that runs it, holds the write action of each. A step that doesn't declare `written` doesn't have its products
 * written, a products domain that doesn't declare a stored type isn't a record, and a read doesn't write. Throws where `domains`
 * doesn't hold a products domain or a stored type `changes` names.
 */
export function writeLevels(step: { readonly contract?: TStepContract }, domains: Readonly<Record<string, TProductsDomain>>): AccessLevel[] {
	const written = step.contract?.written === undefined ? [] : productDomains(step);
	const products = written.flatMap((domain) => {
		const declared = domains[normalizeDomainKey(domain)];
		if (declared === undefined) throw new Error(unreadProductsDomainRefusal(domain));
		return isPersisted(declared.topology) ? levelsOf(declared.topology) : [];
	});
	const changes = step.contract?.changes;
	const changed = (changes === undefined ? [] : changes).flatMap((change) => {
		if (!("persistedAs" in change)) return [];
		const declared = Object.values(domains).find(({ topology }) => isPersisted(topology) && topology.persistedAs === change.persistedAs)?.topology;
		if (!isPersisted(declared)) throw new Error(unstoredChangeRefusal(change.persistedAs));
		return levelsOf(declared);
	});
	return [...new Set([...products, ...changed])];
}

/** The term an argument renders as: a parameter by its name, the products, the principal, a field as `Type.key`, or a derived
 *  record as `Type:derivation(arguments)`. */
export const argumentTerm = (argument: TContractArgument): string => {
	if ("parameter" in argument) return argument.parameter;
	if ("products" in argument) return "products";
	if ("principal" in argument) return "principal";
	if ("derived" in argument) return `${argument.derived.persistedAs}:${argument.derived.derivation.name}(${argument.derived.args.map(argumentTerm).join(", ")})`;
	return `${argument.persistedAs}.${argument.key}`;
};

/** The namespace of the predicate each relation names. */
export const RELATION_NAMESPACE = HAIBUN_URN.relation;
/** The namespace of the term a field names in a statement, by its type's stored label and its key. */
export const FIELD_NAMESPACE = HAIBUN_URN.field;

/** Returns the N3 triple a statement asserts, with each argument as `termOf` writes it: the list of its arguments related to true by
 *  the relation's predicate. A negated statement asserts the same triple, which its check proves absent. */
export const statementN3 = ({ relation, args }: TStatement, termOf: (argument: TContractArgument) => string): string =>
	`(${args.map(termOf).join(" ")}) <${RELATION_NAMESPACE}${relation.name}> true .`;

/** Returns a statement in Unicode notation, as the views show it: `name(a, b)`, with `¬` before a negation. */
export const statementNotation = ({ relation, args, negated }: TStatement): string => `${negated ? "¬" : ""}${relation.name}(${args.map(argumentTerm).join(", ")})`;

/** The statements a call is checked against: those that hold before its action, and those that hold over its products. */
export const CONTRACT_CHECK = { requires: "requires", states: "states" } as const;
export type TContractCheck = (typeof CONTRACT_CHECK)[keyof typeof CONTRACT_CHECK];

/** What a check reads a call by: its arguments by parameter name, its principal, and its products once its action returned them.
 *  A check replaces each argument of a statement by the call's value of it. A call actuality makes as itself states
 *  `ACTUALITY_PRINCIPAL`, and a call without a principal or every action doesn't state one. `links` names the parameters the step
 *  declares in the link domain, whose values are IRIs, so a check states each as a named node, as a record states a field whose values
 *  are IRIs. A call that doesn't state it has none. */
export type TContractCall = {
	readonly parameters: Readonly<Record<string, unknown>>;
	readonly principal?: string;
	readonly products?: unknown;
	readonly links?: readonly string[];
};

/** A statement's verdict in a call's check: the statement and its sentence, proved, refuted or unknown, and the triple that
 *  determined it, with the record the statement names that isn't held for the caller where that left it unknown. */
export type TStatementVerdict = {
	readonly statement: TStatement;
	readonly sentence: string;
	readonly verdict: TVerdict;
	readonly decidedBy: string;
	readonly unheld?: TRecordName;
};

/** The statements a check reads and the fields its contract states complete. */
export type TContractChecking = { readonly statements: readonly TStatement[]; readonly complete: readonly TField[] };

/** A call's check: each statement's verdict, and the N3 facts the check read, the call's and those of the records it read. */
export type TContractChecked = { readonly verdicts: readonly TStatementVerdict[]; readonly facts: string };

/** The namespace of the IRI of each check of a contract, the predicate that relates a check to the formula of the facts it read, and the
 *  predicate that relates it to the namespace those facts name the instance's records under, which changes with the instance's origin. */
export const CHECK_NAMESPACE = HAIBUN_URN.check;
export const CHECK_READ = `${CHECK_NAMESPACE}read`;
export const CHECK_RECORDS = `${CHECK_NAMESPACE}records`;
/** The check of the records an assumed step's call wrote, against the fields each one's type states every member has. */
export const ASSUMED_CHECK = "assumed";

/** The checks of the claims an assumed step's records make under the ontology: each record's identity with a record the store holds,
 *  and each record's consistency with the ontology. A check's facts are the premises its proof read, which a why view proves again. */
export const CLAIM_CHECK = { identity: "identity", consistency: "consistency" } as const;
export type TClaimCheck = (typeof CLAIM_CHECK)[keyof typeof CLAIM_CHECK];
/** Each claim check by the IRI of its check, as `checkN3` names it. */
export const CLAIM_CHECK_IRIS: ReadonlyMap<string, TClaimCheck> = new Map(Object.values(CLAIM_CHECK).map((check) => [`${CHECK_NAMESPACE}${check}`, check]));

/** Returns the relation that a record holds a value of the field `field`, which its type states every member has (`required`),
 *  derived over `iri`, the field's IRI. */
export const requiredRelation = ({ persistedAs, key }: TField, iri: string): TRelation => ({
	name: `${persistedAs}_has_${key}`,
	phrase: `{record} has its ${key}`,
	rules: `{ ?record <${iri}> ?value } => { (?record) <${RELATION_NAMESPACE}${persistedAs}_has_${key}> true } .`,
});

/** Returns a check's facts as N3: the check's IRI related by `CHECK_RECORDS` to the namespace of `records`, which the facts name the
 *  instance's records under, and by `CHECK_READ` to the formula of the facts it read. */
export const checkN3 = (check: TContractCheck | typeof ASSUMED_CHECK | TClaimCheck, facts: string, { namespace }: TRecordNamespace): string =>
	`<${CHECK_NAMESPACE}${check}> <${CHECK_RECORDS}> <${namespace}> ; <${CHECK_READ}> { ${facts} } .`;

/** Returns the statements of a step's contract that a check of `check` reads, empty where the contract doesn't state them, and
 *  the fields the contract states complete. */
export function contractChecking(step: { readonly contract?: TStepContract }, check: TContractCheck): TContractChecking {
	const statements = step.contract?.[check];
	const complete = step.contract?.complete;
	return { statements: statements === undefined ? [] : statements, complete: complete === undefined ? [] : complete };
}

/** The writes the contract of a step in progress allows: the stored label of each type its products are written as or `changes`
 *  lists whole, whose records the step writes whole or in part, and each field and relation `changes` lists. `step` names the step, and `refused` holds each
 *  write a store refused during the step, as `Type.field`, which the step's record lists, and `written` each record a store
 *  wrote, which the check of an assumed step reads. */
export type TStepWrites = {
	readonly step: string;
	readonly products: readonly string[];
	readonly changes: readonly (TField | TRelationChange)[];
	/** The parameters whose named type the step writes whole, which `namedWrites` adds to `products` once the call's arguments are read. */
	readonly typeOf: readonly string[];
	/** Whether the step writes whole each type that the units it gives the store name. */
	readonly unitsGiven: boolean;
	readonly refused: string[];
	readonly written: TRecordName[];
};

/** Returns the writes a step's contract allows, or undefined for a write that doesn't declare `changes`, whose writes aren't
 *  checked, and which the repository rules refuse. A read writes nothing, so it is checked as allowing no write. */
export function stepWrites(step: { readonly contract?: TStepContract }, name: string, persistedAsOf: (domain: string) => string | undefined): TStepWrites | undefined {
	const declared = step.contract?.changes;
	const read = isRead(step);
	if (declared === undefined && !read) return undefined;
	const changes = declared === undefined ? [] : declared;
	const whole = changes.filter(isRecordChange).map(({ persistedAs }) => persistedAs);
	const products = read ? [] : [...contractWrites({ contract: { products: step.contract?.products } }, persistedAsOf), ...whole];
	const typeOf = changes.flatMap((change) => ("typeOf" in change ? [change.typeOf] : []));
	return { step: name, products, changes: changes.filter(isListedChange), typeOf, unitsGiven: changes.some((change) => "unitsGiven" in change), refused: [], written: [] };
}

/** The refusal of an argument that doesn't name the type a parameter of `step` names, which names the step, the parameter and the argument. */
export const namedTypeRefusal = (step: string, parameter: string, argument: unknown): string =>
	`${step} writes the type its {${parameter}} names, and the call states ${JSON.stringify(argument)}`;

/** Returns the writes of a step's call once its arguments are read: the type each parameter of `typeOf` names is written whole, as
 *  a product is. The refused and written records stay those of `writes`, which the step's record lists. Throws where such an
 *  argument doesn't name a type. */
export function namedWrites(writes: TStepWrites, args: Readonly<Record<string, unknown>>): TStepWrites {
	const named = writes.typeOf.map((parameter) => {
		const type = args[parameter];
		if (typeof type !== "string" || type === "") throw new Error(namedTypeRefusal(writes.step, parameter, type));
		return type;
	});
	return named.length === 0 ? writes : { ...writes, products: [...writes.products, ...named] };
}

/** Returns each record type a step's call writes: the stored label of each product domain that `persistedAsOf` returns one for,
 *  and the type of each field the contract lists in `changes`. */
export function contractWrites(step: { readonly contract?: TStepContract }, persistedAsOf: (domain: string) => string | undefined): string[] {
	const derived = productDomains(step).flatMap((domain) => {
		const persistedAs = persistedAsOf(domain);
		return persistedAs === undefined ? [] : [persistedAs];
	});
	const changes = step.contract?.changes;
	const listed = changes === undefined ? [] : changes.flatMap((change) => ("persistedAs" in change ? [change.persistedAs] : []));
	return [...new Set([...derived, ...listed])];
}
