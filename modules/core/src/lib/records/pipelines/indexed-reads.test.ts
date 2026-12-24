// Tests that a read which names a value, a record or a relation reads the quads of the records it reaches through a store's indexes, and returns the page a read of every quad returns.
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { Access, AccessQuery, EDGE, LinkRelations, readableBy } from "../../domains/resources.js";
import { matchesQuadPattern, pageBound, type TGraphQuery, type TQuad, type TQuadPattern, type TSearchCondition } from "../../steps/domains/quad-types.js";
import { declaredTypes } from "../../test/declared-types.js";
import { edgeDeclarationsOf } from "../derivations/edge-declarations.js";
import { readFromRecords, recordsOfQuads } from "../derivations/read-records.js";
import { equalTo, heldAs, readQuadRecords } from "./record-reads.js";

const [NOTE, BODY] = ["Note", "Body"];
/** The records a reader without a limit reads. */
const EVERY = readableBy<never>({ ceiling: undefined }, AccessQuery.all);
const [NAME, POSITION, SENSITIVE, TAG, CREATED] = ["name", "position", "sensitive", LinkRelations.TAG.rel, LinkRelations.GENERATED_AT_TIME.rel];
const [IN_REPLY_TO, HAS_BODY] = [EDGE.inReplyTo, EDGE.hasBody];

/** A Note as ActivityStreams and schema.org name its fields: a name, a position, whether it is sensitive, its tags, the Note it replies
 *  to, and the Body it owns. A tag's schema is an array, which a quad holds as one object. */
const NoteSchema = z.object({
	id: z.string(),
	[NAME]: z.string().optional(),
	[POSITION]: z.number().optional(),
	[SENSITIVE]: z.boolean().optional(),
	[TAG]: z.array(z.string()).optional(),
	[CREATED]: z.string(),
});
const declarations = declaredTypes({
	[NOTE]: {
		schema: NoteSchema,
		filters: [NAME, POSITION, SENSITIVE, TAG],
		relations: { [IN_REPLY_TO]: [NOTE] },
		edges: edgeDeclarationsOf({ [IN_REPLY_TO]: { range: NOTE }, [HAS_BODY]: { range: BODY, owns: true } }),
	},
	[BODY]: {},
});

let written = 0;
const quad = (namedGraph: string, subject: string, predicate: string, object: unknown, objectType?: string): TQuad => ({
	namedGraph,
	subject,
	predicate,
	object,
	...(objectType === undefined ? {} : { objectType }),
	accessLevel: Access.private,
	timestamp: written++,
});
/** The quads of a Note: its fields as given, and an edge for each relation it states. */
const note = (id: string, fields: Record<string, unknown>, edges: Record<string, [string, string]> = {}): TQuad[] => [
	quad(NOTE, id, "id", id),
	quad(NOTE, id, CREATED, "2026-01-01T00:00:00.000Z"),
	...Object.entries(fields).map(([predicate, object]) => quad(NOTE, id, predicate, object)),
	...Object.entries(edges).map(([predicate, [label, to]]) => quad(NOTE, id, predicate, to, label)),
];
/** Notes that hold one text as a text, a number and a boolean, a tag whose text equals a name, and replies. */
const QUADS: TQuad[] = [
	...note("n-1", { [NAME]: "5", [POSITION]: 5, [SENSITIVE]: true, [TAG]: ["a"] }, { [HAS_BODY]: [BODY, "b-1"] }),
	...note("n-2", { [NAME]: "true", [POSITION]: 6, [SENSITIVE]: false, [TAG]: ["a", "b"] }, { [IN_REPLY_TO]: [NOTE, "n-1"] }),
	...note("n-3", { [NAME]: "a", [POSITION]: 5, [SENSITIVE]: true }, { [IN_REPLY_TO]: [NOTE, "n-1"] }),
	...note("n-4", { [NAME]: "a", [POSITION]: 7 }, { [IN_REPLY_TO]: [NOTE, "n-2"] }),
	quad(BODY, "b-1", "id", "b-1"),
	quad(BODY, "b-1", "content", "the text"),
];

/** A store's pattern read over `QUADS`, which keeps each pattern a read requests. */
function recordingRead() {
	const patterns: TQuadPattern[] = [];
	const read = (pattern: TQuadPattern): Promise<TQuad[]> => {
		patterns.push(pattern);
		return Promise.resolve(QUADS.filter((held) => matchesQuadPattern(held, pattern)));
	};
	return { read, patterns };
}

