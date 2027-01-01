/** What a graph states on its nodes for its reader, of any type. */
import { describe, expect, it } from "vitest";
import { CAPABILITY_LABEL } from "@haibun/core/lib/domains/actions.js";
import { Access, LinkRelations, NOTE_LABEL, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import type { TCluster, TQuad } from "@haibun/core/lib/quad-types.js";
import { DELEGATION_SAID, END_SAID, HOLDER_SAID } from "../../../domains/guide.js";
import { nodeNotes, type TNoteReader } from "./node-notes.js";

const [NOW, SOON, PAST] = ["2050-01-01T00:00:00Z", "2050-01-01T12:00:00Z", "2049-12-30T00:00:00Z"];
const { EXPIRES, REVOKED, IN_REPLY_TO } = LinkRelations;
const KEY = "did:key:zPage";
const quad = (subject: string, predicate: string, object: string, stated: Partial<TQuad> = {}): TQuad => ({
	subject,
	predicate,
	object,
	namedGraph: NOTE_LABEL,
	accessLevel: Access.confidential,
	timestamp: 0,
	...stated,
});
const cluster = (type: string, displayLabels: Record<string, string>): TCluster => ({
	type,
	totalCount: 1,
	sampledCount: 1,
	omittedCount: 0,
	sampledSubjects: Object.keys(displayLabels),
	displayLabels,
});
const reader: TNoteReader = {
	titled: ({ id }, stated) => (id === KEY ? HOLDER_SAID.browser : typeof stated === "string" ? stated : `${stated[0]} +${stated.length - 1}`),
	declared: (type) => ({ fields: { expires: EXPIRES.rel, expiresAt: EXPIRES.rel, revoked: REVOKED.rel }, ...(type === CAPABILITY_LABEL ? { title: "allowedAction" } : {}) }),
	now: Date.parse(NOW),
	instant: (at) => `on ${at}`,
	away: (at) => `away ${at}`,
};

describe("what a graph states on its nodes", () => {
	it("is the title its reader knows a record by, with the id it replaces in the reading, and nothing of a record titled as it states itself", () => {
		expect(nodeNotes([], [cluster(PRINCIPAL_LABEL, { [KEY]: KEY, "did:key:zOther": "Harbour" })], reader)).toEqual(
			new Map([[KEY, { title: HOLDER_SAID.browser, lines: [{ whole: KEY }] }]]),
		);
	});

	it("is the whole of a title that the picture shortens, in the reading alone", () => {
		const other = "did:key:zAnotherKeyOfThisStore";
		expect(nodeNotes([], [cluster(PRINCIPAL_LABEL, { [other]: other })], reader)).toEqual(new Map([[other, { lines: [{ whole: other }] }]]));
	});

	it("is a list's title in short, with every member in the reading, however the graph's read states the list", () => {
		const [actions, permission] = [["a:one", "a:two"], { namedGraph: CAPABILITY_LABEL }];
		const quads = [quad("p1", "allowedAction", "", { ...permission, object: actions }), ...actions.map((action) => quad("p2", "allowedAction", action, permission))];
		const note = { title: "a:one +1", lines: [{ whole: "a:one, a:two" }] };
		expect(nodeNotes(quads, [cluster(CAPABILITY_LABEL, { p1: "a:one, a:two", p2: "a:one, a:two" })], reader)).toEqual(
			new Map([
				["p1", note],
				["p2", note],
			]),
		);
	});

	it("is how far off the end of a record of any type is, and in the reading the instant", () => {
		const notes = nodeNotes([quad("n1", EXPIRES.rel, SOON), quad("n2", "expiresAt", PAST)], [], reader);
		expect(notes.get("n1")?.lines).toEqual([{ drawn: `${END_SAID.ends} away ${SOON}`, whole: `${END_SAID.ends} on ${SOON}` }]);
		expect(notes.get("n2")?.lines).toEqual([{ drawn: `${END_SAID.ended} away ${PAST}`, whole: `${END_SAID.ended} on ${PAST}` }]);
	});

	it("is no end of a revoked record, and that a permission made from it was withdrawn, whose own end is then in the reading alone", () => {
		const permission = { namedGraph: CAPABILITY_LABEL };
		const notes = nodeNotes(
			[
				quad("page", EXPIRES.rel, SOON, permission),
				quad("page", REVOKED.rel, PAST, permission),
				quad("turn", IN_REPLY_TO.rel, "page", { ...permission, objectType: CAPABILITY_LABEL }),
				quad("turn", EXPIRES.rel, SOON, permission),
			],
			[],
			reader,
		);
		expect([...notes]).toEqual([["turn", { lines: [{ drawn: DELEGATION_SAID.withdrawn, whole: DELEGATION_SAID.restsOnWithdrawn }, { whole: `${END_SAID.ends} on ${SOON}` }] }]]);
	});
});
