/**
 * The records the suite of a store's updates writes: parcels, whose shape changed twice, and the depot they link to. A process that a test kills imports these too, so
 * this module doesn't load the test runner.
 */
import { MADE_HERE } from "../domains/record-identity.js";
import * as z from "zod";
import { backgroundRecord } from "../actuality/derivations/step-records.js";
import { MEDIA_TYPE } from "../domains/media-types.js";
import { bodyDomainDefinition } from "../domains/resource-domains.js";
import { Access, EDGE, HAS_BODY_EDGE, LinkRelations, OWNED_BODY, PersistedVertexSchema, type TDomainDefinition, type THypermediaTopology } from "../domains/resources.js";
import { SIGNED_BODY_KIND } from "../domains/domain-topology.js";
import { declareDomain } from "../domains/declared-at.js";
import { filesIn } from "../records/adapters/update-files.js";
import type { TRecordUpdate, TStatedUpdate } from "../records/domains/record-updates.js";
import { referenceTo, type TNode } from "../records/domains/unit.js";
import type { TUpdateContext } from "../records/pipelines/store-update.js";
import { TEST_ACTUALITY, testStepRecord, WRITER_DEFINITIONS } from "./declared-types.js";

export const [PARCEL, DEPOT] = ["Parcel", "Depot"] as const;
export const [HAS_BODY, ABOUT] = [HAS_BODY_EDGE, EDGE.hasTarget];
export const AT = "2026-01-01T00:00:00.000Z";
/** When the updates of this suite start and end. */
export const UPDATED_AT = "2026-02-02T00:00:00.000Z";
/** More records than any store rewrites in one page. */
export const PARCELS = 250;

/** Returns the declaration of a type of the updates' suites. */
export const typeOf = (label: string, fields: z.ZodRawShape, topology: Partial<THypermediaTopology>): TDomainDefinition =>
	declareDomain({
		selectors: [label.toLowerCase()],
		noun: { singular: label.toLowerCase(), plural: `${label.toLowerCase()}s` },
		schema: PersistedVertexSchema.extend({ id: z.string(), generatedAtTime: z.string(), ...fields }).strict(),
		description: `A ${label.toLowerCase()} of the updates' suite`,
		topology: {
			persistedAs: label,
			identity: MADE_HERE,
			id: "id",
			accessLevel: [Access.confidential, Access.unrestricted],
			...topology,
			properties: { id: LinkRelations.IDENTIFIER.rel, ...topology.properties },
		},
	});

const edges = { [HAS_BODY]: OWNED_BODY, [ABOUT]: { rel: ABOUT, range: DEPOT } };
/** A field whose text a Body holds. */
export const content = { rel: "content", mediaType: MEDIA_TYPE.markdown } as const;
const depot = typeOf(DEPOT, {}, {});
/** A parcel whose weight in pounds is text, which reads sort by. */
export const EARLIER = typeOf(
	PARCEL,
	{ weight: z.string(), content: z.string().optional() },
	{ properties: { weight: LinkRelations.NAME.rel, content }, edges, sortColumns: { weight: "TEXT" } },
);
/** The earlier parcel with a note it needn't state, so a parcel of the earlier shape fits it. */
export const NOTED = typeOf(
	PARCEL,
	{ weight: z.string(), note: z.string().optional(), content: z.string().optional() },
	{ properties: { weight: LinkRelations.NAME.rel, note: LinkRelations.DESCRIPTION.rel, content }, edges, sortColumns: { weight: "TEXT" } },
);
/** A parcel whose weight in pounds is a number. */
export const MIDDLE = typeOf(PARCEL, { weight: z.number(), content: z.string().optional() }, { properties: { weight: LinkRelations.NAME.rel, content }, edges });
/** A parcel whose mass in kilograms is a number, which reads sort by. A parcel written in this shape derives its id from its mass, and one written before keeps the id it has. */
export const DECLARED = typeOf(
	PARCEL,
	{ mass: z.number(), content: z.string().optional() },
	{ properties: { mass: LinkRelations.NAME.rel, content }, edges, sortColumns: { mass: "NUMERIC" }, identity: [{ key: ["mass"] }] },
);

const [NUMBERED, IN_KILOGRAMS] = ["A parcel states its weight as a number", "A parcel states its mass in kilograms"];
/** The updates that lead from each earlier shape to the next. */
export const UPDATES: readonly TRecordUpdate[] = [
	{ outcome: NUMBERED, from: EARLIER, next: (parcel) => ({ ...parcel, weight: Number(parcel.weight) }) },
	{ outcome: IN_KILOGRAMS, from: MIDDLE, next: (parcel) => ({ ...parcel, weight: undefined, mass: Number(parcel.weight) / 2 }) },
];
/** What holds once both updates end. */
export const OUTCOME = `${NUMBERED}, then ${IN_KILOGRAMS}`;

export const PERMIT = "Permit";
/** Returns the declaration of a permit, whose records keep a document a key signed, with the fields and properties a version adds. */
export const permitOf = (fields: z.ZodRawShape, properties: THypermediaTopology["properties"]) =>
	typeOf(
		PERMIT,
		{ signed: z.string().optional(), ...fields },
		{ properties: { signed: { ...content, mediaType: MEDIA_TYPE.json, kind: SIGNED_BODY_KIND }, ...properties }, edges: { [HAS_BODY]: OWNED_BODY } },
	);

/** Returns the parcel `n` in the earlier shape. */
export const parcel = (n: number, weight = String(n)): TNode => ({
	"@type": PARCEL,
	id: `parcel-${String(n).padStart(4, "0")}`,
	weight,
	generatedAtTime: AT,
	accessLevel: n % 2 === 0 ? Access.unrestricted : Access.confidential,
	...(n < 3 ? { content: `# Parcel ${n}`, [ABOUT]: referenceTo(DEPOT, "north") } : {}),
});

/** Every type a store of the suite declares beside `types`. */
export const withSuiteTypes = (types: readonly TDomainDefinition[]): TDomainDefinition[] => [...WRITER_DEFINITIONS, bodyDomainDefinition, depot, ...types];

let activities = 0;
/** What the updates of the suite read of the instance that runs them, which logs through `info` and keeps `files`, or none. */
export const updateContext = (updates: readonly TStatedUpdate[], info: (said: string) => void, files = filesIn(undefined)): Omit<TUpdateContext, "definitions"> => ({
	updates: () => Promise.resolve(updates),
	files,
	started: (description) => {
		const work = { description, seqPath: [0, -1, ++activities] };
		return backgroundRecord(TEST_ACTUALITY, work, testStepRecord("0"), { accessLevel: Access.confidential, performedBy: "did:key:updater" }, AT);
	},
	now: () => UPDATED_AT,
	logger: { info },
});

/** The updates of the suite, which end their process as they reach the parcel `n`, as a kill between two pages does. */
export const killedAt = (n: number): readonly TRecordUpdate[] =>
	UPDATES.map((update) => ({
		...update,
		next: (each, ...given) => {
			if (each.id === parcel(n).id) process.kill(process.pid, "SIGKILL");
			return update.next(each, ...given);
		},
	}));
