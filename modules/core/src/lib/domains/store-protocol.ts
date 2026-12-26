/**
 * store-protocol: the delegated store surface. The server (an `/rpc` method family) and the client
 * (RemoteQuadStore) share it. It serves the IQuadStore methods as `store.<method>` protocol calls, so a
 * sibling instance can keep its records in this instance's store. The surface is delegated and never
 * public. Each method requires the `store.read` or the `store.write` capability. The surface gives a
 * trusted delegate full store access, and it is distinct from the accessLevel-gated hypermedia surface.
 * Responses use a `{ result }` envelope, so a response with an undefined result serializes to JSON.
 */
import { ActionSchema, type TAction } from "./actions.js";
import { parseRefused, RemedySchema } from "../transport/domains/rpc-wire.js";
import { RefusalCauseSchema } from "./refusal.js";
import { DensityQuerySchema, GraphQuerySchema, SAMPLED_RECORDS } from "../steps/domains/quad-types.js";
import { TimeWindowSchema } from "../records/domains/time-window.js";
import * as z from "zod";
import { AccessLevelSchema, AccessQueryLevelSchema, LinkRelations } from "./resources.js";
import type { IQuadStore } from "../steps/ports.js";
import type { TRpcMethod } from "../transport/ports.js";
import {
	ChangedSinceRead,
	NODE_KEY,
	ReadVersionSchema,
	VersionChangeSchema,
	WRITE_VERB,
	WriteOutsideContract,
	KeptLevelSchema,
	type TMergeNode,
	type TNode,
	type TRecordName,
	type TRemoval,
	type TUnitRefused,
	type TUnitRemoved,
	type TUnitWrite,
	type TUnitWritten,
} from "../records/domains/unit.js";
import type { TStepWrites } from "../steps/domains/contract.js";

export const STORE_METHOD_PREFIX = "store.";

export const STORE_READ: TAction = ActionSchema.parse("store.read");
export const STORE_WRITE: TAction = ActionSchema.parse("store.write");

const PatternSchema = z.object({ subject: z.string().optional(), predicate: z.string().optional(), object: z.unknown().optional(), namedGraph: z.string().optional() });

const RecordNameSchema = z.object({ label: z.string(), id: z.string() });

/** A node as a transport carries it: the type of its record, the level it is written at, and its fields and edges. */
const NodeSchema: z.ZodType<TNode> = z.object({ [NODE_KEY.type]: z.string(), [LinkRelations.ACCESS_LEVEL.rel]: AccessLevelSchema }).catchall(z.unknown());
/** A node a merge states, as a transport carries it: at a level of its own, or at the level the serving store holds the record at. */
const MergeNodeSchema: z.ZodType<TMergeNode> = z
	.object({ [NODE_KEY.type]: z.string(), [LinkRelations.ACCESS_LEVEL.rel]: z.union([AccessLevelSchema, KeptLevelSchema]) })
	.catchall(z.unknown());

/** The writes the contract of the caller's step in progress allows, which the serving store checks a write against. */
const StepWritesSchema = z.object({
	step: z.string(),
	products: z.array(z.string()),
	changes: z.array(z.union([z.object({ persistedAs: z.string(), key: z.string() }), z.object({ relation: z.string() })])),
	unitsGiven: z.boolean(),
});

/** What a write sends over a transport: the node, and the writes of the caller's step in progress where it is in one. */
const WriteParamsSchema = z.object({ node: NodeSchema, writes: StepWritesSchema.optional() });

/** Each record a store call wrote within the writes of the caller's step, as a transport returns them to the step's written records. */
const WrittenSchema = z.array(RecordNameSchema);

/** A refusal a serving store throws for a unit, as a transport carries it: the unit's record changed since its caller read it, or
 *  the unit is outside the contract of the caller's step. */
const WriteRefusalSchema = z.union([
	z.object({ changedSinceRead: z.object({ record: RecordNameSchema, change: VersionChangeSchema }) }),
	z.object({ outsideContract: z.object({ step: z.string(), outside: z.array(z.string()) }) }),
]);

