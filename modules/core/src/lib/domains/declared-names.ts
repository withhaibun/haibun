/**
 * The names a persisted type declares: its own, its fields' and edges', and the prefixes of its vocabulary. A type's name is a segment of the
 * address of each of its records and a term of the served JSON-LD context. Its fields and edges are the terms of the type's scope there, and
 * a prefix stands for a namespace in the whole context. Registration refuses a type where one of its names can't be read there as it is
 * written, or already names something else.
 */
import { HAIBUN_NS, HAIBUN_PREFIX, isPersisted, RECORD_PREFIX, topologyEdges, type THypermediaTopology, type TRegisteredDomain } from "./resources.js";
import { persistedDomainNamed, STANDARD_NAMESPACES } from "./context-terms.js";

type TDomains = Readonly<Record<string, TRegisteredDomain>>;

// C-DECISION: a name doesn't hold `-`. An address and a term would hold it, but a graph database's label can't, and one rule holds for every store, so a declaration
// that one store takes isn't refused by another.
/** A letter, then letters, digits and `_`: a name that an address, a compact IRI, a JSON-LD term and a store's table each hold as it is written. */
const PLAIN_NAME = /^[A-Za-z]\w*$/;

/** The most characters a declared name holds, each a byte, since a plain name is ASCII. A database's identifier holds 63 bytes, and a store
 *  names a type's table after it and the table's sequence and partitions after the table, so a name leaves room for what those add. */
export const MAX_NAME_LENGTH = 48;

/** The names a store's table keeps for the columns it adds to a type's fields. Each field that a read compares has a column of its name, so a type can't give such a field one of these names. */
export const RESERVED_FIELD_NAMES: readonly string[] = ["id", "label", "properties", "start_id", "end_id", "record_id", "record_level", "record_reference"];

/** What the records' prefix stands for, in the words of a refusal: each instance has its own namespace for its records. */
const RECORDS_OF_THE_INSTANCE = "the records of the instance";

/** The refusal of names that an address, a compact IRI or a term of the context can't hold as they are written. */
export const unplainNamesRefusal = (label: string, domainKey: string, names: readonly string[]): string =>
	`${persistedDomainNamed(label, domainKey)} declares the names ${names.map((name) => JSON.stringify(name)).join(", ")}. Start each name with a letter, and use only letters, digits and "_" in it`;

/** The refusal of names that are longer than a store's table holds. */
export const longNamesRefusal = (label: string, domainKey: string, names: readonly string[]): string =>
	`${persistedDomainNamed(label, domainKey)} declares the names ${names.join(", ")}, and a name has at most ${MAX_NAME_LENGTH} characters. Shorten each one`;

/** The refusal of fields that a read compares, named as a column a store's table keeps for itself. */
export const reservedNamesRefusal = (label: string, reserved: readonly string[]): string =>
	`the type ${label} is read by the fields ${reserved.join(", ")}, and a store's table keeps those names for columns of its own. Rename each one`;

/** Returns why the type of `domainKey` can't declare `names` as they are written, or undefined where it can. */
function writtenNamesRefusal(label: string, domainKey: string, names: readonly string[]): string | undefined {
	const unplain = names.filter((name) => !PLAIN_NAME.test(name));
	if (unplain.length > 0) return unplainNamesRefusal(label, domainKey, unplain);
	const long = names.filter((name) => name.length > MAX_NAME_LENGTH);
	return long.length > 0 ? longNamesRefusal(label, domainKey, long) : undefined;
}

/** The refusal of a type whose name in lower case is that of another domain's type. */
export const sharedAddressRefusal = (label: string, domainKey: string, heldLabel: string, heldKey: string): string =>
	`${persistedDomainNamed(label, domainKey)} has the same name in lower case as ${persistedDomainNamed(heldLabel, heldKey)}, and a record's address states its type in lower case, so their records would share addresses. Rename one of the two types`;

