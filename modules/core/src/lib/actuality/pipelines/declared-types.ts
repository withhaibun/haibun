/**
 * The types and sets a feature declares with `declare type` and `declare set`: a persisted type from its hypermedia declaration, a JSON-LD @context or its
 * prose shorthand, and the refusals each declaration shares. VariablesStepper declares them from a feature's line or a call, and
 * WayfareStepper declares a saved type again from its saved declaration, with the origin it was first declared at.
 */
import { XSD_BOOLEAN, XSD_DATE, XSD_DATE_TIME, XSD_DECIMAL, XSD_INTEGER } from "../../domains/vocabularies.js";
import { runSteppers, type TWorld } from "../domains/world.js";
import { OK, type TActionResult } from "../../domains/protocol.js";
import { REFUSAL_CAUSE } from "../../domains/refusal.js";
import { refusalError, refusedResult, CausedRefusal, REMEDY, actionRefused, carriedRefusal, parseRefused } from "../../transport/domains/rpc-wire.js";
import { fieldRefusal } from "../../domains/refusal-terms.js";
import * as z from "zod";
import { errorDetail } from "../../domains/util.js";
import { itemAt } from "../../domains/item-at.js";
import { typeNameRefusal } from "../../domains/declared-names.js";
import { asDomainKey, mapDefinitionsToDomains, normalizeDomainKey, registerDomains } from "../../domains/domains.js";
import { fromJsonText } from "../../domains/json-text.js";
import { typeCollectionRemedy } from "../../domains/references.js";
import { buildConcernCatalog, HypermediaContextSchema, ADDRESS_TYPE, hypermediaDomainFromContext, type THypermediaContext } from "../../domains/hypermedia.js";
import { Access, AccessLevelSchema, CLASS_LABEL, REL_CONTEXT, LinkRelations, isPersisted, type TRel, type TDomainDefinition } from "../../domains/resources.js";
import { ORIGIN_IN, type TDeclarationOrigin } from "../../domains/declared-at.js";
import { declaredPathOf } from "./waypoint-cycles.js";
import { DOMAIN_LABEL } from "../../records/domains/domain-record.js";
import { quadObservations } from "../../steps/domains/quad-types.js";
import type { TFeatureStep } from "../../steps/domains/stepper.js";
import { doStepperCycle } from "../../steps/pipelines/stepper-cycles.js";
import { formatSeqPath } from "../domains/seq-path.js";

/** The field of a type's declaration that names the types it doesn't share a record with. */
const DISJOINT_WITH = "@disjointWith";
/** The cause of a declaration refused for naming, as a type it doesn't share a record with, a name that isn't a declared type. */
export const UNDECLARED_DISJOINT = { cause: REFUSAL_CAUSE.invalid, field: DISJOINT_WITH, issue: "undeclared-type" } as const;
/** The issue of a declaration whose domain is already registered. */
export const REGISTERED_DOMAIN = "registered-domain";
/** The fields of a declaring line a refusal names. */
export const DECLARE_FIELD = { domain: "domain", spec: "spec", members: "members" } as const;

/** The issue of each clause of a type's prose declaration that doesn't parse. */
export const DECLARATION_ISSUE = {
	idField: "id-field",
	unknownRelation: "unknown-relation",
	unknownFieldType: "unknown-field-type",
	unrecognizedClause: "unrecognized-clause",
	storageLevel: "storage-level",
} as const;

/** The refusal of a type's declaration whose clause doesn't parse: the declaration's field and the clause's issue, with the remedy that
 *  edits the declaration, and `detail` as its message. */
const declarationRefused = (issue: (typeof DECLARATION_ISSUE)[keyof typeof DECLARATION_ISSUE], detail: string): CausedRefusal =>
	refusalError(fieldRefusal(DECLARE_FIELD.spec, issue), detail);

/** Returns the refusal of a declaring line whose `field` doesn't parse, with the remedy that edits the field. */
export const unparsedRefusal = (field: string, error: unknown): TActionResult => refusedResult(fieldRefusal(field, errorDetail(error)));

/** The domain key a persisted type's name registers as. */
export const declaredTypeKey = (domain: string): string => normalizeDomainKey(domain.toLowerCase());

/** The types and the sets that are declared while actuality runs, in the world they register in. */
export class TypeDeclarations {
	readonly #world: TWorld;

	constructor(world: TWorld) {
		this.#world = world;
	}

