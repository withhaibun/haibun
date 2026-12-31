/**
 * The part of a graph that is about one record: the way from the record to what it rests on, and what was made under it. Two delegations of one parent stand for
 * any two records that rest on a third, so a sibling that isn't on the way is left out.
 */
import { describe, expect, it } from "vitest";
import type { TNodeNotes } from "../../../domains/graph-model.js";
import { recordsAbout, type TGraphAbout } from "./about.js";

const edge = (from: string, to: string) => ({ from, to });
/** The owner's delegation descends from the root, a page and another page hold one each from it, and the page delegates to a turn. */
const chain = [
	edge("root", "instance"),
	edge("owned", "root"),
	edge("owned", "owner"),
	edge("paged", "owned"),
	edge("paged", "page"),
	edge("paged", "owner"),
	edge("other", "owned"),
	edge("other", "stranger"),
	edge("turned", "paged"),
	edge("turned", "turn"),
	edge("turned", "page"),
];
const about = (record: TGraphAbout, edges: Parameters<typeof recordsAbout>[1], notes: TNodeNotes = new Map()) => [...recordsAbout(record, edges, notes)].sort();

describe("the records a graph about one record holds", () => {
	it("are what leads to it, through any number of links, and all that those rest on, without what another record of the same parent holds", () => {
		expect(about({ id: "page" }, chain)).toEqual(["instance", "owned", "owner", "page", "paged", "root", "turn", "turned"]);
		expect(about({ id: "turn" }, chain), "the turn's key is reached by its own delegation").toEqual(["instance", "owned", "owner", "page", "paged", "root", "turn", "turned"]);
		expect(about({ id: "other" }, chain)).toEqual(["instance", "other", "owned", "owner", "root", "stranger"]);
	});

	it("are what the nodes that name it lead to, where a view states it on them in place of a node of its own", () => {
		const names = (id: string) => ({ title: id, lines: [], names: [{ as: "held by", record: { label: "Principal", id } }] });
		const undrawn = chain.filter(({ to }) => to !== "page");
		expect(about({ id: "page" }, undrawn, new Map([["paged", names("page")]]))).toEqual(["instance", "owned", "owner", "paged", "root", "turn", "turned"]);
	});

	it("are the record alone where no link reaches it, and end where records link to each other in a circle", () => {
		expect(about({ id: "alone" }, chain)).toEqual(["alone"]);
		expect(about({ id: "a" }, [edge("a", "b"), edge("b", "a")])).toEqual(["a", "b"]);
	});

	it("are, about who reads it, the record with the delegations that allow it and what those rest on, and neither what the record links to nor what is under them", () => {
		const linked = [...chain, edge("paged", "note"), edge("note", "author"), edge("reply", "note")];
		expect(about({ id: "note", readers: ["paged"] }, linked)).toEqual(["instance", "note", "owned", "owner", "page", "paged", "root"]);
		expect(about({ id: "note", readers: [] }, linked), "none that the page may read").toEqual(["note"]);
	});
});
