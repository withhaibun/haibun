import { MEDIA_TYPE } from "../../domains/media-types.js";
import { describe, it, expect } from "vitest";
import { OPEN_TEST_LEVELS, storeDeclaring, TEST_LEVELS } from "../../test/declared-types.js";
import * as z from "zod";
import { GraphQuerySchema, MAX_REACHING_RECORDS, type TGraphQuery, pageBound } from "../../steps/domains/quad-types.js";
import { curieOf, referenceTo } from "../domains/unit.js";
import { bodiesByMediaType } from "./body-reads.js";
import { OWNED_WITHOUT_NAMED_REFUSAL, recordKeyOf } from "../derivations/read-records.js";
import {
	heldLevels,
	heldLevelOf,
	outgoingEdgeLimitRefusal,
	outgoingEdgesOf,
	readOverLimitRefusal,
	readUpTo,
	recordsWithEdges,
	recordWithEdges,
	requireRecord,
	unitOf,
	type TRecordReader,
} from "./record-reads.js";
import { Access, AccessQuery } from "../../domains/resources.js";
import { heldLevelMissingRefusal } from "../derivations/write-levels.js";

const [NOTE, RESOURCE, SELECTOR, BODY] = ["Note", "SpecificResource", "TextQuoteSelector", "Body"];
/** A Note owns its Body and the SpecificResource it anchors, which owns its selector. */
const store = () =>
	storeDeclaring(
		{
			[NOTE]: {
				edges: {
					hasBody: {
						ranges: [BODY],
						owns: true,
						reference: false,
						functional: false,
						boundsLevel: false,
						recallBy: false,
						attributesWriter: false,
						observesActuality: false,
						composed: false,
					},
					target: {
						ranges: [RESOURCE],
						owns: true,
						reference: false,
						functional: false,
						boundsLevel: false,
						recallBy: false,
						attributesWriter: false,
						observesActuality: false,
						composed: false,
					},
				},
			},
			[RESOURCE]: {
				edges: {
					hasSelector: {
						ranges: [SELECTOR],
						owns: true,
						reference: false,
						functional: false,
						boundsLevel: false,
						recallBy: false,
						attributesWriter: false,
						observesActuality: false,
						composed: false,
					},
				},
			},
			[SELECTOR]: {},
			[BODY]: {},
		},
		TEST_LEVELS,
	);
const NOTE_UNIT = {
	"@type": NOTE,
	id: "n-1",
	accessLevel: Access.private,
	hasBody: { id: "n-1-body", accessLevel: Access.private, content: "the text", mediaType: MEDIA_TYPE.plain },
	target: { id: "r-1", accessLevel: Access.private, hasSelector: { id: "s-1", accessLevel: Access.private, exact: "a passage" } },
};

describe("a read of a unit", () => {
	it("returns the record with each record it owns embedded under its edge, transitively, in one read", async () => {
		const held = store();
		await held.create(NOTE_UNIT);
		expect(await unitOf(held, NOTE, "n-1", AccessQuery.all)).toMatchObject({
			id: "n-1",
			hasBody: [{ id: "n-1-body", content: "the text" }],
			target: [{ id: "r-1", hasSelector: [{ id: "s-1", exact: "a passage" }] }],
		});
	});

	it("is the vertex of a record read with its edges, so a view reads its bodies' text from it", async () => {
		const held = store();
		await held.create(NOTE_UNIT);
		expect((await recordWithEdges(held, NOTE, "n-1", AccessQuery.all))?.vertex).toMatchObject({ hasBody: [{ id: "n-1-body", content: "the text" }] });
	});

	it("is refused for a read that doesn't name its records", async () => {
		await expect(store().readRecords(GraphQuerySchema.parse({ accessLevel: AccessQuery.all, label: NOTE, owned: true, bound: pageBound(1) }))).rejects.toThrow(
			OWNED_WITHOUT_NAMED_REFUSAL,
		);
	});
});

const [SOURCE, TARGET, MEMO, MESSAGE] = ["Source", "Target", "Memo", "Message"];

/** Returns a reader that reads through `store` and holds each query it reads. */
const watched = (store: TRecordReader): TRecordReader & { reads: TGraphQuery[] } => {
	const reads: TGraphQuery[] = [];
	return { reads, readRecords: (query) => (reads.push(query), store.readRecords(query)) };
};

