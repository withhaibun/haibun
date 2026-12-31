/**
 * A record of every type a store holds, made from the types' own declarations, so a test of what each record states, such as its export, its
 * formats or its address, reads each type, and a type added later is read without a change to the test. A record states every field of its
 * type's schema and an edge to a record of each type its edges name. A type whose schema refines what its fields may state together is
 * given those fields by the test.
 */
import * as z from "zod";
import type { TPartyWorld } from "../domains/acting-party.js";
import { callInForce, runInCall } from "../domains/capability-context.js";
import { engineFieldsOf, recordWriterOf, relOfProperty, signerFieldsOf } from "../domains/domain-topology.js";
import { getRelRange, isPersisted, levelsOf, LinkRelations, REL_RANGE, type TRegisteredDomain, type THypermediaTopology } from "../domains/resources.js";
import { placesInCollection, PROVENANCE_RELS } from "../domains/link-relations.js";
import { ACCESS_BROADEST_FIRST, AccessLevelSchema, type AccessLevel } from "../domains/access-levels.js";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { itemAt } from "../domains/item-at.js";
import { runEngineWrite, runWritingAs, signersNamed } from "../records/domains/engine-writes.js";
import { edgeDeclarationsOf, isCollection, type TEdgeDeclaration } from "../records/derivations/edge-declarations.js";
import { derivingForms, fieldsOfForm } from "../domains/record-identity.js";
import { NODE_KEY, referenceTo, type TNode } from "../records/domains/unit.js";
import { zodTypeLabel } from "../domains/zod-unwrap.js";
import { levelMark } from "./level-marks.js";

/** The time each record states where a field is a time. */
export const EVERY_TYPE_AT = "2026-01-01T00:00:00.000Z";

/** The fields a test states of the types whose schemas refine what their fields may state together, by type. An undefined value leaves the field out. */
export type TStatedFields = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** What a test states to write a record of every type: the type an edge to any type reaches, the fields of the types that need them, and a level that a second record of each type is written at,
 *  beside the first, where the type declares that level and another, and the test states no field that names its record. */
export type TEveryType = { anyType: string; stated: TStatedFields; besideAt?: AccessLevel };

/** What a record of every type is written to. */
type TWrittenStore = { merge(node: TNode): Promise<string> };

export type TJsonSchema = {
	type?: string;
	format?: string;
	pattern?: string;
	enum?: unknown[];
	const?: unknown;
	$ref?: string;
	$defs?: Record<string, TJsonSchema>;
	anyOf?: TJsonSchema[];
	oneOf?: TJsonSchema[];
	allOf?: TJsonSchema[];
	properties?: Record<string, TJsonSchema>;
	required?: string[];
	additionalProperties?: TJsonSchema | boolean;
	propertyNames?: TJsonSchema;
	items?: TJsonSchema | false;
	prefixItems?: TJsonSchema[];
	minimum?: number;
	exclusiveMinimum?: number;
	minLength?: number;
	minItems?: number;
};

/** A field whose name says its text is a time, though its schema takes any text. */
const TIME_FIELD = /(?:Time|Date|At|updated|published|expires|revoked|dateSent|dateReceived)$/;

/** The texts a patterned field may take, of which the first that matches its pattern is stated. */
const TEXT_FORMS = [
	EVERY_TYPE_AT,
	EVERY_TYPE_AT.slice(0, 10),
	"https://example.org/stated",
	"did:key:z6MkhaXgBZDvotDkL5257faiztiGiC2QtKLGpbnnEGta2doK",
	"zStated",
	"/stated",
	"stated",
	"A".repeat(64),
	MEDIA_TYPE.jsonld,
	`data:${MEDIA_TYPE.plain},stated`,
];

/** Returns a text for the field `path` names, in its schema's pattern or format, or as an address or a time where the field states one. A text that no pattern or
 *  time constrains ends with `mark`. */
function textOf(schema: TJsonSchema, path: string, isAddress: boolean, mark: string): string {
	const { pattern, format, minLength } = schema;
	if (pattern !== undefined) {
		const matching = TEXT_FORMS.find((form) => new RegExp(pattern, "u").test(form));
		if (matching === undefined) throw new Error(`no text of every-type.ts matches the pattern ${pattern} of ${path}. Add one that does to TEXT_FORMS.`);
		return matching;
	}
	if (format === "date-time" || TIME_FIELD.test(path)) return EVERY_TYPE_AT;
	const slug = `${path.replace(/[^\w]+/g, "-")}${mark}`;
	return format === "uri" || isAddress ? `https://example.org/${slug}` : `${slug}`.padEnd(minLength ?? 0, "-");
}

