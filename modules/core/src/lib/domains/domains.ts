import { assertSingleCopy } from "./single-copy.js";
import { declareDomain, resolvedOrigin, type TResolveOrigin } from "./declared-at.js";
import * as z from "zod";
import {
	AccessLevelSchema,
	claimDeclarationError,
	type AccessLevel,
	DeclaredLevelsSchema,
	DOMAIN_PERSISTED_TYPE,
	PRINCIPAL_DOMAIN,
	isPersisted,
	levelsOf,
	LinkRelations,
	type TDomainDefinition,
	type TDomainTopology,
	type TRegisteredDomain,
	type THypermediaTopology,
	type TRelRange,
	type Visibility,
} from "./resources.js";
import { locatedAtOf, type TLinkedType, type TLinkVocabulary, type TLocator } from "../mdld/domains/typed-links.js";
import { enforcedRelationsOf } from "./link-relations.js";
import { hostOnlyFieldsOf, locatingField, openAuthorityFieldsOf, openSourceFieldsOf, propertyIriOf, relOfProperty, statesGenerated } from "./domain-topology.js";
import type { TStepValue } from "./protocol.js";
import type { TFieldComparison } from "./lists.js";
import type { TFeatureStep } from "../steps/domains/stepper.js";
import type { TSetMembers } from "../steps/domains/binding.js";
import type {
	DateSchema,
	DurationSchema,
	ExpirySchema,
	InstanceAddressSchema,
	NumberSchema,
	ReasonSchema,
	ResultFormatSchema,
	StepPathSchema,
	TAsOf,
	StringSchema,
	TextDigestSchema,
} from "./value-schemas.js";
import { parseJsonText, type JsonObjectTextSchema } from "./json-text.js";
import { actionList, type ActionSchema, type NamedActionSchema } from "./actions.js";
import type { TRefusalCauseName } from "./refusal-terms.js";
import { unwrapToShape } from "./zod-unwrap.js";
import type { TWorld } from "../actuality/domains/world.js";

import { assertNamesFree } from "./declared-names.js";
import { declaredFormsError } from "./property-forms.js";
import { isCustomElementName } from "./domain-definition.js";
import { DomainUiSchema } from "./domain-preview.js";

assertSingleCopy(import.meta.url);

/** What a reference domain's key adds to the key of the type it references. */
const REF_SUFFIX = "-ref";
/** The field that holds an edit's stamp, and the field that holds a name read from a text. */
const UPDATED_FIELD = LinkRelations.UPDATED.rel;
const NAME_FIELD = LinkRelations.NAME.rel;

/** A statement of any form: one clause, statements that `and` or `or` joins, or an implication. */
export const DOMAIN_STATEMENT = "statement";
/** One statement that a connective doesn't join to another, which the words of a prefix such as `not that` take, as those words bind more tightly than a connective. */
export const DOMAIN_CLAUSE = "clause";
/** A statement that reads and doesn't act, which a record holds for a later evaluation, as a standing query does. */
export const DOMAIN_READ_STATEMENT = "read-statement";
/** The statements `and` joins, each proved in order. */
export const DOMAIN_CONJUNCTS = "statement-conjuncts";
/** The statements `or` joins. */
export const DOMAIN_ALTERNATIVES = "statement-alternatives";
const ONE_STATEMENT_DOMAINS: readonly string[] = [DOMAIN_STATEMENT, DOMAIN_CLAUSE, DOMAIN_READ_STATEMENT];
/** The domains whose argument a step receives as the steps its statements parsed to, which its feature step holds (`statements`). */
export const STATEMENT_STEPS_DOMAINS: readonly string[] = [...ONE_STATEMENT_DOMAINS, DOMAIN_CONJUNCTS, DOMAIN_ALTERNATIVES];
/** Whether a parameter of the domain takes one statement, of whatever form the domain takes. */
export const takesOneStatement = (domain: string | undefined): boolean => domain !== undefined && ONE_STATEMENT_DOMAINS.includes(domain);
export const DOMAIN_STRING = "string";
/** The domain of a term: the domain its parameter declares, or text where its parameter doesn't declare a domain. */
export const domainOfTerm = (declared: string | undefined): string => (declared === undefined ? DOMAIN_STRING : declared);
/** Free text a person writes: a note, a question, a reason or a passage quoted, read as written. */
export const DOMAIN_TEXT = "text";
export const DOMAIN_LINK = "link";
export const DOMAIN_NUMBER = "number";
export const DOMAIN_JSON = "json";
/** A JSON object, given as its text or as the object: what a step that takes named values as data takes. */
export const DOMAIN_JSON_OBJECT = "json-object";
export const DOMAIN_DATE = "date";
/** The actions a caller holds or a delegation allows. */
export const DOMAIN_ACTIONS = "actions";
/** Why an action is taken, which a modifier closes the action's line with: one line of text. */
export const DOMAIN_REASON = "reason";
/** The actions a delegation allows, which a modifier closes the action's line with. */
export const DOMAIN_ALLOWED_ACTIONS = "allowed-actions";
/** When what an action grants ends, which a modifier closes the action's line with: a date and time with its offset. */
export const DOMAIN_EXPIRY = "expiry";
/** The media type an action's result is written in, which a modifier closes the action's line with. */
export const DOMAIN_RESULT_FORMAT = "result-format";
/** The digest of the text an edit replaces, which a modifier closes the action's line with. */
export const DOMAIN_TEXT_DIGEST = "text-digest";
/** The origin of the instance an action is taken at, which a modifier closes the action's line with. */
export const DOMAIN_INSTANCE_ADDRESS = "instance-address";
/** One action, as a step requires it or a refusal states the action its call lacked. */
export const DOMAIN_STEP_ACTION = "step-action";
/** Why a step or a call was refused, by the name of its cause. */
export const DOMAIN_REFUSAL_CAUSE = "refusal-cause";
/** A reference to a Principal by its DID. */
export const DOMAIN_PRINCIPAL_REF = refDomainKey(PRINCIPAL_DOMAIN);
/** A domain's key as a reader states it. A reference to a domain takes one, so a step's method or an action isn't taken for a domain. */
export const DomainKeySchema = z.string().min(1).brand<"DomainKey">();
export type TDomainKey = z.infer<typeof DomainKeySchema>;
/** The id of a record of the type another of its step's parameters names (the step's `recordIds`). */
export const DOMAIN_RECORD_ID = "record-id";
const BASE_TYPES = [DOMAIN_STRING, DOMAIN_TEXT, DOMAIN_LINK, DOMAIN_NUMBER, DOMAIN_DATE, ...STATEMENT_STEPS_DOMAINS, DOMAIN_JSON];