/** Why a unit of a batch wasn't written, or a removal of one wasn't made, as a transport carries it, with the cause and the remedy of a refusal the serving store stated as data. */
const UnitRefusedSchema: z.ZodType<TUnitRefused> = z.object({
	refused: z.string(),
	changedSinceRead: z.literal(true).optional(),
	caused: z.object({ refused: RefusalCauseSchema, remedy: RemedySchema }).optional(),
});

/** How a unit of a batch ended, as a transport carries it: the record written with the level the serving store wrote it at and the
 *  version it holds it at, or why it wasn't written. */
const UnitWrittenSchema: z.ZodType<TUnitWritten> = z.union([z.object({ id: z.string(), accessLevel: AccessLevelSchema, version: ReadVersionSchema }), UnitRefusedSchema]);

/** The value a write of one unit returns: the id of the unit's record. */
export const WrittenIdSchema = z.string();

/** The value a batch returns: how each unit ended. */
export const UnitsWrittenSchema = z.array(UnitWrittenSchema);

/** What every write method returns over a transport: each record the call wrote and each change the contract of the caller's step
 *  refused, with the call's value or the refusal the serving store threw. */
const WriteResultSchema = z
	.object({ written: WrittenSchema, refused: z.array(z.string()) })
	.and(z.union([z.object({ refusal: WriteRefusalSchema }), z.object({ value: z.unknown() })]));

/** Returns the writes of a step as a transport carries them, without the refusals the calling side records. The types its
 *  parameters name are among its products, since a call's arguments are read before it writes. */
export const sentWrites = (writes: TStepWrites | undefined) =>
	writes === undefined ? {} : { writes: { step: writes.step, products: [...writes.products], changes: [...writes.changes], unitsGiven: writes.unitsGiven } };

/** A unit of a batch as a transport carries it. */
const UnitWriteSchema: z.ZodType<TUnitWrite> = z.discriminatedUnion("verb", [
	z.object({ verb: z.literal(WRITE_VERB.create), node: NodeSchema }),
	z.object({ verb: z.literal(WRITE_VERB.merge), node: MergeNodeSchema }),
	z.object({ verb: z.literal(WRITE_VERB.update), node: NodeSchema, version: ReadVersionSchema }),
]);

/** A removal as a transport carries it. */
const RemovalSchema: z.ZodType<TRemoval> = RecordNameSchema.extend({ edge: z.object({ rel: z.string(), to: RecordNameSchema }).optional(), reference: z.literal(true).optional() });

/** How each removal of a batch ended, as a transport carries it. */
export const UnitsRemovedSchema: z.ZodType<TUnitRemoved[]> = z.array(z.union([z.object({ removed: RecordNameSchema }), UnitRefusedSchema]));

/** Each method's param schema and read/write classification. This map is the one wire contract. */
const STORE_METHODS = {
	create: { write: true, params: WriteParamsSchema },
	update: { write: true, params: WriteParamsSchema.extend({ version: ReadVersionSchema }) },
	merge: { write: true, params: WriteParamsSchema.extend({ node: MergeNodeSchema }) },
	writeMany: { write: true, params: z.object({ units: z.array(UnitWriteSchema), writes: StepWritesSchema.optional() }) },
	remove: { write: true, params: z.object({ removal: RemovalSchema }) },
	removeMany: { write: true, params: z.object({ removals: z.array(RemovalSchema) }) },
	versionOf: { write: false, params: z.object({ name: RecordNameSchema }) },
	clear: { write: true, params: z.object({ namedGraph: z.string().optional() }) },
	get: { write: false, params: z.object({ subject: z.string(), predicate: z.string(), namedGraph: z.string().optional() }) },
	query: { write: false, params: z.object({ pattern: PatternSchema }) },
	all: { write: false, params: z.object({}) },
	readRecords: { write: false, params: z.object({ query: GraphQuerySchema }) },
	distinctPropertyValues: { write: false, params: z.object({ label: z.string(), property: z.string() }) },
	density: { write: false, params: z.object({ query: DensityQuerySchema }) },
	getClusteredQuads: {
		write: false,
		params: z.object({
			perTypeLimit: z.number(),
			types: z.array(z.string()).optional(),
			accessLevel: AccessQueryLevelSchema,
			records: z.enum(SAMPLED_RECORDS),
			scope: z.enum(["own", "federated"]).optional(),
			window: TimeWindowSchema.optional(),
		}),
	},
} as const;