/** How a value is made: whether its texts are addresses, the mark its texts end with, and, where a caller states them, the values of the properties `named`, beside which a value states the
 *  properties its schema requires alone. */
type TStating = { isAddress: boolean; mark: string; named?: Readonly<Record<string, unknown>> };

/** Returns a value that a JSON Schema takes: each property of an object, one member of a list, and the first of several forms. */
export function statedValueOf(schema: TJsonSchema, root: TJsonSchema, path: string, stating: TStating): unknown {
	const { isAddress, mark, named: values } = stating;
	const nested = (inner: TJsonSchema, at: string) => statedValueOf(inner, root, `${path}${at}`, stating);
	if (schema.$ref !== undefined) {
		const named = schema.$ref === "#" ? root : root.$defs?.[schema.$ref.replace("#/$defs/", "")];
		if (named === undefined) throw new Error(`${path} refers to ${schema.$ref}, which its schema doesn't define`);
		return statedValueOf(named, root, path, stating);
	}
	if (schema.const !== undefined) return schema.const;
	if (schema.enum !== undefined) return schema.enum[0];
	const form = (schema.anyOf ?? schema.oneOf ?? schema.allOf)?.[0];
	if (form !== undefined) return nested(form, "");
	switch (schema.type) {
		case "string":
			return textOf(schema, path, isAddress, mark);
		case "integer":
		case "number":
			return Math.max(1, schema.minimum ?? 1, (schema.exclusiveMinimum ?? 0) + 1);
		case "boolean":
			return true;
		case "null":
			return null;
		case "array":
			if (schema.prefixItems !== undefined) return schema.prefixItems.map((item, at) => nested(item, `-${at}`));
			return Array.from({ length: Math.max(1, schema.minItems ?? 1) }, () => (typeof schema.items === "object" ? nested(schema.items, "") : path));
		case "object": {
			const { properties = {}, additionalProperties } = schema;
			// A schema that names itself ends at its required properties.
			const named = Object.entries(properties).filter(([key, { $ref }]) => schema.required?.includes(key) || (values === undefined ? $ref === undefined : key in values));
			const open = named.length === 0 && typeof additionalProperties === "object" ? [["stated", nested(additionalProperties, "-stated")] as const] : [];
			return Object.fromEntries([...named.map(([key, inner]) => [key, values !== undefined && key in values ? values[key] : nested(inner, `-${key}`)] as const), ...open]);
		}
		default:
			return path;
	}
}

/** Returns the JSON Schema of what a writer states of a type, with a date as its text. */
const statedSchema = (schema: z.ZodType): TJsonSchema =>
	z.toJSONSchema(schema, {
		io: "input",
		unrepresentable: "any",
		override: ({ zodSchema, jsonSchema }) => {
			if (zodTypeLabel(zodSchema) === "date") Object.assign(jsonSchema, { type: "string", format: "date-time" });
		},
	}) as TJsonSchema;

/** A type whose record is made: its declaration, the edges a write states, the fields that aren't edges, the fields and edges its keys read, the
 *  edges it states as it is created, its id field where the store derives the id, which a write leaves out, and whether each edge field, which names
 *  its target by the target's id, holds a list of ids. */
type TMade = {
	label: string;
	topology: THypermediaTopology;
	edges: Record<string, TEdgeDeclaration>;
	fields: Record<string, unknown>;
	keyed: ReadonlySet<string>;
	keyEdges: string[];
	derivedId?: string;
	listing: Readonly<Record<string, boolean>>;
};

/** The fields and edges that identify a type's records. */
export const keyedFieldsOf = ({ identity }: THypermediaTopology): ReadonlySet<string> => new Set(identity.flatMap(fieldsOfForm));

/** Whether a store makes the id of a type's record from its fields, so a write leaves the id out. A record that is named by its id states it. */
export const derivesId = (topology: THypermediaTopology): boolean => derivingForms(topology.identity).length > 0 && !keyedFieldsOf(topology).has(topology.id);