const all = { accessLevel: AccessQuery.all, bound: pageBound(100) };
const ofNotes = (filters: TSearchCondition[]): TGraphQuery => ({ ...all, label: NOTE, filters });
const idsOf = (page: { vertices: Record<string, unknown>[] }) => page.vertices.map(({ id }) => id);
/** Whether a pattern names a graph and nothing else, which reads the graph's every quad. */
const readsWholeGraph = (pattern: TQuadPattern) =>
	pattern.namedGraph !== undefined && pattern.subject === undefined && pattern.predicate === undefined && pattern.object === undefined;

describe("the values a quad may hold that a filter compares as equal to a text", () => {
	it("are the text, the number it writes as and the boolean it writes as", () => {
		expect(heldAs("5")).toEqual(["5", 5]);
		expect(heldAs("true")).toEqual(["true", true]);
		expect(heldAs("5.0"), "a number writes as 5, which isn't this text").toEqual(["5.0"]);
		expect(heldAs(""), "an empty text isn't a number").toEqual([""]);
		expect(heldAs("NaN")).toEqual(["NaN"]);
	});
});

describe("a read of a type by the value of a field or a relation", () => {
	const narrowed: Record<string, TSearchCondition[]> = {
		"a text": equalTo({ [NAME]: "a" }),
		"a text a number also writes as": equalTo({ [NAME]: "5" }),
		"a number": equalTo({ [POSITION]: "5" }),
		"a boolean": equalTo({ [SENSITIVE]: "true" }),
		"a boolean a text also writes as": equalTo({ [NAME]: "true" }),
		"a relation": equalTo({ [IN_REPLY_TO]: "n-1" }),
		"several fields": equalTo({ [POSITION]: "5", [SENSITIVE]: "true", [NAME]: "a" }),
		"a field and a relation": equalTo({ [NAME]: "a", [IN_REPLY_TO]: "n-2" }),
		"one of several values": [{ predicate: POSITION, operator: "in", value: "5", values: ["5", "7"] }],
		"a value no record holds": equalTo({ [NAME]: "absent" }),
		"a value and a comparison": [...equalTo({ [POSITION]: "5" }), { predicate: NAME, operator: "startsWith", value: "a" }],
	};
	for (const [what, filters] of Object.entries(narrowed))
		it(`by ${what} returns the page a read of every quad returns, and doesn't read the type's every quad`, async () => {
			const { read, patterns } = recordingRead();
			const page = await readQuadRecords(ofNotes(filters), read, declarations, EVERY);
			expect(page).toEqual(readFromRecords(recordsOfQuads(QUADS), ofNotes(filters), declarations));
			expect(patterns.filter(readsWholeGraph), "the reads of a whole graph").toEqual([]);
		});

	it("reads the type's every quad where the field holds a list, whose text may equal the value without a quad that holds it", async () => {
		const { read, patterns } = recordingRead();
		const page = await readQuadRecords(ofNotes(equalTo({ [TAG]: "a" })), read, declarations, EVERY);
		expect(idsOf(page), "the note whose one tag writes as the value").toEqual(["n-1"]);
		expect(patterns.filter(readsWholeGraph)).toEqual([{ namedGraph: NOTE }]);
	});

	it("reads the type's every quad where no filter names one value", async () => {
		const { read, patterns } = recordingRead();
		const filters: TSearchCondition[] = [{ predicate: NAME, operator: "contains", value: "a" }];
		expect(await readQuadRecords(ofNotes(filters), read, declarations, EVERY)).toEqual(readFromRecords(recordsOfQuads(QUADS), ofNotes(filters), declarations));
		expect(patterns).toEqual([{ namedGraph: NOTE }]);
	});
});

describe("a read of named records, of the records a record references, and of the records that reference it", () => {
	const reads: Record<string, TGraphQuery> = {
		"named records with the records they own": { ...all, label: NOTE, named: ["n-1", "n-3"], owned: true },
		"the records that reference a record": { ...all, references: { label: NOTE, id: "n-1" } },
		"the records a record references": { ...all, referencedBy: { label: NOTE, id: "n-2" } },
		"the records several records reach": {
			...all,
			reachedFrom: {
				records: [
					{ label: NOTE, id: "n-3" },
					{ label: NOTE, id: "n-4" },
				],
			},
		},
	};
	for (const [what, query] of Object.entries(reads))
		it(`of ${what} returns the page a read of every quad returns, and reads each record by its subject`, async () => {
			const { read, patterns } = recordingRead();
			expect(await readQuadRecords(query, read, declarations, EVERY)).toEqual(readFromRecords(recordsOfQuads(QUADS), query, declarations));
			expect(patterns.filter(readsWholeGraph), "the reads of a whole graph").toEqual([]);
		});
});