describe("a read of a record's outgoing edges", () => {
	it("reads the edges of the relations it names alone, and no field of the records they reach", async () => {
		const held = storeDeclaring({ [SOURCE]: { relations: { refers: [TARGET], cites: [TARGET] } }, [TARGET]: {} }, TEST_LEVELS);
		for (const id of ["t-1", "t-2"]) await held.create({ accessLevel: Access.private, "@type": TARGET, id });
		await held.create({ accessLevel: Access.private, "@type": SOURCE, id: "s-1", refers: referenceTo(TARGET, "t-1"), cites: referenceTo(TARGET, "t-2") });
		const reader = watched(held);
		const edges = await outgoingEdgesOf(reader, { label: SOURCE, id: "s-1" }, ["refers"], AccessQuery.all);
		expect(edges.map(({ type, target }) => [type, target.id])).toEqual([["refers", "t-1"]]);
		expect(reader.reads).toMatchObject([{ referencedBy: { label: SOURCE, id: "s-1", via: ["refers"] }, fields: [] }]);
	});

	it("is refused where the record reaches more records than the read returns, below the count's ceiling", async () => {
		const held = storeDeclaring({ [SOURCE]: { relations: { refers: [TARGET] } }, [TARGET]: {} }, TEST_LEVELS);
		const targets = Array.from({ length: 201 }, (_, n) => `t-${n}`);
		for (const id of targets) await held.create({ accessLevel: Access.private, "@type": TARGET, id });
		await held.create({ accessLevel: Access.private, "@type": SOURCE, id: "s-1", refers: targets.map((id) => referenceTo(TARGET, id)) });
		await expect(outgoingEdgesOf(held, { label: SOURCE, id: "s-1" }, ["refers"], AccessQuery.all)).rejects.toThrow(outgoingEdgeLimitRefusal("Source", "s-1", "201", 200));
	});
});

describe("a read of several records with their edges", () => {
	const sources = async () => {
		const held = storeDeclaring({ [SOURCE]: { relations: { refers: [TARGET], cites: [TARGET] } }, [TARGET]: {} }, TEST_LEVELS);
		for (const id of ["t-1", "t-2"]) await held.create({ accessLevel: Access.private, "@type": TARGET, id });
		await held.create({
			accessLevel: Access.private,
			"@type": SOURCE,
			id: "s-1",
			refers: [referenceTo(TARGET, "t-1"), referenceTo(TARGET, "t-2")],
			cites: referenceTo(TARGET, "t-1"),
		});
		await held.create({ accessLevel: Access.private, "@type": SOURCE, id: "s-2", refers: referenceTo(TARGET, "t-1") });
		await held.create({ accessLevel: Access.private, "@type": SOURCE, id: "s-3" });
		return held;
	};
	const named = ["s-1", "s-2", "s-3", "absent"].map((id) => ({ label: SOURCE, id }));

	it("returns each held record's unit and edges as recordWithEdges returns them, in one read of the type and one read of the edges", async () => {
		const reader = watched(await sources());
		const read = await recordsWithEdges(reader, named, AccessQuery.all);
		expect(reader.reads.map((query) => Object.keys(query).find((key) => key === "named" || key === "reachedFrom"))).toEqual(["named", "reachedFrom"]);
		expect([...read.keys()]).toEqual(["s-1", "s-2", "s-3"].map((id) => recordKeyOf(SOURCE, id)));
		for (const id of ["s-1", "s-2", "s-3"]) {
			const one = await recordWithEdges(reader, SOURCE, id, AccessQuery.all);
			expect(read.get(recordKeyOf(SOURCE, id)), id).toEqual({ vertex: one?.vertex, edges: one?.edges });
		}
		expect(read.get(recordKeyOf(SOURCE, "s-1"))?.edges.map(({ type, target }) => [type, target.id])).toEqual([
			["cites", "t-1"],
			["refers", "t-1"],
			["refers", "t-2"],
		]);
	});

	it(`reads the edges of each ${MAX_REACHING_RECORDS} records in their own read`, async () => {
		const reader = watched(await sources());
		const many = Array.from({ length: MAX_REACHING_RECORDS + 1 }, (_, n) => ({ label: SOURCE, id: n === 0 ? "s-1" : `absent-${n}` }));
		const read = await recordsWithEdges(reader, many, AccessQuery.all);
		expect(reader.reads.filter((query) => query.reachedFrom !== undefined).map((query) => query.reachedFrom?.records.length)).toEqual([MAX_REACHING_RECORDS, 1]);
		expect([...read.keys()]).toEqual([recordKeyOf(SOURCE, "s-1")]);
	});
});

