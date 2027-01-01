/**
 * Read declarations for a test store's own types. A store of quads reads a type's records only where it holds the type's
 * declaration, so a test that writes records of a type it names declares that type here.
 */
import { outsideActivityDomainDefinition } from "../actuality/domains/outside-activity.js";
import { MADE_HERE } from "../domains/record-identity.js";
import * as z from "zod";
import { querySurface, REACHED_BY, type TCardConcern } from "../domains/hypermedia.js";
import { QuadStore, newStoreChain } from "../steps/pipelines/quad-store.js";
import type { IQuadStore, TStoreLevels } from "../steps/ports.js";
import { ACCESS_BROADEST_FIRST } from "../domains/access-levels.js";
import {
	Access,
	contentFieldsOf,
	isPersisted,
	LinkRelations,
	OWNED_BODY,
	type TContentField,
	type TDomainDefinition,
	type THeldBy,
	type TOfferedCall,
	type TRecordIdentity,
	type THypermediaTopology,
} from "../domains/resources.js";
import type { TServedWrite } from "../domains/store-protocol.js";
import {
	callerActor,
	accessBound,
	inCall,
	inStep,
	runDelegatedWrites,
	runInCall,
	runReadingAsTheInstance,
	writeBound,
	writesInFlight,
	type TCallContext,
} from "../domains/capability-context.js";
import { activityInFlight } from "../actuality/domains/step-in-flight.js";
import { influenceDomainDefinition } from "../records/domains/influence.js";
import { formatRecordName, seqPathDomainDefinition } from "../actuality/domains/seq-path.js";
import { principalDomainDefinition } from "../domains/resource-domains.js";
import { mapDefinitionsToDomains } from "../domains/domains.js";
import { readDeclarationsOf, servedIdOf, type TReadDeclarations } from "../records/derivations/read-records.js";
import { recordIri } from "../records/derivations/record-iri.js";
import { edgeDeclarationsOf, type TEdgeDeclaration } from "../records/derivations/edge-declarations.js";
import { resolveOrigin } from "../adapters/source-files.js";

/** The fields and relations of one test type, the field that identifies its records where it isn't `id`, the domain time
 *  field that places its records in time where it isn't `generatedAtTime`, and the sets of fields that two of its records don't share.
 *  A relation maps to the types at its other end. */
export type TDeclaredType = {
	id?: string;
	time?: string;
	filters?: readonly string[];
	/** The fields the type declares as sort fields, beside its time field and `generatedAtTime`, which order every type's records. */
	sorts?: readonly string[];
	relations?: Record<string, readonly string[]>;
	/** The relation of the shared vocabulary that classifies each relation whose name isn't one of its own. */
	rels?: Readonly<Record<string, string>>;
	schema?: z.ZodType;
	unique?: readonly (readonly string[])[];
	/** The edges a write reads, where they own, reference or reach one record; else each relation is an edge to a held record. */
	edges?: Readonly<Record<string, TEdgeDeclaration>>;
	/** What identifies a record of the type, its stated id where the test doesn't say. */
	identity?: TRecordIdentity;
	/** The content fields the type declares, where it declares one. */
	contents?: readonly TContentField[];
	/** Set where the type's records record what actuality did. */
	observesActuality?: true;
	/** Where core holds the type's records, where it holds them. */
	heldBy?: THeldBy;
	/** The calls each record of the type offers, by the rel that names each, where the type declares one. */
	links?: Readonly<Record<string, TOfferedCall>>;
	/** How the type's index shows its records, such as the edges that thread one under another, where the type states it. */
	index?: TCardConcern["index"];
};

/** Returns read declarations of the types `types` names. Each type's id field is the one it names or `id`, its filters
 *  compare the fields it names, a page of it orders by its domain time field or `generatedAtTime`, and a read states each
 *  record's IRI, derived under haibun's namespace. */
export function declaredTypes(types: Record<string, TDeclaredType>): TReadDeclarations {
	const relations = [...new Set(Object.values(types).flatMap((type) => (type.relations === undefined ? [] : Object.keys(type.relations))))].sort();
	return {
		types: Object.keys(types).sort(),
		relations,
		idOf: ({ label, id }) => recordIri(label, id),
		of(label) {
			const type = types[label];
			if (!type) return undefined;
			const properties = Object.fromEntries((type.filters ?? []).map((field) => [field, [REACHED_BY.filter]]));
			const references = Object.fromEntries((type.relations === undefined ? [] : Object.entries(type.relations)).map(([relation, ranges]) => [relation, [...ranges]]));
			// A type with content fields owns the Bodies a write partitions them into, as `topologyEdges` declares for a domain's type.
			const owned: Record<string, { range: string; owns: true }> = type.contents === undefined ? {} : { [OWNED_BODY.rel]: { range: OWNED_BODY.range, owns: OWNED_BODY.owns } };
			const edges =
				type.edges === undefined
					? edgeDeclarationsOf({ ...owned, ...Object.fromEntries(Object.entries(references).map(([relation, range]) => [relation, { range }])) })
					: type.edges;
			const time = type.time === undefined ? LinkRelations.GENERATED_AT_TIME.rel : type.time;
			const declared = {
				id: type.id === undefined ? "id" : type.id,
				surface: { label, properties, references, rels: Object.fromEntries(Object.keys(references).map((relation) => [relation, type.rels?.[relation] ?? relation])) },
				defaultSort: time,
				sortable: [...new Set([...(type.sorts === undefined ? [] : type.sorts), time, LinkRelations.GENERATED_AT_TIME.rel])].sort(),
				edges,
				concern: {
					label,
					index: type.index,
					incomingTallies: [],
					properties: {},
					edges: Object.fromEntries(Object.entries(references).map(([relation, targets]) => [relation, { rel: relation, targets }])),
				},
				properties: new Set<string>(),
			};
			return {
				...declared,
				...(type.schema === undefined ? {} : { schema: type.schema }),
				...(type.unique === undefined ? {} : { unique: type.unique }),
				identity: type.identity ?? MADE_HERE,
				...(type.contents === undefined ? {} : { contents: type.contents }),
				...(type.observesActuality === undefined ? {} : { observesActuality: type.observesActuality }),
				...(type.links === undefined ? {} : { links: type.links }),
				...(type.heldBy === undefined ? {} : { heldBy: type.heldBy }),
			};
		},
	};
}

