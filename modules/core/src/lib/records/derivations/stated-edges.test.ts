import { describe, expect, it } from "vitest";
import { LinkRelations } from "../../domains/resources.js";
import { firstEdges, statedEdgeOrder } from "./stated-edges.js";

const rels = { chapterOf: LinkRelations.PART_OF.rel, zAuthor: LinkRelations.AUTHOR.rel, relation: LinkRelations.IS_RELATED_TO.rel };

describe("the edges a read states of a record", () => {
	it("are first those that place the record: the whole, what precedes it, what it replies to and its parties, each as its type declares the edge", () => {
		const edges = ["cites", "zAuthor", "relation", LinkRelations.IN_REPLY_TO.rel, LinkRelations.PRECEDED_BY.rel, "chapterOf"];
		expect(statedEdgeOrder(edges, [{ rels }])).toEqual(["chapterOf", LinkRelations.PRECEDED_BY.rel, LinkRelations.IN_REPLY_TO.rel, "zAuthor", "cites", "relation"]);
	});

	it("are those the record holds, in the order held, where it holds no more than a read takes", () => {
		const held = ["cites", "chapterOf"];
		expect(firstEdges(held, (rel) => rel, { rels }, 2)).toEqual({ first: held, rest: [] });
	});

	it("are the first a read takes in that order where the record holds more, each relation's in the order held, with the rest apart", () => {
		const held = [
			{ rel: "cites", to: "b" },
			{ rel: "cites", to: "a" },
			{ rel: "about", to: "c" },
			{ rel: "chapterOf", to: "whole" },
		];
		const { first, rest } = firstEdges(held, ({ rel }) => rel, { rels }, 3);
		expect(first.map(({ to }) => to)).toEqual(["whole", "c", "b"]);
		expect(rest.map(({ to }) => to)).toEqual(["a"]);
	});
});