describe("readUpTo", () => {
	const TIMES = [
		["m-1", "03"],
		["m-2", "02"],
		["m-3", "01"],
	] as const;
	const memos = async () => {
		const held = storeDeclaring({ [MEMO]: { filters: ["generatedAtTime"] } }, TEST_LEVELS);
		for (const [id, minute] of TIMES) await held.create({ accessLevel: Access.private, "@type": MEMO, id, generatedAtTime: `2026-01-01T00:${minute}:00.000Z` });
		return held;
	};

	it("reads an ascending read of one type after ids from the empty id, in the order of the ids", async () => {
		const reader = watched(await memos());
		const read = await readUpTo(reader, { accessLevel: AccessQuery.all, label: MEMO, sortOrder: "asc" }, 3);
		expect(read.map(({ id }) => id)).toEqual(["m-1", "m-2", "m-3"]);
		expect(reader.reads.map(({ after }) => after)).toEqual([""]);
	});

	it("reads any other read from its offset, in its sort", async () => {
		const reader = watched(await memos());
		expect((await readUpTo(reader, { accessLevel: AccessQuery.all, label: MEMO }, 3)).map(({ id }) => id)).toEqual(["m-1", "m-2", "m-3"]);
		expect((await readUpTo(reader, { accessLevel: AccessQuery.all, label: MEMO, sortBy: "generatedAtTime", sortOrder: "asc" }, 3)).map(({ id }) => id)).toEqual([
			"m-3",
			"m-2",
			"m-1",
		]);
		expect(reader.reads.map(({ after, offset }) => ({ after, offset }))).toEqual([
			{ after: undefined, offset: 0 },
			{ after: undefined, offset: 0 },
		]);
	});

	it("is refused where the store holds more records of the read than its bound", async () => {
		await expect(readUpTo(await memos(), { accessLevel: AccessQuery.all, label: MEMO, sortOrder: "asc" }, 2)).rejects.toThrow(readOverLimitRefusal(MEMO, 2));
	});
});

describe("requireRecord", () => {
	const MemoSchema = z.object({ id: z.string() }).passthrough();
	it("returns the record the store holds, and throws the missing text where it doesn't hold it", async () => {
		const held = storeDeclaring({ [MEMO]: { schema: MemoSchema } }, TEST_LEVELS);
		await held.create({ accessLevel: Access.private, "@type": MEMO, id: "m-1" });
		expect(await requireRecord(held, { label: MEMO, schema: MemoSchema }, "m-1", "m-1 is missing", AccessQuery.all)).toMatchObject({ id: "m-1" });
		await expect(requireRecord(held, { label: MEMO, schema: MemoSchema }, "m-2", "m-2 is missing", AccessQuery.all)).rejects.toThrow("m-2 is missing");
	});
});

describe("the level a store holds a record at", () => {
	it("is the level the record was written at, which a writer that changes it states, and is absent for a record the store doesn't hold", async () => {
		const held = storeDeclaring({ [MEMO]: {} }, OPEN_TEST_LEVELS);
		await held.create({ accessLevel: Access.opened, "@type": MEMO, id: "m-1" });
		expect(await heldLevelOf(held, { label: MEMO, id: "m-1" })).toBe(Access.opened);
		expect(
			await heldLevels(held, [
				{ label: MEMO, id: "m-1" },
				{ label: MEMO, id: "m-2" },
			]),
		).toEqual(new Map([[curieOf({ label: MEMO, id: "m-1" }), Access.opened]]));
		await expect(heldLevelOf(held, { label: MEMO, id: "m-2" })).rejects.toThrow(heldLevelMissingRefusal({ label: MEMO, id: "m-2" }));
	});
});

describe("bodiesByMediaType", () => {
	it("reads the units of the named records in one read, and returns each text by the id the record's type identifies it by", async () => {
		const held = storeDeclaring(
			{
				[MESSAGE]: {
					id: "messageKey",
					edges: {
						hasBody: {
							ranges: [BODY],
							owns: true,
							reference: false,
							functional: false,
							boundsLevel: false,
							recallBy: false,
							attributesWriter: false,
							observesActuality: false,
							composed: false,
						},
					},
				},
				[BODY]: {},
			},
			TEST_LEVELS,
		);
		for (const key of ["k-1", "k-2"])
			await held.create({
				accessLevel: Access.private,
				"@type": MESSAGE,
				messageKey: key,
				hasBody: { accessLevel: Access.private, id: `${key}-body`, content: `the text of ${key}`, mediaType: MEDIA_TYPE.plain },
			});
		const reader = watched(held);
		expect(await bodiesByMediaType(reader, MESSAGE, ["k-1", "k-2", "k-3"], MEDIA_TYPE.plain)).toEqual(
			new Map([
				["k-1", "the text of k-1"],
				["k-2", "the text of k-2"],
			]),
		);
		expect(reader.reads).toHaveLength(1);
	});
});