/** Returns the test declaration of a persisted type its definition declares: its id field, the edges its topology declares and its schema. */
export function declaredTypeOf({ schema, topology }: TDomainDefinition): [string, TDeclaredType] {
	if (!isPersisted(topology)) throw new Error("a test declares a persisted type, and this definition doesn't persist one. Pass a persisted type's definition.");
	const contents = contentFieldsOf(topology.properties);
	const { references, rels } = querySurface({ schema, topology });
	return [
		topology.persistedAs,
		{
			id: topology.id,
			relations: references,
			rels,
			schema,
			edges: edgeDeclarationsOf(topology.edges),
			identity: topology.identity,
			...(contents.length === 0 ? {} : { contents }),
		},
	];
}

/** Returns read declarations of the types `types` names as a page reads them: a read states the `@id` the instance served,
 *  which the page holds with the record. */
export const servedTypes = (types: Record<string, TDeclaredType>): TReadDeclarations => ({ ...declaredTypes(types), idOf: servedIdOf });

/** The actuality feature of a test's steps. */
export const TEST_ACTUALITY = "1-1";

/** Runs `call` within the step at `seqPath`, as a step's dispatch runs its action, so a store states the step as the provenance of
 *  each record `call` writes. */
export const inTestStep = <T>(seqPath: string, call: () => T): T => runInCall(inStep(inCall(), { seqPath, reportsAt: undefined }), call);

/** Runs `call` in a step of the caller `caller` states, as a caller outside actuality writes in the step it calls. */
export const inTestCallOf = <T>(caller: TCallContext, call: () => T): T => runInCall(caller, () => inTestStep("0", call));

/** The types through which a record names its writer: the activity that wrote it, of this instance or of another, the principal who performed that activity, and each model that took part. A test of a store
 *  whose edges reach declared types alone declares them beside its own. */
export const WRITER_DEFINITIONS: readonly TDomainDefinition[] = [seqPathDomainDefinition, outsideActivityDomainDefinition, principalDomainDefinition, influenceDomainDefinition];

/** Returns the record name of the step that `inTestStep` runs at `seqPath`. */
export const testStepRecord = (seqPath: string): string => formatRecordName({ actuality: TEST_ACTUALITY, path: seqPath.split(".").map(Number) });

/** Returns what a record names as the activity that wrote its first version, and as the one that wrote its latest where another did. */
export const writersOf = (store: Pick<IQuadStore, "query">, label: string, id: string): Promise<unknown[][][]> =>
	Promise.all(
		[LinkRelations.WAS_GENERATED_BY.rel, LinkRelations.WAS_REVISED_BY.rel].map(async (predicate) =>
			(await store.query({ subject: id, predicate, namedGraph: label })).map(({ object, objectType }) => [objectType, object]),
		),
	);

/** Returns the record name of the step `inTestStep` runs the call in progress in, as a store's provenance reads it, or of the test's own step for a write a test makes outside it. */
export const testCurrentStep = (): string => (inCall()?.step === undefined ? testStepRecord("0") : activityInFlight(TEST_ACTUALITY));

/** Runs a write a test makes through a served store as the serving instance runs it, in the activity of its caller's writes at `0.9`. */
export const testServedWrite: TServedWrite = (writes, write) => runDelegatedWrites({ seqPath: "0.9", writes }, write);

/** The levels of a test's store that holds what a writer writes, as actuality's store does: it reads and writes within the call in
 *  progress, holds a record that doesn't state its level at confidential, checks each write against the step in progress, links each
 *  record to the step that generated it, and stamps an edit on the system clock. A store without levels holds a copy of what a
 *  site served. */
export const TEST_LEVELS: TStoreLevels = {
	bound: accessBound,
	asInstance: runReadingAsTheInstance,
	writeBound,
	declared: (type) => ({ type, levels: [Access.confidential] }),
	stepWrites: writesInFlight,
	currentStep: testCurrentStep,
	recordTime: () => new Date().toISOString(),
	instancePrincipal: () => undefined,
	actorOf: (actorBy) => callerActor({}, actorBy),
};

/** A test store's levels where each type is written at any level, as a type that declares every level is. */
export const OPEN_TEST_LEVELS: TStoreLevels = { ...TEST_LEVELS, declared: (type) => ({ type, levels: ACCESS_BROADEST_FIRST }) };

/** Returns a text field for each property that a test's type declares, as the type's schema holds it. */
export const textFieldsOf = (properties: THypermediaTopology["properties"] = {}) => Object.fromEntries(Object.keys(properties).map((field) => [field, z.string().optional()]));

/** Returns an in-memory store that reads the records of the types `types` names. */
export function storeDeclaring(types: Record<string, TDeclaredType>, levels?: TStoreLevels): QuadStore {
	return new QuadStore(newStoreChain(), levels, () => declaredTypes(types));
}

/** Returns an in-memory store that reads the records of the persisted types `definitions` declares. */
export function storeOfDomains(definitions: TDomainDefinition[], levels?: TStoreLevels): QuadStore {
	const declarations = readDeclarationsOf(mapDefinitionsToDomains(definitions, resolveOrigin));
	return new QuadStore(newStoreChain(), levels, () => declarations);
}