/** A registered domain's key. */
export const DOMAIN_DOMAIN_KEY = "domain-key";
/** The domains of a value that names a record's type: by the label its records are stored under, or by its domain. */
export const TYPE_NAMING_DOMAINS: readonly string[] = [DOMAIN_PERSISTED_TYPE, DOMAIN_DOMAIN_KEY];
/** The name of a variable, as the line writes it. */
export const DOMAIN_VARIABLE_NAME = "variable-name";
/** The name that a quantifier or `for each` binds each member to within its statement, as the line writes it. */
export const DOMAIN_MEMBER_NAME = "member-name";
/** A length of time as a line writes it: a number and its unit, seconds or milliseconds, such as `2s` or `30 ms`. */
export const DURATION_TERM = /^(\d+(?:\.\d+)?)\s*(ms|s)$/;
/** The name of a domain or of a set, as the line writes it: one a declaration declares, or one a statement ranges over. */
export const DOMAIN_DOMAIN_NAME = "domain-name";
/** A loaded stepper's name. */
export const DOMAIN_STEPPER_NAME = "stepper-name";
/** A pattern in which `*` stands for any run of characters. */
export const DOMAIN_GLOB = "glob";
/** The title a feature, scenario, wayfare or waypoint is given, as the line writes it. */
export const DOMAIN_TITLE = "title";
/** An argument in a call to a waypoint, for a placeholder in the waypoint's outcome pattern. */
export const DOMAIN_WAYPOINT_ARGUMENT = "waypoint-argument";
/** The domain of a property that is true or false, such as whether an element shows. */
export const DOMAIN_BOOLEAN = "boolean";
/** The mark that opens a line comment. */
export const LINE_COMMENT_MARK = ";;";
/** The text of a line comment, after `;;`. */
export const DOMAIN_LINE_COMMENT = "line-comment";
/** The path of one file of the host that a step reads or writes, which the directories the configuration states bound (`HostFiles`). */
export const DOMAIN_FILE_PATH = "file-path";
/** The path of a file or a directory of the host, of which a step receives the place alone: it reads a directory's contents by the entries a step may read (`HostFiles.entries`). */
export const DOMAIN_FILE_TREE = "file-tree";
/** A git repository a step reads: one of the checkouts the instance's own sources are in, or one in a directory whose files a step may read (`HostFiles`). */
export const DOMAIN_REPOSITORY = "repository";
/** The domains of a path of the host, whose step requires an action of the host's files and receives the path that was judged. */
export const HOST_PATH_DOMAINS: readonly string[] = [DOMAIN_FILE_PATH, DOMAIN_FILE_TREE, DOMAIN_REPOSITORY];
/** The path of a source, from the project's root, as the project's files and the record of a source name it. */
export const DOMAIN_SOURCE_PATH = "source-path";
/** The path a web server serves something at, such as `/shu`. */
export const DOMAIN_ROUTE = "route";
/** A step's place in actuality: its dot-joined sequence path, such as `0.1.5.3`, or an id that begins with one. */
export const DOMAIN_STEP_PATH = "step-path";
/** The level a read reaches at most: unrestricted, which reaches each disclosed record too, or confidential. */
export const DOMAIN_ACCESS_LEVEL = "access-level";
/** The level a record is written at: unrestricted, disclosed or confidential. */
export const DOMAIN_WRITE_LEVEL = "write-level";
/** The qualifiers' own domains (`qualifiers.ts`): each is the domain of the one value its qualifier states, and no other step takes it. */
/** The step of actuality a statement's reads read at, or the time it is verified at, which `as of` states. */
export const DOMAIN_AS_OF = "as-of";
/** The time a statement is proved at, as a comparison names it: `the time of verification`, or `P14D before the time of verification`. */
export const DOMAIN_VERIFICATION_TIME = "verification-time";
/** The name of the store a statement runs against, which `at store` states. */
export const DOMAIN_STORE_NAME = "store-name";
/** The id of the host that runs a statement, which `on host` states. */
export const DOMAIN_HOST_ID = "host-id";
/** The actions a statement is narrowed to, which `holding only` states. */
export const DOMAIN_HELD_ACTIONS = "held-actions";
/** The actions a person confirms, which `confirming` states. */
export const DOMAIN_CONFIRMED_ACTIONS = "confirmed-actions";
/** A key this process holds, which `signing as` states. */
export const DOMAIN_SIGNING_KEY = "signing-key";
/** The bearer token (RFC 6750) each HTTP request of a statement sends, which `bearing` states. */
export const DOMAIN_REQUEST_BEARER = "request-bearer";
/** A length of time, given as seconds or milliseconds, such as `2s` or `30 ms`, read as milliseconds. */
export const DOMAIN_DURATION = "duration";
/** A comparison of a field's value with a value, which `whose` keeps an item by: matches, is, is more than or is less than, then the value. */
export const DOMAIN_FIELD_COMPARISON = "field-comparison";
/** A step as a call names it, its stepper and step joined by a hyphen, such as `Haibun-showSteps`. */
export const DOMAIN_STEP_METHOD = "step-method";
/** A link relation, by the name a predicate carries it under, such as `cites`. */
export const DOMAIN_LINK_REL = "link-rel";
/** A value a variable holds or is given, of whatever domain the variable's is, which that domain reads. */
export const DOMAIN_VARIABLE_VALUE = "variable-value";
/** The name a line binds a value to. */
export const DOMAIN_BINDING_NAME = "binding-name";
/** The value a line binds a name to: a quoted text, whose names in braces are filled, a number, a list of them, JSON, a value computed from others, or the value another
 *  name holds. */
export const DOMAIN_BINDING_VALUE = "binding-value";
/** The domains whose parameter a step receives as the resolved TStepValue, since the step reads the value's domain. */
export const STEP_VALUE_DOMAINS: readonly string[] = [DOMAIN_VARIABLE_VALUE, DOMAIN_BINDING_VALUE, DOMAIN_GLOB];
/** A declared type's hypermedia declaration, as the line writes it: its JSON-LD @context, or prose naming its fields. */
export const DOMAIN_HYPERMEDIA_DECLARATION = "hypermedia-declaration";
/** The members a declaration gives a set, as the line writes them: texts and numbers, or the declared sets whose members it takes. */
export const DOMAIN_SET_MEMBERS = "set-members";
/** The domains whose term is the whole text its line writes, quotes and all: a statement and a set's members hold terms of their own, and a bound name doesn't take quotes. */
export const WHOLE_TEXT_DOMAINS: readonly string[] = [...STATEMENT_STEPS_DOMAINS, DOMAIN_BINDING_NAME, DOMAIN_SET_MEMBERS];
/** Step lines, in order, as a JSON array: the statements a saved wayfare runs. */
export const DOMAIN_STATEMENT_LINES = "statement-lines";
/** Types records persist as, given as a list. */
export const DOMAIN_PERSISTED_TYPES = "persisted-types";
/** The backgrounds a feature includes, by name, given as a list. */
export const DOMAIN_BACKGROUND_NAMES = "background-names";
/** A token whose bearer holds what it delegates, sent as `Authorization: Bearer` (RFC 6750). */
export const DOMAIN_BEARER_TOKEN = "bearer-token";

/** What separates the parts of a union domain's key. */
export const DOMAIN_UNION = " | ";