type TStoreMethod = keyof typeof STORE_METHODS;

export function isStoreMethod(method: string): boolean {
	return method.startsWith(STORE_METHOD_PREFIX) && method.slice(STORE_METHOD_PREFIX.length) in STORE_METHODS;
}

/** A write or a removal the caller in progress makes: the nodes it writes, the records it removes, and the writes the contract of the caller's step allows. */
export type TServedCall = { readonly nodes: readonly TMergeNode[]; readonly removes: readonly TRecordName[]; readonly writes: TStepWrites | undefined };

/** Runs a write or a removal that the caller in progress makes as the activity that records its writes here. */
export type TServedWrite = <T>(call: TServedCall, write: () => Promise<T>) => Promise<T>;

/** The store surface as an `/rpc` method family. Each method requires the action that `requiredStoreCapability` names.
 *  Each call runs against the store that `getStore` returns when the call arrives, and each write through `served`, so the record it writes names its writer. */
export function storeMethods(getStore: () => IQuadStore, served: TServedWrite): Record<string, TRpcMethod> {
	return Object.fromEntries(
		Object.keys(STORE_METHODS).map((name) => {
			const method = `${STORE_METHOD_PREFIX}${name}`;
			return [name, { action: requiredStoreCapability(method), handle: (params: Record<string, unknown>) => handleStoreCall(getStore(), method, params, served) }];
		}),
	);
}

/** The store method a call's method names, or a refusal of a name a caller states that isn't one. */
function storeMethodOf(method: string): TStoreMethod {
	const name = method.slice(STORE_METHOD_PREFIX.length);
	if (!Object.hasOwn(STORE_METHODS, name)) throw new Error(`${method} isn't a store method; the store methods are ${Object.keys(STORE_METHODS).join(", ")}`);
	return name as TStoreMethod;
}

/** The capability a caller must hold for a store call. A call that changes the store requires store.write, and any other
 *  call requires store.read. */
export function requiredStoreCapability(method: string): TAction {
	return STORE_METHODS[storeMethodOf(method)].write ? STORE_WRITE : STORE_READ;
}

/** Returns the parameters of a store call, or throws the refusal of the first field its schema doesn't parse. */
function paramsOf<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
	const parsed = schema.safeParse(raw);
	if (parsed.success) return parsed.data;
	throw parseRefused(parsed.error, []);
}

/**
 * Execute one store call against `store`. Params are validated against the wire contract, and an invalid shape is refused with its field and its issue.
 */
