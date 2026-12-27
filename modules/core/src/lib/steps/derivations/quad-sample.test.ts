import { describe, expect, it } from "vitest";
import { LinkRelations, Access } from "../../domains/resources.js";
import { OUTGOING_EDGE_LIMIT, type TQuad } from "../domains/quad-types.js";
import { sliceQuadsPerType, statedEdgeOrder } from "./quad-sample.js";

const TYPE = "Part";
const SORT = "generatedAtTime";
const declared = () => ({ defaultSort: SORT });

/** The quads of a record of TYPE begun at `at`, part of `parent` where one is named. */
const record = (subject: string, at: number, parent?: string): TQuad[] => [
	{ accessLevel: Access.private, subject, predicate: SORT, object: new Date(at).toISOString(), namedGraph: TYPE, timestamp: at },
	...(parent === undefined
		? []
		: [{ accessLevel: Access.private, subject, predicate: LinkRelations.PART_OF.rel, object: parent, objectType: TYPE, namedGraph: TYPE, timestamp: at }]),
];

/** A whole of two parts, each of three leaves, written in the order a run of them writes them: each part and its leaves
 *  before the next part. */
const tree = (): TQuad[] => [
	...record("whole", 0),
	...record("part-1", 1, "whole"),
	...[2, 3, 4].flatMap((at) => record(`leaf-1-${at}`, at, "part-1")),
	...record("part-2", 5, "whole"),
	...[6, 7, 8].flatMap((at) => record(`leaf-2-${at}`, at, "part-2")),
];

describe("the fields a sample states of each record", () => {
	it("states the fields the read names, beside every edge and the record's link, and keeps the label a field it doesn't state gives", () => {
		const link = { accessLevel: Access.private, subject: "part-1", predicate: "_links", object: { self: "urn:part-1" }, namedGraph: TYPE, timestamp: 1 };
		const name = { accessLevel: Access.private, subject: "part-1", predicate: "name", object: "the whole's part", namedGraph: TYPE, timestamp: 1 };
		const { quads } = sliceQuadsPerType([...record("whole", 0), ...record("part-1", 1, "whole"), name, link], { perTypeLimit: 10 }, [], declared, () => [SORT]);
		expect([...new Set(quads.filter((q) => q.subject === "part-1").map(({ predicate }) => predicate))].sort(), "the named field, the edge and the link").toEqual([
			"_links",
			SORT,
			"isPartOf",
		]);
		expect(
			quads.some((q) => q.predicate === "name"),
			"the field the read doesn't name doesn't ride along",
		).toBe(false);
	});
});

describe("a sample of a type's records", () => {
	it("holds each record after the record it is part of, and the records that have parts before the leaves of one depth", () => {
		const [cluster] = sliceQuadsPerType(tree(), { perTypeLimit: 4 }, [], declared).clusters;
		expect(cluster?.sampledSubjects, "the whole, its parts, then the latest leaf by the declared sort").toEqual(["whole", "part-2", "part-1", "leaf-2-8"]);
	});

	it("orders a type whose records aren't parts of one another by its declared sort, the latest first", () => {
		const [cluster] = sliceQuadsPerType(
			[1, 2, 3].flatMap((at) => record(`flat-${at}`, at)),
			{ perTypeLimit: 2 },
			[],
			declared,
		).clusters;
		expect(cluster?.sampledSubjects).toEqual(["flat-3", "flat-2"]);
		expect(cluster?.omittedUnder).toBeUndefined();
	});

	it("counts the records it leaves out under the record it holds that they are part of", () => {
		const [cluster] = sliceQuadsPerType(tree(), { perTypeLimit: 4 }, [], declared).clusters;
		expect(cluster?.omittedCount).toBe(5);
		expect(cluster?.omittedUnder).toEqual({ "part-1": 3, "part-2": 2 });
	});

	it("holds a record that is part of one the store doesn't hold after every record of the held hierarchy", () => {
		const [cluster] = sliceQuadsPerType([...record("orphan", -1, "absent"), ...tree()], { perTypeLimit: 3 }, [], declared).clusters;
		expect(cluster?.sampledSubjects).toEqual(["whole", "part-2", "part-1"]);
		expect(cluster?.omittedUnder, "the sample doesn't hold the orphan's parent").toEqual({ "part-1": 3, "part-2": 3 });
	});

	it("holds records whose containment returns to itself after every record of the held hierarchy", () => {
		const [cluster] = sliceQuadsPerType([...record("loop-a", 10, "loop-b"), ...record("loop-b", 11, "loop-a"), ...tree()], { perTypeLimit: 11 }, [], declared).clusters;
		expect(cluster?.sampledSubjects.slice(-2)).toEqual(["loop-b", "loop-a"]);
	});

	it("doesn't state omitted records under a record where it holds every record", () => {
		const [cluster] = sliceQuadsPerType(tree(), { perTypeLimit: 100 }, [], declared).clusters;
		expect(cluster?.omittedUnder).toBeUndefined();
	});

	it("derives displayLabels from declared title property, through edge, and property rels, falling back to id", () => {
		const quads: TQuad[] = [
			{ accessLevel: Access.private, subject: "https://example.org/items/1", predicate: "name", object: "First Item", namedGraph: "Item", timestamp: 1 },
			{ accessLevel: Access.private, subject: "https://example.org/items/2", predicate: "label", object: "Explicit Label", namedGraph: "Note", timestamp: 2 },
			{ accessLevel: Access.private, subject: "https://example.org/items/2", predicate: "body", object: "Ignored Body", namedGraph: "Note", timestamp: 2 },
			{
				accessLevel: Access.private,
				subject: "https://example.org/reviews/1",
				predicate: "item",
				object: "https://example.org/items/1",
				objectType: "Item",
				namedGraph: "Review",
				timestamp: 3,
			},
			{ accessLevel: Access.private, subject: "https://example.org/plain/1", predicate: "tag", object: "x", namedGraph: "Plain", timestamp: 4 },
		];
		const decls: Record<string, ReturnType<Parameters<typeof sliceQuadsPerType>[3]>> = {
			Item: { defaultSort: "id", title: { key: "name", through: false }, rels: { name: LinkRelations.NAME.rel, label: LinkRelations.LABEL.rel } },
			Note: { defaultSort: "id", rels: { body: LinkRelations.CONTENT.rel, label: LinkRelations.LABEL.rel } },
			Review: { defaultSort: "id", title: { key: "item", through: true }, rels: {} },
			Plain: { defaultSort: "id", rels: { tag: LinkRelations.TAG.rel } },
		};
		const { clusters } = sliceQuadsPerType(quads, { perTypeLimit: 10 }, [], (t) => decls[t]);
		const labelFor = (type: string, subject: string) => clusters.find((c) => c.type === type)?.displayLabels[subject];
		expect(labelFor("Item", "https://example.org/items/1")).toBe("First Item");
		expect(labelFor("Note", "https://example.org/items/2")).toBe("Explicit Label");
		expect(labelFor("Review", "https://example.org/reviews/1")).toBe("First Item");
		expect(labelFor("Plain", "https://example.org/plain/1")).toBe("https://example.org/plain/1");
	});
});