/**
 * The TypeScript type of the value each domain coerces, by the domain's key. `declareSteps` types an action's arguments from it.
 * The module that exports a domain's key adds the domain's entry to this interface by module augmentation. A step's pattern
 * names the key, so the step's file imports that module, and the entry is in every program that types the step. The entries of the domains whose keys this module exports are stated here: a statement's value is the feature steps its line
 * resolves to, a variable value's parameter receives the resolved TStepValue, and a reference to a record is `{ id }`.
 */
export interface DomainTypes {
	[ref: `${string}${typeof REF_SUFFIX}`]: TIndividualRef;
	[DOMAIN_PERSISTED_TYPE]: z.output<typeof NameSchema>;
	[DOMAIN_DOMAIN_KEY]: string;
	[DOMAIN_STEPPER_NAME]: string;
	[DOMAIN_STRING]: z.output<typeof StringSchema>;
	[DOMAIN_TEXT]: z.output<typeof StringSchema>;
	[DOMAIN_LINK]: z.output<typeof StringSchema>;
	[DOMAIN_NUMBER]: z.output<typeof NumberSchema>;
	[DOMAIN_DATE]: z.output<typeof DateSchema>;
	[DOMAIN_DURATION]: z.output<typeof DurationSchema>;
	[DOMAIN_STEP_PATH]: z.output<typeof StepPathSchema>;
	[DOMAIN_AS_OF]: TAsOf;
	[DOMAIN_STORE_NAME]: z.output<typeof StringSchema>;
	[DOMAIN_HOST_ID]: z.output<typeof NumberSchema>;
	[DOMAIN_HELD_ACTIONS]: z.output<typeof actionsSchema>;
	[DOMAIN_CONFIRMED_ACTIONS]: z.output<typeof NamedActionSchema>[];
	[DOMAIN_SIGNING_KEY]: TIndividualRef;
	[DOMAIN_REQUEST_BEARER]: z.output<typeof NameSchema>;
	[DOMAIN_ACCESS_LEVEL]: Visibility;
	[DOMAIN_WRITE_LEVEL]: AccessLevel;
	[DOMAIN_VARIABLE_NAME]: z.output<typeof NameSchema>;
	[DOMAIN_MEMBER_NAME]: z.output<typeof NameSchema>;
	[DOMAIN_DOMAIN_NAME]: z.output<typeof NameSchema>;
	[DOMAIN_GLOB]: TStepValue;
	[DOMAIN_FILE_PATH]: z.output<typeof NameSchema>;
	[DOMAIN_FILE_TREE]: z.output<typeof NameSchema>;
	[DOMAIN_REPOSITORY]: z.output<typeof NameSchema>;
	[DOMAIN_SOURCE_PATH]: z.output<typeof NameSchema>;
	[DOMAIN_TITLE]: z.output<typeof NameSchema>;
	[DOMAIN_WAYPOINT_ARGUMENT]: z.output<typeof NameSchema>;
	[DOMAIN_ROUTE]: z.output<typeof NameSchema>;
	[DOMAIN_BEARER_TOKEN]: z.output<typeof NameSchema>;
	[DOMAIN_LINK_REL]: z.output<typeof NameSchema>;
	[DOMAIN_LINE_COMMENT]: string;
	[DOMAIN_HYPERMEDIA_DECLARATION]: string;
	[DOMAIN_STEP_METHOD]: string;
	[DOMAIN_STATEMENT_LINES]: string[];
	[DOMAIN_PERSISTED_TYPES]: z.output<ReturnType<typeof listedSchema>>;
	[DOMAIN_ACTIONS]: z.output<typeof actionsSchema>;
	[DOMAIN_STEP_ACTION]: z.output<typeof ActionSchema>;
	[DOMAIN_REFUSAL_CAUSE]: TRefusalCauseName;
	[DOMAIN_REASON]: z.output<typeof ReasonSchema>;
	[DOMAIN_ALLOWED_ACTIONS]: z.output<typeof actionsSchema>;
	[DOMAIN_EXPIRY]: z.output<typeof ExpirySchema>;
	[DOMAIN_RESULT_FORMAT]: z.output<typeof ResultFormatSchema>;
	[DOMAIN_TEXT_DIGEST]: z.output<typeof TextDigestSchema>;
	[DOMAIN_INSTANCE_ADDRESS]: z.output<typeof InstanceAddressSchema>;
	[DOMAIN_BACKGROUND_NAMES]: z.output<typeof backgroundNamesSchema>;
	[DOMAIN_BINDING_NAME]: z.output<typeof NameSchema>;
	[DOMAIN_SET_MEMBERS]: TSetMembers;
	[DOMAIN_FIELD_COMPARISON]: TFieldComparison;
	[DOMAIN_RECORD_ID]: z.output<typeof recordIdInputSchema>;
	[DOMAIN_JSON]: z.output<ReturnType<typeof z.json>>;
	[DOMAIN_JSON_OBJECT]: z.output<typeof JsonObjectTextSchema>;
	[DOMAIN_STATEMENT]: TFeatureStep[];
	[DOMAIN_CLAUSE]: TFeatureStep[];
	[DOMAIN_READ_STATEMENT]: TFeatureStep[];
	[DOMAIN_CONJUNCTS]: TFeatureStep[];
	[DOMAIN_ALTERNATIVES]: TFeatureStep[];
	[DOMAIN_VARIABLE_VALUE]: TStepValue;
	[DOMAIN_BINDING_VALUE]: TStepValue;
}

/**
 * The value a step builder (`withAction`) takes for a domain, by the domain's key, where what the domain's schema reads from text
 * differs from the scalars of its DomainTypes entry. A builder writes each value as text, so an entry states what the schema reads
 * from text: an object where the schema reads JSON text, as `fromJsonText` does, stated as `z.input` of the schema it parses into,
 * or text alone where the schema doesn't read its output's scalar from text. An entry of `unknown` states a domain that takes any value. The module that declares a domain's schema adds its entry by module
 * augmentation, as it adds the DomainTypes entry.
 */
// X-DECISION: a builder's object and scalar forms come from this interface beside DomainTypes, not from DomainTypes alone, since
// DomainTypes states a schema's output, and a schema reads an object from a line only where it reads JSON text. A domain key doesn't
// reach its schema at the type level, so each entry is stated beside the schema it reads.
export interface DomainInputTypes {
	[ref: `${string}${typeof REF_SUFFIX}`]: z.input<typeof individualRefInputSchema>;
	[DOMAIN_DURATION]: string;
	[DOMAIN_JSON]: z.input<ReturnType<typeof z.json>>;
	[DOMAIN_JSON_OBJECT]: z.input<typeof JsonObjectTextSchema>;
	[DOMAIN_VARIABLE_VALUE]: unknown;
	[DOMAIN_BINDING_VALUE]: string | number | object;
}

/** The domain of a value JSON states, as a dot path reads one and a call sends one: a number compares as a number, text as text, and a list, an object, a boolean or null as the
 *  JSON it is. */
export const jsonValueDomain = (value: unknown): string => (typeof value === "number" ? DOMAIN_NUMBER : typeof value === "string" ? DOMAIN_STRING : DOMAIN_JSON);

