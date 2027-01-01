/**
 * The primitive that reaches each property of a type.
 *
 * A primitive reaches some of a type's properties and not others. A reader who isn't shown which primitive reaches a
 * property uses the primitive they already know. They read its result as complete. A search that doesn't read a
 * field doesn't return a match for that field. It doesn't state that it skipped the field. querySurface computes the
 * primitive that reaches each property from the type's declaration.
 */
import { MAKER } from "./domain-topology.js";
import { MADE_HERE } from "./record-identity.js";
import { describe, it, expect } from "vitest";
import * as z from "zod";
import { Access, LinkRelations, type THypermediaTopology } from "./resources.js";
import { REACHED_BY, assertDeclaredEdge, isVocabularyEdge, pointsThrough, querySurface } from "./hypermedia.js";
import { undeclaredEdgeRefusal } from "./query-surface.js";

const MessageSchema = z.object({ messageId: z.string(), subject: z.string(), folder: z.string(), unread: z.boolean(), generatedAtTime: z.date() });
const topology: THypermediaTopology = {
	persistedAs: "Message",
	identity: MADE_HERE,
	accessLevel: Access.confidential,
	id: "messageId",
	properties: {
		messageId: LinkRelations.IDENTIFIER.rel,
		subject: LinkRelations.NAME.rel,
		folder: LinkRelations.CONTEXT.rel,
		unread: LinkRelations.TAG.rel,
		generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel,
	},
	edges: { from: { range: "Person", maker: MAKER.source }, attachment: { range: "File" } },
};
const message = { schema: MessageSchema, topology };

describe("what a type offers a reader", () => {
	it("states the relations a reference read takes and the type at each relation's other end", () => {
		// A reader names the person and the relation `from` to find the messages that person sent.
		expect(querySurface(message).references).toEqual({ attachment: ["File"], from: ["Person"] });
		expect(pointsThrough(querySurface(message))).toEqual(["attachment (File)", "from (Person)"]);
	});

	it("states every type in a relation's range when the range lists more than one", () => {
		const forwarded = { schema: MessageSchema, topology: { ...topology, edges: { ...topology.edges, from: { range: ["Person", "Mailbox"], maker: MAKER.source } } } };
		expect(querySurface(forwarded).references.from).toEqual(["Person", "Mailbox"]);
		expect(pointsThrough(querySurface(forwarded))).toEqual(["attachment (File)", "from (Person | Mailbox)"]);
	});

	it("states a bounded value as one a filter compares", () => {
		expect(querySurface(message).properties.unread).toEqual([REACHED_BY.filter]);
	});

	it("states a text property as one a search reads", () => {
		expect(querySurface(message).properties.subject).toEqual([REACHED_BY.search]);
	});

	it("states a property reached both ways as both, so a reader picks rather than guesses", () => {
		// A filter compares a folder, and a reader also names a folder in text. A reader shown only one of the two
		// primitives uses it for both reads and takes its result as complete.
		expect(querySurface(message).properties.folder?.slice().sort()).toEqual([REACHED_BY.filter, REACHED_BY.search]);
	});

	it("doesn't state a primitive for a relation, since a relation is read by naming the record at its other end", () => {
		expect(querySurface(message).properties.from).toBeUndefined();
	});

	it("states the id as one a filter compares, so the start of an id reads the records it names", () => {
		expect(querySurface(message).properties.messageId).toEqual([REACHED_BY.filter]);
	});
});

describe("the edges a type's records hold", () => {
	it("holds an edge its topology declares, and a relation of the shared vocabulary that reaches an IRI", () => {
		expect(() => assertDeclaredEdge(querySurface(message), "from")).not.toThrow();
		expect(isVocabularyEdge(LinkRelations.AUTHOR.rel)).toBe(true);
		expect(() => assertDeclaredEdge(querySurface(message), LinkRelations.AUTHOR.rel)).not.toThrow();
	});

	it("refuses an edge its topology doesn't declare and the vocabulary doesn't hold, naming the edges it declares", () => {
		expect(isVocabularyEdge("wroteBy")).toBe(false);
		expect(isVocabularyEdge(LinkRelations.NAME.rel), "a relation that reaches a literal isn't an edge").toBe(false);
		expect(() => assertDeclaredEdge(querySurface(message), "wroteBy")).toThrow(undeclaredEdgeRefusal("Message", "wroteBy", ["from", "attachment"]));
	});
});