/** Returns what a record of a type states apart from its edges. A record made for a level states the level in the texts that name it, so it is a record of its own beside one made for another level. */
function madeOf({ topology, schema }: { topology: THypermediaTopology; schema: z.ZodType }, stated: Readonly<Record<string, unknown>>, level: AccessLevel | undefined): TMade {
	const label = topology.persistedAs;
	const edges = Object.fromEntries(
		Object.entries(edgeDeclarationsOf(topology.edges)).filter(([key, { composed, owns }]) => !composed && !owns && !PROVENANCE_RELS.has(key) && !(key in stated)),
	);
	const root = statedSchema(schema);
	const levels = levelsOf(topology);
	const keyed = keyedFieldsOf(topology);
	const derived = derivesId(topology) ? topology.id : undefined;
	const held = Object.entries(root.properties ?? {}).filter(([key]) => !(key in edges) && !(key in stated) && key !== "accessLevel" && key !== LinkRelations.SAME_AS.rel);
	const isAddress = (key: string): boolean => {
		const def = topology.properties[key];
		const range = def === undefined ? undefined : getRelRange(relOfProperty(def));
		return range === REL_RANGE.iri || range === REL_RANGE.address;
	};
	// Where no level is stated, a record is written at the level of its type that the most readers may read, since a record may not be read more widely than what it is about.
	const accessLevel = AccessLevelSchema.parse(level ?? stated.accessLevel ?? ACCESS_BROADEST_FIRST.filter((each) => levels.includes(each)).at(-1));
	const named = level === undefined ? label : `${label}-${level}`;
	// A text that doesn't name the record states the mark of the record's level, so a response that holds it shows the record to its reader.
	const markOf = (key: string): string => (keyed.has(key) || key === topology.id ? "" : `-${levelMark(accessLevel)}`);
	const fields = {
		...Object.fromEntries(held.map(([key, field]) => [key, statedValueOf(field, root, `${named}-${key}`, { isAddress: isAddress(key), mark: markOf(key) })])),
		accessLevel,
		...Object.fromEntries(Object.entries(stated).filter(([, value]) => value !== undefined)),
	};
	const required = root.required ?? [];
	const listing = Object.fromEntries(
		Object.entries(root.properties ?? {}).flatMap(([key, field]) =>
			edges[key]?.ranges.length === 1 ? [[key, [field, ...(field.anyOf ?? [])].some(({ type }) => type === "array")] as const] : [],
		),
	);
	return {
		listing,
		label,
		topology,
		edges,
		fields,
		keyed,
		...(derived === undefined ? {} : { derivedId: derived }),
		// A record whose key names another record of its own type, as a delegated capability's names its parent, is made by the key of one without it. A record
		// that is written once states each of its edges as it is created.
		keyEdges: Object.entries(edges).flatMap(([key, { ranges }]) =>
			topology.writtenOnce === true || required.includes(key) || (keyed.has(key) && !ranges.includes(label)) ? [key] : [],
		),
	};
}

/** Returns the fields a write of a made record states. */
const withoutDerivedId = ({ fields, derivedId }: TMade): Record<string, unknown> => Object.fromEntries(Object.entries(fields).filter(([key]) => key !== derivedId));

/** Whether a type's declaration marks its records, or one of their properties or edges, as written by the engine alone, so a test writes a record of it on the engine's path. */
export const statesEngineWriter = (topology: THypermediaTopology): boolean => recordWriterOf(topology) !== undefined || engineFieldsOf(topology) !== undefined;

/** Runs `write`, of `node`, as a call that acts as each party the node names as a later signer does, since a store takes such a name from the party's own call alone. */
export function asItsSigners<T>(topology: THypermediaTopology, node: Record<string, unknown>, write: () => Promise<T>): Promise<T> {
	const call = callInForce();
	const named = signersNamed(signerFieldsOf(topology), (field) => node[field]).map(({ did }) => did);
	return named.reduce(
		(within, did) => () =>
			runInCall({ ...call, principal: did, restsOn: undefined }, () => runWritingAs({ runtime: { keys: {} } } as unknown as TPartyWorld, { did }, () => runInCall(call, within))),
		write,
	)();
}

/**
 * Writes a record of every type of `domains` that a store holds, and returns the id of each, by type. A record is written after each record its
 * edges reach, apart from an edge of a cycle, which is written once every record is. An edge to any type reaches a record of the type `anyType`, and one that
 * places its record in a collection reaches a record of a type that is one, and isn't written where the store holds no such type.
 */