/** The refusal of a type, or of fields and edges of it, named as a prefix the served context binds. */
export const prefixNamedRefusal = (label: string, domainKey: string, named: readonly string[]): string =>
	`${persistedDomainNamed(label, domainKey)} uses the names ${named.join(", ")}, which are also namespace prefixes in the served @context, so each name's term would replace that prefix's namespace. Rename each one`;

/** The refusal of a prefix a type binds to a namespace where the served context uses the prefix for `held`. */
export const prefixClashRefusal = (label: string, domainKey: string, prefix: string, namespace: string, held: string): string =>
	`${persistedDomainNamed(label, domainKey)} binds the prefix ${prefix} to ${namespace}, but the served @context uses ${prefix} for ${held}. Bind another prefix`;

/** Each persisted type of `domains` with its domain's key, apart from the type of `domainKey`. */
const typesBeside = (domains: TDomains, domainKey: string): Array<readonly [string, THypermediaTopology]> =>
	Object.entries(domains).flatMap(([key, { topology }]) => (key !== domainKey && isPersisted(topology) ? [[key, topology] as const] : []));

/** What each prefix stands for in the context that serves `types`: a namespace of a type, of a standard or of haibun, or the instance's records. */
const prefixesOf = (types: readonly Pick<THypermediaTopology, "namespaces">[]): Map<string, string> =>
	new Map([
		...types.flatMap(({ namespaces }) => (namespaces === undefined ? [] : Object.entries(namespaces))),
		...Object.entries(STANDARD_NAMESPACES),
		[HAIBUN_PREFIX, HAIBUN_NS],
		[RECORD_PREFIX, RECORDS_OF_THE_INSTANCE],
	]);

/** Returns why the type of `domainKey` can't be named `label` beside the other types of `domains`, or undefined where it can. */
export function typeNameRefusal(domains: TDomains, domainKey: string, label: string): string | undefined {
	const written = writtenNamesRefusal(label, domainKey, [label]);
	if (written !== undefined) return written;
	const beside = typesBeside(domains, domainKey);
	const held = beside.find(([, { persistedAs }]) => persistedAs.toLowerCase() === label.toLowerCase());
	if (held !== undefined) return sharedAddressRefusal(label, domainKey, held[1].persistedAs, held[0]);
	return prefixesOf(beside.map(([, topology]) => topology)).has(label) ? prefixNamedRefusal(label, domainKey, [label]) : undefined;
}

/** Throws where the type `label` declares a field that a read compares by a name a store's table keeps for itself. `queryable` is the fields a read compares. */
export function assertColumnsFree(label: string, queryable: readonly string[]): void {
	const reserved = queryable.filter((field) => RESERVED_FIELD_NAMES.includes(field));
	if (reserved.length > 0) throw new Error(reservedNamesRefusal(label, reserved));
}

/** Throws where a name the type of `domainKey` declares isn't plain, or already names something else beside the other types of `domains`. */
export function assertNamesFree(domains: TDomains, domainKey: string, topology: THypermediaTopology): void {
	const { persistedAs: label, properties, namespaces } = topology;
	const refused = typeNameRefusal(domains, domainKey, label);
	if (refused !== undefined) throw new Error(refused);
	const terms = [...Object.keys(properties), ...Object.keys(topologyEdges(topology))];
	const bound = namespaces === undefined ? [] : Object.entries(namespaces);
	const written = writtenNamesRefusal(label, domainKey, [...terms, ...bound.map(([prefix]) => prefix)]);
	if (written !== undefined) throw new Error(written);
	const beside = typesBeside(domains, domainKey);
	const held = prefixesOf(beside.map(([, other]) => other));
	for (const [key, { persistedAs }] of [...beside, [domainKey, topology] as const]) held.set(persistedAs, persistedDomainNamed(persistedAs, key));
	for (const [prefix, namespace] of bound) {
		const stands = held.get(prefix);
		if (stands !== undefined && stands !== namespace) throw new Error(prefixClashRefusal(label, domainKey, prefix, namespace, stands));
	}
	const scope = prefixesOf([topology]);
	const replacing = terms.filter((term) => scope.has(term));
	if (replacing.length > 0) throw new Error(prefixNamedRefusal(label, domainKey, replacing));
}