/** The domains a domain key names: itself, or each part of a union. */
export const domainParts = (domainKey: string): string[] => domainKey.split(DOMAIN_UNION);

/** Primitive domains: a caller supplies their values, a step doesn't produce one, and they aren't nodes of the typed
 *  step graph, since every step would connect through them. */
const PRIMITIVE_DOMAINS: ReadonlySet<string> = new Set<string>([
	...BASE_TYPES,
	DOMAIN_DOMAIN_KEY,
	DOMAIN_VARIABLE_NAME,
	DOMAIN_MEMBER_NAME,
	DOMAIN_BINDING_NAME,
	DOMAIN_DOMAIN_NAME,
	DOMAIN_STEPPER_NAME,
	DOMAIN_GLOB,
	DOMAIN_FILE_PATH,
	DOMAIN_FILE_TREE,
	DOMAIN_REPOSITORY,
	DOMAIN_SOURCE_PATH,
	DOMAIN_ROUTE,
	DOMAIN_TITLE,
]);

/** The most wildcards a glob holds. Each wildcard multiplies the backtracking of a match that fails, so a glob of many wildcards
 *  against a long text would hold the page or the process that matches it. */
export const MAX_GLOB_WILDCARDS = 8;

/** The refusal of a glob with more wildcards than a glob holds, which names the limit. */
export const globWildcardsRefusal = (glob: string, count: number): string =>
	`the glob ${JSON.stringify(glob)} has ${count} wildcards, and a glob can have at most ${MAX_GLOB_WILDCARDS}`;

/** A glob as the source of an anchored regular expression that matches what it matches. A run of wildcards reads as one. */
export function globSource(glob: string): string {
	const parts = glob.split(/\*+/);
	const count = parts.length - 1;
	if (count > MAX_GLOB_WILDCARDS) throw new Error(globWildcardsRefusal(glob, count));
	return `^${parts.map(RegExp.escape).join(".*")}$`;
}

/** Whether a domain key is primitive: a primitive, or a union with one, which a caller can always supply as it. */
export const isPrimitiveDomain = (domainKey: string): boolean => domainParts(domainKey).some((part) => PRIMITIVE_DOMAINS.has(part));

/** Whether a caller writes a value of the domain in a step's line, so a step doesn't need to produce it. A caller writes a
 *  primitive and a value domain that doesn't name a thing. A persisted type, or a reference to one, is a thing a step
 *  produces. A caller writes a composite whose fields name things, and a step that takes it takes what its fields name
 *  (`fieldRangesOf`). */
/** The refusal of `where` reading the domain `key`, which no loaded stepper registers. */
export const unregisteredDomainUseRefusal = (where: string, key: string): string =>
	`${where} uses the domain "${key}", which no loaded stepper registers. A domain must be declared by a stepper in getConcerns, or be a registered union of such domains.`;

/** The refusal of a domain whose UI component isn't a custom element's name, which says how to write it. */
export const uiComponentNameRefusal = (domainKey: string, component: string): string =>
	`the domain ${domainKey} has the UI component ${component}, which isn't a custom element's name. Write it in lower case, with a hyphen, as customElements.define takes it`;

/** The refusal of a domain whose presentation fails its schema, which states each issue. */
export const invalidPresentationRefusal = (domainKey: string, issues: string): string => `the domain ${domainKey} has an invalid presentation (ui): ${issues}`;

/** The domain `key` names, which `where` reads. A domain the loaded steppers don't register is refused, naming what read it. */
export function registeredDomain(domains: Record<string, TRegisteredDomain> | undefined, key: string, where: string): TRegisteredDomain {
	const domain = domains?.[key];
	if (!domain) throw new Error(unregisteredDomainUseRefusal(where, key));
	return domain;
}

export const isWrittenByCaller = (domainKey: string, domains: Record<string, TRegisteredDomain>): boolean =>
	isPrimitiveDomain(domainKey) ||
	domainParts(domainKey).every((part) => domains[part] !== undefined && !isPersisted(domains[part].topology) && refTargetOf(domains[part], domains) === undefined);

type TEnumDomainInput = { name: string; values: string[]; description?: string; ordered?: boolean };

/** The count of registrations into each map of domains. Every function here that registers a domain counts one, so a derivation
 *  over a map's domains is derived once per registration, and derived again after the next. */
const registrations = new WeakMap<Record<string, TRegisteredDomain>, number>();

/** Returns the count of registrations into `domains`: 0 for a map built whole, which isn't registered into again. */
export function registrationOf(domains: Record<string, TRegisteredDomain>): number {
	const count = registrations.get(domains);
	return count === undefined ? 0 : count;
}

/** Counts a registration into `domains`. */
const countRegistration = (domains: Record<string, TRegisteredDomain>): void => {
	registrations.set(domains, registrationOf(domains) + 1);
};

export const registerDomains = (world: TWorld, results: TDomainDefinition[][]) => {
	for (const stepperWithDomains of results) {
		for (const definition of stepperWithDomains) {
			const domainKey = asDomainKey(definition.selectors);

			// Steppers that share a domain declare it as one definition, so the first registered is the one each reads; a second
			// definition with another schema would leave its stepper reading a schema it doesn't declare, and is refused.
			const registered = world.domains[domainKey];
			if (registered !== undefined) {
				if (registered.schema !== definition.schema) throw new Error(redeclaredDomainRefusal(domainKey, registered.stepperName, definition.stepperName));
				continue;
			}
			const { topology } = definition;
			if (isPersisted(topology) && !DeclaredLevelsSchema.safeParse(topology.accessLevel).success)
				throw new Error(
					`The type ${topology.persistedAs} persists records, so its topology needs accessLevel as one level or a list of different levels. Set accessLevel to one of ${AccessLevelSchema.options.join(", ")}, or to a list of two or more of them.`,
				);
			const claimError = isPersisted(topology) ? claimDeclarationError(topology) : undefined;
			if (claimError !== undefined) throw new Error(claimError);
			const component = definition.ui?.component;
			if (component !== undefined && !(typeof component === "string" && isCustomElementName(component))) throw new Error(uiComponentNameRefusal(domainKey, String(component)));
			const ui = definition.ui === undefined ? undefined : DomainUiSchema.safeParse(definition.ui);
			if (ui?.success === false) throw new Error(invalidPresentationRefusal(domainKey, ui.error.issues.map(({ message }) => message).join("; ")));
			if (isPersisted(topology)) assertNamesFree(world.domains, domainKey, topology);
			world.domains[domainKey] = toRegisteredDomain(definition, world.resolveOrigin);
		}
	}
	deriveNamingDomains(world.domains, world.resolveOrigin);
};

/** The type a reference domain refers to: the stored type its `topology.ranges.id` names, where the domain itself
 *  isn't stored as a type. Undefined for any other domain. */