export async function writeEveryType(
	store: TWrittenStore,
	domains: Readonly<Record<string, TRegisteredDomain>>,
	{ anyType, stated, besideAt }: TEveryType,
): Promise<Map<string, string>> {
	const persisted = Object.values(domains).flatMap(({ topology, schema }) => (isPersisted(topology) && topology.heldBy === undefined ? [{ topology, schema }] : []));
	const types = [...new Map(persisted.map((type) => [type.topology.persistedAs, type])).values()];
	const collection = types.find(({ topology }) => isCollection(topology))?.topology.persistedAs;
	const placed = collection === undefined ? { [LinkRelations.CONTEXT.rel]: undefined } : {};
	const madeAt = (type: (typeof types)[number], level?: AccessLevel): TMade => madeOf(type, { ...placed, ...stated[type.topology.persistedAs] }, level);
	const made = types.map((type) => madeAt(type));
	const unfit = types.flatMap(({ topology, schema }, at) => {
		// A field that names an edge's target is written with the edge, so its absence here isn't a refusal.
		const { fields, edges } = itemAt(made, at);
		const issues = schema.safeParse(fields).error?.issues.filter(({ path }) => !(String(path[0]) in edges));
		return issues === undefined || issues.length === 0 ? [] : [`${topology.persistedAs}: ${issues.map(({ path, message }) => `${path.join(".")} ${message}`).join("; ")}`];
	});
	if (unfit.length > 0) throw new Error(`these types need fields in \`stated\`, since their schemas refuse the ones made for them:\n${unfit.join("\n")}`);
	const ids = new Map<string, string>();
	const write = (type: TMade, node: Record<string, unknown>): Promise<string> => {
		const merged = () => store.merge({ [NODE_KEY.type]: type.label, ...node } as TNode);
		return asItsSigners(type.topology, node, () => (statesEngineWriter(type.topology) ? runEngineWrite(merged) : merged()));
	};
	const targetOf = ({ edges }: TMade, rel: string): string => edges[rel]?.ranges[0] ?? (collection !== undefined && placesInCollection(rel) ? collection : anyType);
	const referencesOf = (made: TMade, keys: readonly string[]): Record<string, unknown> =>
		Object.fromEntries(
			keys.map((key) => {
				const target = targetOf(made, key);
				const id = ids.get(target);
				if (id === undefined) throw new Error(`the edge ${key} reaches the type ${target}, which the store doesn't hold`);
				const list = made.listing[key];
				return [key, list === undefined ? referenceTo(target, id) : list ? [id] : id];
			}),
		);
	const reached = (made: TMade, keys: readonly string[]) => keys.filter((key) => ids.has(targetOf(made, key)));
	const writeEach = async (batch: readonly TMade[]): Promise<void> => {
		const later: { type: TMade; keys: string[] }[] = [];
		const waiting = new Set(batch);
		while (waiting.size > 0) {
			// A type whose edges all reach a written record is written first. Where each waits for another, the first whose id can be derived is
			// written with the edges it can state, and its others are written once every record is.
			const all = [...waiting];
			const next =
				all.find((type) => reached(type, Object.keys(type.edges)).length === Object.keys(type.edges).length) ??
				all.find((type) => reached(type, type.keyEdges).length === type.keyEdges.length);
			if (next === undefined)
				throw new Error(`the records of ${all.map(({ label }) => label).join(", ")} each wait for another to be written. State the edges their ids read in \`stated\`.`);
			const stating = reached(next, Object.keys(next.edges));
			ids.set(next.label, await write(next, { ...withoutDerivedId(next), ...referencesOf(next, stating) }));
			// An edge a key reads is stated as a record is created or not at all, since the record's id was derived with it or without it.
			later.push({ type: next, keys: Object.keys(next.edges).filter((key) => !stating.includes(key) && !next.keyed.has(key)) });
			waiting.delete(next);
		}
		for (const { type, keys } of later)
			if (keys.length > 0) await write(type, { [NODE_KEY.id]: ids.get(type.label), accessLevel: type.fields.accessLevel, ...referencesOf(type, keys) });
	};
	await writeEach(made);
	const first = new Map(ids);
	if (besideAt !== undefined) {
		const beside = types.filter(({ topology }) => {
			const [levels, named] = [levelsOf(topology), Object.keys(stated[topology.persistedAs] ?? {})];
			return levels.length > 1 && levels.includes(besideAt) && !named.some((key) => key === topology.id || keyedFieldsOf(topology).has(key));
		});
		// The edges among these types reach the records of this set, in the order the first set was written, so a record whose key would read a record of its own type is made without it here too.
		for (const { topology } of beside) ids.delete(topology.persistedAs);
		await writeEach(beside.map((type) => madeAt(type, besideAt)));
	}
	return first;
}