describe("the edges a sample states of each record", () => {
	it("are the first by relation up to the limit, each record's bound its own, and the cluster counts the rest", () => {
		const edges = (subject: string, predicate: string, count: number): TQuad[] =>
			Array.from({ length: count }, (_, n) => ({ accessLevel: Access.private, subject, predicate, object: `${predicate}-${n}`, objectType: TYPE, namedGraph: TYPE, timestamp: 1 }));
		const over = [...record("over", 1), ...edges("over", "relation", 3), ...edges("over", "cites", OUTGOING_EDGE_LIMIT)];
		const { quads, clusters } = sliceQuadsPerType([...over, ...record("at", 2), ...edges("at", "relation", OUTGOING_EDGE_LIMIT)], { perTypeLimit: 10 }, [], declared);
		const stated = (id: string) => quads.filter(({ subject, objectType }) => subject === id && objectType !== undefined);
		expect([...new Set(stated("over").map(({ predicate }) => predicate))]).toEqual(["cites"]);
		expect([stated("over").length, stated("at").length]).toEqual([OUTGOING_EDGE_LIMIT, OUTGOING_EDGE_LIMIT]);
		expect(clusters[0]?.omittedEdges).toEqual({ over: 3 });
	});

	it("are each stated and counted once, where the record also holds the edge as a field", () => {
		const field = { accessLevel: Access.private, subject: "part", predicate: "within", object: "whole", namedGraph: TYPE, timestamp: 1 };
		const surface = { label: TYPE, properties: {}, references: { within: [TYPE] }, rels: { within: LinkRelations.PART_OF.rel } };
		const { quads } = sliceQuadsPerType([field, { ...field, objectType: TYPE }], { perTypeLimit: 10 }, [], () => ({ defaultSort: SORT, surface }));
		expect(quads).toEqual([{ ...field, objectType: TYPE }]);
	});

	it("are first those that place the record: the whole, what precedes it, what it replies to and its parties, each as its type declares the edge", () => {
		const rels = { chapterOf: LinkRelations.PART_OF.rel, zAuthor: LinkRelations.AUTHOR.rel, relation: LinkRelations.IS_RELATED_TO.rel };
		const edges = ["cites", "zAuthor", "relation", LinkRelations.IN_REPLY_TO.rel, LinkRelations.PRECEDED_BY.rel, "chapterOf"];
		expect(statedEdgeOrder(edges, [{ rels }])).toEqual(["chapterOf", LinkRelations.PRECEDED_BY.rel, LinkRelations.IN_REPLY_TO.rel, "zAuthor", "cites", "relation"]);
	});
});