export function refTargetOf(domain: TRegisteredDomain, domains: Record<string, TRegisteredDomain>): string | undefined {
	if (!domain.topology || isPersisted(domain.topology)) return undefined;
	const target = (domain.topology as { ranges?: Record<string, string> }).ranges?.id;
	return target !== undefined && isPersisted(domains[target]?.topology) ? target : undefined;
}

/** The domains that the fields of a caller's composite name, as its `topology.ranges` declares them. A persisted type and
 *  a reference don't name domains this way. */
export function fieldRangesOf(domain: TRegisteredDomain | undefined, domains: Record<string, TRegisteredDomain>): string[] {
	if (!domain?.topology || isPersisted(domain.topology) || refTargetOf(domain, domains) !== undefined) return [];
	return Object.values(domain.topology.ranges);
}

/** The key of the domain whose value is a reference to a record of the type a domain key names. */
export function refDomainKey<K extends string>(domainKey: K): `${K}${typeof REF_SUFFIX}` {
	return `${domainKey}${REF_SUFFIX}`;
}

/**
 * The domains that name what is registered, derived again whenever a domain is registered, so a type or a domain a
 * feature declares is named: for each type a record persists as, a reference to one of its records (`refDomainKey`);
 * `persisted-type`, the type a record persists as; and `domain-key`, every domain's key. The last two test membership
 * with `names` and don't list members, so a step taking one, as a model's prompt describes it, doesn't state a list of every type
 * or domain; the Domain records list them. `persisted-type` is open to any type name, since the store holds what exists and
 * records of a type an earlier session declared stay readable; a bare word naming a declared type is that type.
 */
export const deriveNamingDomains = (domains: Record<string, TRegisteredDomain>, resolve: TResolveOrigin) => {
	for (const [key, domain] of Object.entries(domains)) {
		if (!isPersisted(domain.topology)) continue;
		const ref = refDomainKey(key);
		// A reference checks its id by the type's id field, so a record not yet stored is named by an id the type would hold.
		const id = unwrapToShape(domain.schema)?.[domain.topology.id];
		if (id === undefined) throw new Error(`${key}'s schema has no field ${domain.topology.id}, which its topology declares as the id field`);
		domains[ref] = toRegisteredDomain(
			{ ...individualRefDomain(ref, key, id as z.ZodType<string>, `A reference to a ${domain.topology.persistedAs} by its id`), origin: domain.origin },
			resolve,
		);
	}
	const types = new Set(getPersistedDomains(domains).map((domain) => domain.topology.persistedAs));
	domains[DOMAIN_PERSISTED_TYPE] = toRegisteredDomain(
		declareDomain({ selectors: [DOMAIN_PERSISTED_TYPE], schema: NameSchema, names: (term) => types.has(term), description: "The type a record persists as" }),
		resolve,
	);
	const registered = (key: string) => key !== DOMAIN_DOMAIN_KEY && domains[key] !== undefined;
	domains[DOMAIN_DOMAIN_KEY] = toRegisteredDomain(
		declareDomain({
			selectors: [DOMAIN_DOMAIN_KEY],
			schema: z.string().refine(registered, "doesn't name a registered domain; the Domain records list them"),
			names: registered,
			description: "A registered domain's key; the Domain records list them",
		}),
		resolve,
	);
	countRegistration(domains);
	return domains;
};

/** A bare term naming a member of a domain: one of its values, or one for which its membership test holds. */
export const namesMember = (domain: TRegisteredDomain | undefined, term: string): boolean => domain?.values?.includes(term) === true || domain?.names?.(term) === true;

/** The key of the domain a CURIE's label names. A label is written capitalized, as `BrowserPage:0` and `FilePath:"a.txt"` are, while a domain of kebab-case name is registered by that
 *  name; a domain registered under its label's own name wins. */
export function domainKeyOfLabel(domains: Record<string, TRegisteredDomain>, label: string): string {
	const written = normalizeDomainKey(label);
	if (domains[written] !== undefined) return written;
	const kebab = normalizeDomainKey(label.replace(/([a-z\d])([A-Z])/g, "$1-$2").toLowerCase());
	return domains[kebab] !== undefined ? kebab : written;
}

/** The names of the loaded steppers, as the domain a step naming a stepper takes. */
export const registerStepperNames = (world: TWorld, names: string[]) => {
	world.domains[DOMAIN_STEPPER_NAME] = toRegisteredDomain(
		createEnumDomainDefinition({ name: DOMAIN_STEPPER_NAME, values: [...new Set(names)], description: "A loaded stepper's name" }),
		world.resolveOrigin,
	);
	countRegistration(world.domains);
};

export const asDomainKey = (domains: string[]) => domains.sort().join(DOMAIN_UNION);

/** The key of a union of two or more domains: its parts joined by DOMAIN_UNION. A step's parameter of a union domain receives
 *  the resolved TStepValue, and `declareSteps` reads that from this type. */
type TUnionDomainKey = `${string}${typeof DOMAIN_UNION}${string}`;

/** The phrase of a schema that lacks the field an edit is stamped on. */
export const editFieldUnheldPhrase = (field: string): string => `${field}, which an edit sets`;
/** The phrase of a schema that lacks the name field a text fills. */
export const nameFieldUnheldPhrase = (nameFrom: string): string => `${NAME_FIELD}, which is filled from ${nameFrom}`;
/** The phrase of a schema that lacks the field a record's name is read from. */
export const nameFromUnheldPhrase = (nameFrom: string): string => `${nameFrom}, which a record's name is read from`;
/** The refusal of a type whose schema lacks the fields its topology states, naming each field and what states it. */
export const schemaMissingRefusal = (persistedAs: string, unheld: readonly string[]): string =>
	`the type ${persistedAs}'s schema is missing ${unheld.join(", or ")}. Declare the field in the schema`;
/** The key of the union of the domains, in the order `asDomainKey` states them. Throws where fewer than two domains are given,
 *  since one domain's key is the domain's own. */
export function unionDomainKey(domains: readonly string[]): TUnionDomainKey {
	const [first, ...rest] = [...domains].sort();
	if (first === undefined || rest.length === 0)
		throw new Error(`a union domain needs two or more domains, and ${JSON.stringify(domains)} has fewer. For one domain, use the domain's own key`);
	return `${first}${DOMAIN_UNION}${rest.join(DOMAIN_UNION)}`;
}

/** The domain key a step parameter takes: the domain its phrase names, with a union's parts in order. */
export const paramDomainKey = (declared: string): string => normalizeDomainKey(asDomainKey(domainParts(declared)));

export const normalizeDomainKey = (domain: string) => {
	// Split on the union separator, not on '/' which is used in variable names
	const parts = domain
		.split(DOMAIN_UNION)
		.map((selector) => selector.trim())
		.filter(Boolean);
	const normalized = asDomainKey(parts);
	if (domain !== normalized) {
		throw Error(`the domain key "${domain}" has its parts out of order. Write it as "${normalized}"`);
	}
	return normalized;
};

const sanitizeToken = (value: string) => value.trim();