	/** Where a step declares: its feature's step, with the source of the feature's file where a package holds it, or the step of a call outside a
	 *  feature, such as an RPC's. */
	originOf({ source, seqPath }: Pick<TFeatureStep, "source" | "seqPath">): TDeclarationOrigin {
		if (source === undefined) return { in: ORIGIN_IN.call, seqPath: formatSeqPath(seqPath) };
		const sourcePath = declaredPathOf(this.#world, source);
		return { in: ORIGIN_IN.feature, path: source.path, seqPath: formatSeqPath(seqPath), ...(sourcePath === undefined ? {} : { sourcePath }) };
	}

	/** Returns the refusal of a declaration of `domainKey` where the world registers that domain already, with the remedy that opens the
	 *  registered type, or undefined where it doesn't. */
	registeredRefusal(domainKey: string): TActionResult | undefined {
		const registered = this.#world.domains[domainKey];
		if (registered === undefined) return undefined;
		const opened = isPersisted(registered.topology) ? registered.topology.persistedAs : domainKey;
		return actionRefused({ cause: REFUSAL_CAUSE.invalid, field: DECLARE_FIELD.domain, issue: REGISTERED_DOMAIN }, typeCollectionRemedy(opened));
	}

	/** Registers what a declaration made while actuality runs defines, and announces the record of its domain, and of its type where it declares one, which the store derives from the declarations from now on. */
	define(definition: TDomainDefinition): void {
		registerDomains(this.#world, [[definition]]);
		const { topology } = definition;
		const derived = [{ label: DOMAIN_LABEL, id: asDomainKey(definition.selectors) }, ...(isPersisted(topology) ? [{ label: CLASS_LABEL, id: topology.persistedAs }] : [])];
		const timestamp = this.#world.clock.now();
		const quads = derived.map(({ label, id }) => ({ subject: id, predicate: LinkRelations.NAME.rel, object: id, namedGraph: label, accessLevel: Access.unrestricted, timestamp }));
		for (const observation of quadObservations(`declared-${quads[0]?.subject}-${timestamp}`, timestamp, quads)) this.#world.eventLogger.emit(observation);
	}

	/** Registers the persisted type `domain` as `checked` returns it. A refused declaration leaves the registered types as they were. */
	async declare(domain: string, spec: string, origin: TDeclarationOrigin): Promise<TActionResult> {
		const checked = await this.checked(domain, spec, origin);
		if ("ok" in checked) return checked;
		this.define(checked.definition);
		return OK;
	}

	/** Returns the definition of the persisted type `domain` from its declaration `spec` at `origin`, which registers in the world, with its
	 *  topology and schema and the declared types that don't share a record with it. Refuses a domain already registered, a name another type
	 *  or the served context has, a declaration that doesn't parse, a type it names that isn't declared, and a type that a stepper's store can't hold. */
	async checked(domain: string, spec: string, origin: TDeclarationOrigin): Promise<{ definition: TDomainDefinition } | TActionResult> {
		const domainKey = declaredTypeKey(domain);
		const registered = this.registeredRefusal(domainKey);
		if (registered !== undefined) return registered;
		const named = typeNameRefusal(this.#world.domains, domainKey, domain);
		if (named !== undefined) return unparsedRefusal(DECLARE_FIELD.domain, named);
		try {
			const doc: THypermediaContext = spec.startsWith("{") ? fromJsonText(HypermediaContextSchema).parse(spec) : parseHypermediaDeclProse(domain, spec);
			const persisted = Object.values(this.#world.domains).flatMap(({ topology }) => (isPersisted(topology) ? [topology.persistedAs] : []));
			const unknown = (doc[DISJOINT_WITH] === undefined ? [] : doc[DISJOINT_WITH]).filter((type) => !persisted.includes(type));
			if (unknown.length > 0) return actionRefused(UNDECLARED_DISJOINT, { do: REMEDY.edit, field: DISJOINT_WITH });
			const { topology, schema } = hypermediaDomainFromContext(domain, doc);
			const definition: TDomainDefinition = { selectors: [domain.toLowerCase()], schema: fromJsonText(schema), description: domain, topology, ui: { declared: true }, origin };
			// The catalog checks each type by itself, so a declaration it refuses is refused here, before it registers.
			buildConcernCatalog(mapDefinitionsToDomains([definition], this.#world.resolveOrigin), []);
			// Registering it among a copy of the registered types refuses what registering it would.
			const trial = { ...this.#world, domains: { ...this.#world.domains } };
			registerDomains(trial, [[definition]]);
			await doStepperCycle(runSteppers(this.#world), "declaringType", { label: domain, domains: trial.domains });
			return { definition };
		} catch (error) {
			const { refused, remedy } = error instanceof z.ZodError ? carriedRefusal(parseRefused(error, [DECLARE_FIELD.spec])) : carriedRefusal(error);
			return refused === undefined || remedy === undefined ? unparsedRefusal(DECLARE_FIELD.spec, error) : actionRefused(refused, remedy);
		}
	}
}

/** What each saved declaration declares, held with the products its step returned until dispatch has written them, so a declaration whose write is
 *  refused doesn't apply, and is dropped with its products. */
export class UnwrittenDeclarations {
	readonly #declares = new WeakMap<object, () => unknown>();

	/** Holds what the declaration `products` states declares, and returns the products. */
	hold<T extends object>(products: T, declares: () => unknown): T {
		this.#declares.set(products, declares);
		return products;
	}

	/** Applies what the declaration `products` states declares, once its record is written. A declaration that already applies holds nothing. */
	apply(products: object): void {
		const declares = this.#declares.get(products);
		this.#declares.delete(products);
		declares?.();
	}
}

/** The clause of a declaration that states the storage level of its records. */
const STORED_AT = /^stored at\s+(\S+)$/;

const XSD_FOR: Record<string, string> = {
	number: XSD_INTEGER,
	integer: XSD_INTEGER,
	decimal: XSD_DECIMAL,
	boolean: XSD_BOOLEAN,
	date: XSD_DATE,
	datetime: XSD_DATE_TIME,
	address: ADDRESS_TYPE,
	string: "",
};

/** Prose shorthand → JSON-LD @context: `id, with name [as number], used in Recipe, stored at confidential`. The first clause is
 * the id field; `with {field}` maps the field to its same-named relation (queryable), and `as address` states that it holds addresses; `used in {Range}`
 * is the usedIn (isPartOf) edge; `disjoint with {Type}` names a declared type that doesn't share a record with it; `stored at {level}` states the level the type's records are stored at, and a declaration
 * without it is refused. Non-relation field names need the JSON-LD form with an explicit @id. */
function parseHypermediaDeclProse(domain: string, spec: string): THypermediaContext {
	const clauses = spec
		.split(",")
		.map((c) => c.trim())
		.filter(Boolean);
	const [idField, ...fields] = clauses;
	if (!idField) throw declarationRefused(DECLARATION_ISSUE.idField, `declare type ${domain}: the declaration states its id field first, as "by id, with name"`);
	const context: THypermediaContext["@context"] = { [idField]: "@id" };
	const queryable: string[] = [];
	const disjointWith: string[] = [];
	let accessLevel: string | undefined;
	for (const clause of fields) {
		const storedM = clause.match(STORED_AT);
		if (storedM) {
			accessLevel = storedM[1];
			continue;
		}
		const withM = clause.match(/^with\s+(\S+)(?:\s+as\s+(\S+))?$/);
		if (withM) {
			const field = itemAt(withM, 1);
			const type = withM[2];
			const iri = REL_CONTEXT[field as TRel];
			if (!iri)
				throw declarationRefused(
					DECLARATION_ISSUE.unknownRelation,
					`declare type ${domain}: the field "${field}" isn't a known relation; state it in the JSON-LD form with an explicit @id`,
				);
			const xsd = type ? XSD_FOR[type.toLowerCase()] : "";
			if (type && xsd === undefined)
				throw declarationRefused(DECLARATION_ISSUE.unknownFieldType, `declare type ${domain}: the field type "${type}" is one of ${Object.keys(XSD_FOR).join(", ")}`);
			context[field] = xsd ? { "@id": iri, "@type": xsd } : iri;
			queryable.push(field);
			continue;
		}
		const disjointM = clause.match(/^disjoint with\s+(\S+)$/);
		if (disjointM) {
			disjointWith.push(itemAt(disjointM, 1));
			continue;
		}
		const usedM = clause.match(/^used in\s+(\S+)$/);
		if (usedM) {
			context.usedIn = { "@id": REL_CONTEXT[LinkRelations.PART_OF.rel], range: usedM[1] };
			continue;
		}
		throw declarationRefused(
			DECLARATION_ISSUE.unrecognizedClause,
			`declare type ${domain}: the clause "${clause}" is one of "with <field> [as <type>]", "used in <Range>", "disjoint with <Type>" or "stored at <level>"`,
		);
	}
	if (accessLevel === undefined)
		throw declarationRefused(
			DECLARATION_ISSUE.storageLevel,
			`declare type ${domain}: the declaration doesn't state the storage level of its records. Add the clause "stored at <level>", where the level is one of ${AccessLevelSchema.options.join(", ")}.`,
		);
	return HypermediaContextSchema.parse({
		"@context": context,
		...(queryable.length ? { "@queryable": queryable } : {}),
		...(disjointWith.length ? { [DISJOINT_WITH]: disjointWith } : {}),
		"@accessLevel": accessLevel,
	});
}
