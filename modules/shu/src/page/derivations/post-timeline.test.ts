import { describe, expect, it } from "vitest";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { TurnContextSchema } from "@haibun/core/lib/conversation/domains/conversation.js";
import type { TPostTimeline, TPostTimelineEntry } from "../../domains/post-timeline.js";
import { FIRST_PAGE_AT_LEAST, olderAppended, pageLink, postHeaderOf, readingOf, replyLink, shownTallies, tallyLink, timelineCollection, timelineTree } from "./post-timeline.js";

const CONTROLS = { read: "S-read", reply: "S-reply", react: "S-react", undo: "S-undo" };
const post = (id: string, extra: Partial<TPostTimelineEntry> = {}): TPostTimelineEntry => ({
	id,
	persistedAs: "Post",
	author: { id: "actor-a", name: "a", origin: "https://a.example" },
	published: "2026-11-27T10:00:00.000Z",
	text: id,
	accessLevel: Access.public,
	replies: 0,
	tallies: [],
	...extra,
});
const timeline = (entries: TPostTimelineEntry[], before?: string): TPostTimeline => ({ entries, controls: CONTROLS, ...(before === undefined ? {} : { before }) });

describe("a post timeline", () => {
	it("places a reply under the post it replies to on the page, and roots a reply to a post off the page", () => {
		const tree = timelineTree([post("p1"), post("r1", { inReplyTo: "p1" }), post("r2", { inReplyTo: "gone" })]);
		expect(tree.map(({ item, replies }) => [item.id, replies.map((reply) => reply.item.id)])).toEqual([
			["p1", ["r1"]],
			["r2", []],
		]);
	});

	it("shows a Like and a boost on each post, then the post's other tallies", () => {
		const shown = shownTallies([
			{ kind: "🎉", label: "🎉", count: 2 },
			{ kind: "announce", label: "Boost", count: 1, mine: "boost-1" },
		]);
		expect(shown).toEqual([
			{ kind: "like", label: "Like", count: 0 },
			{ kind: "announce", label: "Boost", count: 1, mine: "boost-1" },
			{ kind: "🎉", label: "🎉", count: 2 },
		]);
	});

	it("reacts with a tally's kind, and undoes the reader's own reaction", () => {
		expect(tallyLink(CONTROLS, post("p1"), { kind: "like" })).toEqual({ method: "S-react", params: { note: "p1", kind: "like" }, asks: "act" });
		expect(tallyLink(CONTROLS, post("p1"), { kind: "like", mine: "like-1" })).toEqual({ method: "S-undo", params: { reaction: "like-1" }, asks: "act" });
	});

	it("replies where the post names, in a context the conversation's question takes", () => {
		const link = replyLink(CONTROLS, post("p1", { replyTo: { target: "actor-b", accessLevel: Access.public } }), "hi");
		expect(link).toEqual({
			method: "S-reply",
			params: { prompt: "hi", target: "actor-b", accessLevel: Access.public, context: { patterns: [], viewLd: [], session: "p1", inReplyTo: "p1" } },
			asks: "act",
		});
		expect(TurnContextSchema.parse(link.params?.context)).toEqual(link.params?.context);
		expect(() => replyLink(CONTROLS, post("p2"), "hi")).toThrow(/p2 doesn't name where a reply to it is sent/);
	});

	it("reads pages of at least the first page's count, before the cursor of the page shown", () => {
		const reading = readingOf(timeline([post("p1")]));
		expect(reading.count).toBe(FIRST_PAGE_AT_LEAST);
		expect(pageLink(reading, undefined)).toEqual({ method: "S-read", params: { count: FIRST_PAGE_AT_LEAST }, asks: "read" });
		expect(pageLink(reading, "t1")).toEqual({ method: "S-read", params: { count: FIRST_PAGE_AT_LEAST, before: "t1" }, asks: "read" });
	});

	it("appends an older page once per post, and takes its cursor", () => {
		const appended = olderAppended(timeline([post("p1"), post("p2")], "t2"), timeline([post("p2"), post("p3")]));
		expect(appended.entries.map((entry) => entry.id)).toEqual(["p1", "p2", "p3"]);
		expect(appended.before).toBeUndefined();
	});

	it("states the timeline as an ordered collection of its posts", () => {
		const collection = timelineCollection([post("p1"), post("r1", { inReplyTo: "p1" })]);
		expect(collection).toMatchObject({ totalItems: 2, orderedItems: [{ "@id": "p1" }, { "@id": "r1", inReplyTo: "p1" }] });
	});
});

describe("a post's header", () => {
	it("names the post, its author and its group by the record types the timeline states, with the post's access level", () => {
		const group = { id: "g1", name: "Garden", persistedAs: "Group" };
		expect(postHeaderOf(post("p1", { author: { id: "actor-a", name: "a", origin: "https://a.example", persistedAs: "Person" }, group, accessLevel: Access.private }))).toEqual({
			post: { persistedAs: "Post", id: "p1" },
			author: { persistedAs: "Person", id: "actor-a" },
			group: { address: { persistedAs: "Group", id: "g1" }, name: "Garden" },
			level: Access.private,
		});
	});

	it("names an author the application doesn't hold by its name alone", () => {
		expect(postHeaderOf(post("p1"))).toMatchObject({ author: undefined, group: undefined });
	});
});