const normalizeEnumValues = (domainName: string, values: string[], requireMultiple: boolean) => {
	const cleaned = values.map(sanitizeToken).filter(Boolean);
	if (cleaned.length === 0) {
		throw new Error(`Domain "${domainName}" must declare at least one value`);
	}
	if (requireMultiple && cleaned.length < 2) {
		throw new Error(`Domain "${domainName}" must declare at least two values`);
	}
	const unique: string[] = [];
	for (const value of cleaned) {
		if (unique.includes(value)) {
			throw new Error(`the domain "${domainName}" lists the value "${value}" twice; list each value once`);
		}
		unique.push(value);
	}
	return unique;
};

/** What a domain that holds a name takes: any text but empty. Every domain that holds a name declares this one schema. */
export const NameSchema = z.string().min(1, "is empty");

/** A control character, which a line of text doesn't hold: a line ends at a newline, and the others aren't text a reader sees. */
export const CONTROL_CHARACTER = /\p{Cc}/u;
/** One line of text: text without a control character, which a format that ends its lines at a newline writes as one value. */
export const LineSchema = z.string().refine((text) => !CONTROL_CHARACTER.test(text), "holds a control character, which a line doesn't");

export const createEnumDomainDefinition = ({ name, values, description, ordered }: TEnumDomainInput): TDomainDefinition => {
	const domainName = sanitizeToken(name);
	if (!domainName) {
		throw new Error(`the domain name "${name}" has no letter or digit. Give the domain a name`);
	}
	const uniqueValues = normalizeEnumValues(domainName, values, ordered === true);
	const descriptor = description ?? `${domainName} values: ${uniqueValues.join(", ")}`;
	const schema = z.enum(uniqueValues as [string, ...string[]]).describe(descriptor);
	return declareDomain({
		selectors: [domainName],
		schema,
		comparator: ordered ? (value, baseline) => uniqueValues.indexOf(value as string) - uniqueValues.indexOf(baseline as string) : undefined,
		values: uniqueValues,
		description: descriptor,
	});
};

/** The refusal of a persisted type that states `sameAs` in its schema or its topology and not in the other, which says what each form takes. */
export const outsideIdentityRefusal = (persistedAs: string, inSchema: boolean): string =>
	`The type ${persistedAs} has ${LinkRelations.SAME_AS.rel} in its ${inSchema ? "schema" : "topology"} and not in its ${inSchema ? "topology" : "schema"}. A type with outside identities composes OutsideIdentityPart in its schema and declares ${LinkRelations.SAME_AS.rel} in its topology. A type without them does neither.`;

/** What refuses a persisted type whose schema and topology disagree about `sameAs`: a type states it in its schema and declares its relation together,
 *  by composing `OutsideIdentityPart`, or states neither, so a write that names an outside identity for a type without any is refused. */
function outsideIdentityError(topology: THypermediaTopology, schema: z.ZodType): string | undefined {
	const SAME_AS = LinkRelations.SAME_AS.rel;
	const inSchema = unwrapToShape(schema)?.[SAME_AS] !== undefined;
	const declared = topology.properties[SAME_AS] !== undefined || topology.edges?.[SAME_AS] !== undefined;
	if (inSchema === declared) return undefined;
	return outsideIdentityRefusal(topology.persistedAs, inSchema);
}

/**
 * A persisted type's topology with the properties every record states: its level and, except where core derives the record from the
 * declarations, when it was generated (`statesGenerated`). The properties are added here, where every type is registered, and a
 * declaration doesn't repeat them. A consumer reads each by its name.
 */
export function withRecordProperties(topology: TDomainTopology | undefined): TDomainTopology | undefined {
	if (!isPersisted(topology)) return topology;
	const generated: THypermediaTopology["properties"] = statesGenerated(topology) ? { generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel } : {};
	return { ...topology, properties: { ...topology.properties, accessLevel: LinkRelations.ACCESS_LEVEL.rel, ...generated } };
}

/** The refusal of a domain whose description is empty, which states what its values are. */
export const emptyDescriptionRefusal = (selectors: readonly string[]): string =>
	`the domain ${selectors.map((selector) => `"${selector}"`).join(" | ")} has an empty description. State what its values are in its description.`;

/** The refusal of a source property whose ceiling in bytes is not a whole number above zero, or is absent. */
export const sourceMaxBytesRefusal = (property: string, maxBytes: number | undefined): string =>
	`the source property ${property} has ${maxBytes === undefined ? "no maxBytes" : `maxBytes ${maxBytes}`}. Set maxBytes to a whole number of bytes above zero`;

/** The refusal of a type that declares a key as both a property and an edge, which says to declare each key once. */
export const punnedKeysRefusal = (persistedAs: string, punned: readonly string[]): string =>
	`the type ${persistedAs} declares ${punned.join(", ")} as a property and as an edge. Declare each key once, as an edge or as a property.`;

/** The declarer a refusal names for a definition registered without its stepper's name. */
const UNNAMED_DECLARER = "a definition that names no stepper";
/** The refusal of a domain that two steppers declare with another schema, which names both steppers. */
export const redeclaredDomainRefusal = (domainKey: string, registeredBy: string | undefined, redeclaredBy: string | undefined): string =>
	`the domain ${domainKey} is declared by ${registeredBy ?? UNNAMED_DECLARER} and again, with another schema, by ${redeclaredBy ?? UNNAMED_DECLARER}. Declare it once, and share that definition`;

/** The refusal of a type whose schema requires a host-only field, which a read leaves out. */
export const hostOnlyRequiredRefusal = (persistedAs: string, fields: readonly string[]): string =>
	`${persistedAs} requires ${fields.join(", ")}, which a read leaves out since a path of this computer has no meaning elsewhere. Make each field optional in the type's schema`;

/** The refusal of a property that states the IRI of a relation that a store acts on beneath another relation, since a store and a reader act on the relation. */
export const enforcedIriRefusal = (persistedAs: string, properties: readonly { field: string; stated: readonly string[] }[]): string =>
	`${persistedAs} declares ${properties.map(({ field, stated }) => `${field} with the IRI of the relation ${stated.join(" or ")}`).join(", ")}. Declare each property by that relation`;

/** The refusal of a type whose identity names the source of an outside name by `fields`, which any caller could write. */
export const openSourceRefusal = (persistedAs: string, fields: readonly string[]): string =>
	`a ${persistedAs} record is identified by a name and its source, and any caller could write the source in ${fields.join(", ")}. Mark each field writtenByEngine, so that a name is held to the source this instance established`;
/** The refusal of a type that states who may do what in a field any caller could write, which says how to mark it. */
export const openAuthorityRefusal = (persistedAs: string, fields: readonly string[]): string =>
	`${persistedAs} states authority or the signer of a document in ${fields.join(", ")}, which any caller could write. Mark each field writtenByEngine, or the type where its whole record is trusted, use a relation that doesn't state authority, or state the party's maker as its source`;

/** The refusal of a value that holds a secret, which states neither the value nor the schema's reason, since a reason can quote a part of the value. */
export const secretUnfitRefusal = (term: string, domain: string): string => `${term} holds a secret, and its value isn't one that ${domain} takes`;