export async function handleStoreCall(store: IQuadStore, method: string, rawParams: unknown, served: TServedWrite): Promise<{ result: unknown }> {
	const name = storeMethodOf(method);
	switch (name) {
		case WRITE_VERB.create: {
			const { node, writes } = paramsOf(STORE_METHODS.create.params, rawParams);
			return { result: await inCallerWrites(served, [node], writes, () => store.create(node)) };
		}
		case WRITE_VERB.merge: {
			const { node, writes } = paramsOf(STORE_METHODS.merge.params, rawParams);
			return { result: await inCallerWrites(served, [node], writes, () => store.merge(node)) };
		}
		case WRITE_VERB.update: {
			const { node, writes, version } = paramsOf(STORE_METHODS.update.params, rawParams);
			return { result: await inCallerWrites(served, [node], writes, () => store.update(node, version)) };
		}
		case "writeMany": {
			const { units, writes } = paramsOf(STORE_METHODS.writeMany.params, rawParams);
			const nodes = units.map(({ node }) => node);
			return { result: await inCallerWrites(served, nodes, writes, () => store.writeMany(units)) };
		}
		case "remove": {
			const { removal } = paramsOf(STORE_METHODS.remove.params, rawParams);
			return { result: await served({ nodes: [], removes: [removal], writes: undefined }, () => store.remove(removal)) };
		}
		case "removeMany": {
			const { removals } = paramsOf(STORE_METHODS.removeMany.params, rawParams);
			return { result: await served({ nodes: [], removes: removals, writes: undefined }, () => store.removeMany(removals)) };
		}
		case "versionOf": {
			const { name: record } = paramsOf(STORE_METHODS.versionOf.params, rawParams);
			return { result: await store.versionOf(record) };
		}
		case "clear": {
			const { namedGraph } = paramsOf(STORE_METHODS.clear.params, rawParams);
			return { result: await store.clear(namedGraph) };
		}
		case "get": {
			const { subject, predicate, namedGraph } = paramsOf(STORE_METHODS.get.params, rawParams);
			return { result: await store.get(subject, predicate, namedGraph) };
		}
		case "query": {
			const { pattern } = paramsOf(STORE_METHODS.query.params, rawParams);
			return { result: await store.query(pattern) };
		}
		case "all":
			return { result: await store.all() };
		case "readRecords": {
			const { query } = paramsOf(STORE_METHODS.readRecords.params, rawParams);
			return { result: await store.readRecords(query) };
		}
		case "distinctPropertyValues": {
			const { label, property } = paramsOf(STORE_METHODS.distinctPropertyValues.params, rawParams);
			return { result: await store.distinctPropertyValues(label, property) };
		}
		case "density": {
			const { query } = paramsOf(STORE_METHODS.density.params, rawParams);
			return { result: await store.density(query) };
		}
		case "getClusteredQuads": {
			const { perTypeLimit, types, accessLevel, records, scope, window } = paramsOf(STORE_METHODS.getClusteredQuads.params, rawParams);
			return { result: await store.getClusteredQuads({ perTypeLimit, types, accessLevel, records, scope, window }) };
		}
	}
}

/** Runs a write of `nodes` within the writes of the caller's step, and returns its result as a transport carries it: each record it wrote and
 *  each change the step's contract refused, with the write's value or the refusal the store threw. */
async function inCallerWrites<T>(served: TServedWrite, nodes: readonly TMergeNode[], writes: z.infer<typeof StepWritesSchema> | undefined, write: () => Promise<T>) {
	const delegatedWrites: TStepWrites | undefined = writes === undefined ? undefined : { ...writes, typeOf: [], refused: [], written: [] };
	// A write outside a step doesn't add to a step's writes.
	const recorded = () => (delegatedWrites === undefined ? { written: [], refused: [] } : { written: delegatedWrites.written, refused: delegatedWrites.refused });
	try {
		return { ...recorded(), value: await served({ nodes, removes: [], writes: delegatedWrites }, write) };
	} catch (error) {
		return { ...recorded(), refusal: refusalOf(error) };
	}
}

/** Returns a refusal of a unit as a transport carries it, and rethrows any other error. */
function refusalOf(error: unknown): z.infer<typeof WriteRefusalSchema> {
	if (error instanceof ChangedSinceRead) return { changedSinceRead: { record: error.record, change: error.change } };
	if (error instanceof WriteOutsideContract) return { outsideContract: { step: error.step, outside: [...error.outside] } };
	throw error;
}

/** Returns the value of a write method's result over a transport, and adds each record the serving store wrote and each change it
 *  refused to the writes of the caller's step. Throws the refusal the result holds as the serving store threw it. */
export function appliedWrite<V extends z.ZodType>(value: V, result: unknown, writes: TStepWrites | undefined): z.output<V> {
	const ended = WriteResultSchema.parse(result);
	writes?.written.push(...ended.written);
	writes?.refused.push(...ended.refused);
	if (!("refusal" in ended)) return value.parse(ended.value);
	const { refusal } = ended;
	if ("changedSinceRead" in refusal) throw new ChangedSinceRead(refusal.changedSinceRead.record, refusal.changedSinceRead.change);
	throw new WriteOutsideContract(refusal.outsideContract.step, refusal.outsideContract.outside);
}