/** Coerces a value as `coerce` does, with a refusal that says nothing of a value that holds a secret. */
const withoutSecrets =
	(domain: string, coerce: TRegisteredDomain["coerce"]): TRegisteredDomain["coerce"] =>
	(proto) => {
		if (proto.secret !== true) return coerce(proto);
		try {
			return coerce(proto);
		} catch {
			throw new Error(secretUnfitRefusal(proto.term, domain));
		}
	};

/** Registers a definition: checks its description, its source properties and its type's keys, and resolves its origin through `resolve`. */
export const toRegisteredDomain = (definition: TDomainDefinition, resolve: TResolveOrigin): TRegisteredDomain => {
	const identityError = isPersisted(definition.topology) ? outsideIdentityError(definition.topology, definition.schema) : undefined;
	if (identityError !== undefined) throw new Error(identityError);
	// A declaration registers only with a description, which states what its records' values are.
	if (definition.description.trim() === "") throw new Error(emptyDescriptionRefusal(definition.selectors));
	// A key is one kind of property: an edge, whose field names its target by id, or a property that holds literals.
	const { topology } = definition;
	for (const [name, property] of Object.entries(definition.properties === undefined ? {} : definition.properties)) {
		if (!Number.isInteger(property.maxBytes) || property.maxBytes <= 0) throw new Error(sourceMaxBytesRefusal(`${definition.selectors[0]}.${name}`, property.maxBytes));
		if (property.domain.trim() === "") throw new Error(`the source property ${definition.selectors[0]}.${name} has an empty domain. Set the domain of its value`);
	}
	if (isPersisted(topology)) {
		const punned = Object.keys(topology.edges === undefined ? {} : topology.edges).filter((key) => key in topology.properties);
		if (punned.length > 0) throw new Error(punnedKeysRefusal(topology.persistedAs, punned));
		const formsError = declaredFormsError({ topology, schema: definition.schema });
		if (formsError !== undefined) throw new Error(formsError);
		const misnamed = Object.entries({ ...topology.properties, ...topology.edges }).flatMap(([field, def]) => {
			if (typeof def === "string" || !("iri" in def) || def.iri === undefined) return [];
			const stated = enforcedRelationsOf(def.iri, topology.namespaces);
			return stated.length === 0 || stated.includes(def.rel ?? field) ? [] : [{ field, stated }];
		});
		if (misnamed.length > 0) throw new Error(enforcedIriRefusal(topology.persistedAs, misnamed));
		const open = openAuthorityFieldsOf(topology);
		if (open.length > 0) throw new Error(openAuthorityRefusal(topology.persistedAs, open));
		const sources = openSourceFieldsOf(topology);
		if (sources.length > 0) throw new Error(openSourceRefusal(topology.persistedAs, sources));
		const shape = unwrapToShape(definition.schema);
		const needed = hostOnlyFieldsOf(topology.properties).filter((field) => shape?.[field]?.safeParse(undefined).success === false);
		if (needed.length > 0) throw new Error(hostOnlyRequiredRefusal(topology.persistedAs, needed));
		// An edit is stamped on the record, and a name read from a text is written as the record's name, so the schema holds each.
		const unheld = [
			...(topology.keepsRevisions === true && shape?.[UPDATED_FIELD] === undefined ? [editFieldUnheldPhrase(UPDATED_FIELD)] : []),
			...(topology.nameFrom !== undefined && shape?.[NAME_FIELD] === undefined ? [nameFieldUnheldPhrase(topology.nameFrom)] : []),
			...(topology.nameFrom !== undefined && shape?.[topology.nameFrom] === undefined ? [nameFromUnheldPhrase(topology.nameFrom)] : []),
		];
		if (unheld.length > 0) throw new Error(schemaMissingRefusal(topology.persistedAs, unheld));
	}
	return {
		...definition,
		origin: resolvedOrigin(definition.origin, resolve),
		selectors: [...definition.selectors],
		coerce: withoutSecrets(asDomainKey([...definition.selectors]), definition.coerce ?? ((proto) => definition.schema.parse(proto.value))),
		topology: withRecordProperties(definition.topology),
	};
};

export const mapDefinitionsToDomains = (definitions: TDomainDefinition[], resolve: TResolveOrigin) => {
	return definitions.reduce<Record<string, TRegisteredDomain>>((acc, definition) => {
		const domainKey = asDomainKey(definition.selectors);
		if (isPersisted(definition.topology)) assertNamesFree(acc, domainKey, definition.topology);
		acc[domainKey] = toRegisteredDomain(definition, resolve);
		return acc;
	}, {});
};

/**
 * Schema for an individual reference: a single-field composite that carries just
 * the referenced individual's id. Steps whose action only needs the id of an
 * existing individual use this so the resolver can chain through that individual's
 * producers (or fact-bind an existing instance) without forcing the full
 * individual payload through dispatch.
 */
const individualRefSchema = z.object({ id: z.string() }).strict();

type TIndividualRef = z.infer<typeof individualRefSchema>;

/**
 * A reference to an individual whose id `id` checks, as a feature line or a call gives it: its id, a reference or its JSON
 * text, or the individual itself, whose id it takes. Each is `{ id }` to the step that takes it. Text that opens as JSON is
 * read as JSON, and refused where it isn't.
 */
const refInputSchema = (id: z.ZodType<string>) =>
	z.preprocess((value: string | { id: string; [field: string]: unknown }, ctx) => {
		const given = typeof value === "string" && value.trimStart().startsWith("{") ? parseJsonText(value, ctx) : value;
		if (typeof given === "string") return { id: given };
		if (given && typeof given === "object" && typeof (given as { id?: unknown }).id === "string") return { id: (given as { id: string }).id };
		return given;
	}, z.object({ id }).strict());

/** A reference to an individual of any type, whose id is any text. */
const individualRefInputSchema = refInputSchema(z.string());

/** A list as a caller gives it: an array, its JSON text, or text separated by commas, each member read by `member`. An
 *  empty list is refused. */
export const listedSchema = <TMember extends z.ZodType<string>>(member: TMember, what: string) =>
	z.preprocess(
		(value, ctx) => {
			if (typeof value !== "string") return value;
			return value.trimStart().startsWith("[") ? parseJsonText(value, ctx) : actionList(value);
		},
		z.array(member).min(1, `the list of ${what}s is empty`),
	);

/** The actions a caller holds, a statement is narrowed to or a delegation allows, as a caller lists them. */
export const actionsSchema = listedSchema(z.string().min(1), "action");
/** The backgrounds a `Backgrounds:` line includes, as its domain reads them. */
export const backgroundNamesSchema = listedSchema(z.string().min(1), "background");

/** The refusal of a record's id that holds the null character, which no record's id does, since PostgreSQL's text can't hold it. */
export const NULL_CHARACTER_REFUSED = "a record's id can't hold the null character (U+0000)";
/** The id of a record as a feature line or a call gives it: the id, or a reference or individual carrying it. The step
 *  takes the id. */
export const recordIdInputSchema = individualRefInputSchema.transform((ref) => ref.id).refine((id) => !id.includes("\0"), NULL_CHARACTER_REFUSED);

/**
 * A reusable "reference to individual X" input domain: a composite with one `id` field whose range is `targetKey`, a
 * registered persisted domain, and which `id` checks. The composite-decomposition layer treats the field as either a
 * fact-binding (an existing X) or a chain through X's producer steps.
 */
export function individualRefDomain(refKey: string, targetKey: string, id: z.ZodType<string>, description: string): TDomainDefinition {
	return declareDomain({ selectors: [refKey], schema: refInputSchema(id), description, topology: { ranges: { id: targetKey } } });
}

/** Build a Map from persistedAs → TRegisteredDomain for all persisted domains. Returned domains carry a THypermediaTopology so consumers can read id/properties/edges without narrowing. */
export function hypermediaDomainMap(domains: Record<string, TRegisteredDomain>): Map<string, TRegisteredDomain & { topology: THypermediaTopology }> {
	const map = new Map<string, TRegisteredDomain & { topology: THypermediaTopology }>();
	for (const domain of Object.values(domains)) {
		if (isPersisted(domain.topology)) map.set(domain.topology.persistedAs, domain as TRegisteredDomain & { topology: THypermediaTopology });
	}
	return map;
}

/**
 * The declared ontology as a typed link's grammar reads it: which names are property types a link may state, and
 * which are persisted types a link may address. A predicate is either a core rel or a persisted type's own edge:
 * the edge KEY is the written predicate, which is how a consumer's vocabulary becomes writable in prose without
 * this module naming any of it. Abstract rels (the classification-only upper concepts) are excluded: they are never
 * a written predicate.
 */
const linkVocabularyCache = new WeakMap<Record<string, TRegisteredDomain>, TLinkVocabulary>();

/** The vocabulary for a domains registry, computed once per registry: derived data over an object that changes only by
 *  replacement, read on the every-step prose cycle. */
export function linkVocabularyFor(domains: Record<string, TRegisteredDomain>): TLinkVocabulary {
	let vocab = linkVocabularyCache.get(domains);
	if (!vocab) linkVocabularyCache.set(domains, (vocab = linkVocabularyFromDomains(domains)));
	return vocab;
}

export function linkVocabularyFromDomains(domains: Record<string, TRegisteredDomain>): TLinkVocabulary {
	const ranges = new Map<string, TRelRange>();
	for (const entry of Object.values(LinkRelations)) {
		if ((entry as { abstract?: boolean }).abstract) continue;
		ranges.set(entry.rel, entry.range);
	}
	const types = new Map<string, TLinkedType>();
	const locating: TLocator[] = [];
	for (const domain of getPersistedDomains(domains)) {
		const { topology } = domain;
		types.set(topology.persistedAs, linkedTypeOf(topology));
		const located = locatedByOf(topology);
		if (located !== undefined) locating.push({ scheme: "", persistedAs: topology.persistedAs });
		for (const scheme of [topology.idScheme ?? []].flat()) locating.push({ scheme, persistedAs: topology.persistedAs });
		for (const key of domain.topology.edges === undefined ? [] : Object.keys(domain.topology.edges)) ranges.set(key, "iri");
	}
	return {
		relRange: (rel) => ranges.get(rel),
		isType: (name) => types.has(name),
		types: () => [...types.keys()],
		typeOf: (name) => types.get(name),
		locatedAt: locatedAtOf(locating),
	};
}

/** Returns the field whose path or web address alone names a record of a type, where the type declares one (`locatingField`). */
const locatedByOf = ({ identity, properties }: THypermediaTopology): string | undefined =>
	locatingField(identity, (field) => [properties[field] ?? []].flat().map(relOfProperty).at(0));

/** Returns a persisted type as the link grammar reads it: its levels, its id field, and the field or edge each term maps to, by the
 *  term's rel or its IRI. A field the type's properties name maps first, then an edge by its key, its rel or its IRI. */
function linkedTypeOf(topology: THypermediaTopology): TLinkedType {
	const terms = new Map<string, string>();
	const ranges = new Map<string, string>();
	const map = (term: string | undefined, field: string) => {
		if (term !== undefined && !terms.has(term)) terms.set(term, field);
	};
	for (const [field, def] of Object.entries(topology.properties)) {
		map(relOfProperty(def), field);
		map(propertyIriOf(def), field);
	}
	for (const [key, edge] of Object.entries(topology.edges === undefined ? {} : topology.edges)) {
		map(key, key);
		map(edge.rel, key);
		map(edge.iri, key);
		if (typeof edge.range === "string") ranges.set(key, edge.range);
	}
	const locatedBy = locatedByOf(topology);
	return {
		levels: levelsOf(topology),
		id: topology.id,
		...(locatedBy === undefined ? {} : { locatedBy }),
		instrumentation: topology.instrumentation === true,
		fieldOf: (term) => terms.get(term),
		rangeOf: (field) => ranges.get(field),
	};
}

/** Get all persisted domains (those whose topology marks them as persisted) as an array. */
export function getPersistedDomains(domains: Record<string, TRegisteredDomain>): Array<TRegisteredDomain & { topology: THypermediaTopology }> {
	return Object.values(domains).filter((d): d is TRegisteredDomain & { topology: THypermediaTopology } => isPersisted(d.topology));
}

type TPersistedDomain = TRegisteredDomain & { topology: THypermediaTopology };
/** Each domains record's persisted domains by the type each persists as, and how many domains the record held when they were
 *  read: domains are only added to a record, so a record that holds as many holds the same. */
const persistedByLabel = new WeakMap<Record<string, TRegisteredDomain>, { held: number; byLabel: Map<string, TPersistedDomain> }>();

/** Returns the persisted domain whose records persist as `label`, or undefined where a domain doesn't persist as it. A
 *  domain's key differs from the type it persists as, so a store that holds records by type finds the domain this way. The
 *  domains are indexed by type once for each set of domains, since a store finds the domain of each record it reads. */
export function persistedDomainOf(domains: Record<string, TRegisteredDomain>, label: string): TPersistedDomain | undefined {
	const indexed = persistedByLabel.get(domains);
	const found = indexed?.byLabel.get(label);
	if (found !== undefined) return found;
	const held = Object.keys(domains).length;
	if (indexed !== undefined && indexed.held === held) return undefined;
	// The first domain that persists as a type is the type's, as a search in order finds it.
	const byLabel = new Map(
		getPersistedDomains(domains)
			.toReversed()
			.map((domain) => [domain.topology.persistedAs, domain]),
	);
	persistedByLabel.set(domains, { held, byLabel });
	return byLabel.get(label);
}

/** Returns the persisted domains a backing store registers: each one whose topology doesn't state `heldBy`. Core holds or
 *  derives the records of a type that states it. */
export function getBackedDomains(domains: Record<string, TRegisteredDomain>): Array<TRegisteredDomain & { topology: THypermediaTopology }> {
	return getPersistedDomains(domains).filter((domain) => domain.topology.heldBy === undefined);
}
