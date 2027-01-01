/**
 * The members of a class expression among the records a graph's facts state: the working set of a plan, the open tasks and the tasks an
 * open task requires, read from the facts a page holds, as the site's reasoner reads them from its store.
 */
import { describe, expect, it } from "vitest";
import type { TQuad } from "../../steps/domains/quad-types.js";
import { Access, LinkRelations } from "../../domains/resources.js";
import { anyOf, allOf, hasValue, manchesterOf, type TClassExpression } from "../domains/class-expression.js";
import { heldMembers, notTheTypeBeingReadRefusal, type TRelsOf, undeclaredFieldRefusal } from "./held-members.js";

const TASK = "Task";
const NOTE = "Note";
const [STATUS, REQUIRES, ABOUT] = ["status", "needs", "about"];
const IN_REPLY_TO = LinkRelations.IN_REPLY_TO.rel;
const RELS: Record<string, Record<string, string>> = {
	[TASK]: { [STATUS]: LinkRelations.ACTION_STATUS.rel, [REQUIRES]: LinkRelations.INTERVAL_AFTER.rel },
	[NOTE]: { [ABOUT]: "schema:about", [IN_REPLY_TO]: IN_REPLY_TO, answers: IN_REPLY_TO },
};
const relsOf: TRelsOf = (label) => RELS[label] ?? {};
const fact = (namedGraph: string, subject: string, predicate: string, object: string, objectType?: string): TQuad => ({
	subject,
	predicate,
	object,
	namedGraph,
	timestamp: 0,
	accessLevel: Access.unrestricted,
	...(objectType === undefined ? {} : { objectType }),
});
/** Task a is open and requires b, b is done and requires c, c is done; a note is about c. */
const QUADS: TQuad[] = [
	fact(TASK, "a", STATUS, "open"),
	fact(TASK, "a", REQUIRES, "b", TASK),
	fact(TASK, "b", STATUS, "done"),
	fact(TASK, "b", REQUIRES, "c", TASK),
	fact(TASK, "c", STATUS, "done"),
	fact(NOTE, "n", ABOUT, "c", TASK),
];
const open = hasValue(STATUS, "open");
const sorted = (members: Set<string>): string[] => [...members].sort();

describe("heldMembers", () => {
	it("reads the records a literal states, and the records an open record requires, as the working set of a plan", () => {
		const workingSet = anyOf([open, { property: REQUIRES, inverse: true, some: open }]);
		expect(sorted(heldMembers(workingSet, TASK, QUADS, relsOf))).toEqual(["a", "b"]);
	});

	it("reads a restriction through a link in its own direction, and an inverse from another type", () => {
		expect(sorted(heldMembers({ property: REQUIRES, inverse: false, some: hasValue(STATUS, "done") }, TASK, QUADS, relsOf))).toEqual(["a", "b"]);
		expect(sorted(heldMembers({ property: ABOUT, inverse: true, some: { named: NOTE } }, TASK, QUADS, relsOf))).toEqual(["c"]);
	});

	it("reads a relation through each relation beneath it: the type's own under another name, and the shared vocabulary's", () => {
		const replies = [
			fact(NOTE, "direct", IN_REPLY_TO, "n", NOTE),
			fact(NOTE, "own", "answers", "n", NOTE),
			fact(NOTE, "narrated", LinkRelations.NARRATE.rel, "n", NOTE),
			fact(NOTE, "apart", ABOUT, "a", TASK),
		];
		const members = (expression: TClassExpression) => sorted(heldMembers(expression, NOTE, [...QUADS, ...replies], relsOf));
		expect(members({ property: IN_REPLY_TO, inverse: false, value: `${NOTE}:n` })).toEqual(["direct", "narrated", "own"]);
		expect(members({ property: IN_REPLY_TO, inverse: false, some: { named: NOTE } })).toEqual(["direct", "narrated", "own"]);
		expect(members({ property: "answers", inverse: false, some: { named: NOTE } }), "a field alone").toEqual(["own"]);
		expect(members({ property: IN_REPLY_TO, inverse: true, value: `${NOTE}:narrated` })).toEqual(["n"]);
	});

	it("compares an individual by its type and its id, so a record of another type with the same id isn't it", () => {
		const sameId = [...QUADS, fact(NOTE, "c", ABOUT, "a", TASK), fact(TASK, "d", REQUIRES, "c", NOTE), fact(NOTE, "a", ABOUT, "d", TASK)];
		const members = (expression: TClassExpression, label: string) => sorted(heldMembers(expression, label, sameId, relsOf));
		expect(members({ property: REQUIRES, inverse: false, value: `${TASK}:c` }, TASK), "a requires b, b the task c, and d the note c").toEqual(["b"]);
		expect(members({ property: ABOUT, inverse: true, value: `${NOTE}:a` }, TASK)).toEqual(["d"]);
		expect(members({ property: REQUIRES, inverse: true, value: `${NOTE}:a` }, TASK), "the task a requires b, and the note a requires nothing").toEqual([]);
		expect(members({ oneOf: [`${NOTE}:a`, `${TASK}:b`] }, TASK)).toEqual(["b"]);
	});

	it("narrows a working set by a field's value, as a chip's panel adds one", () => {
		const narrowed: TClassExpression = allOf([hasValue(STATUS, "done"), anyOf([open, { property: REQUIRES, inverse: true, some: open }])]);
		expect(sorted(heldMembers(narrowed, TASK, QUADS, relsOf))).toEqual(["b"]);
	});

	it("throws for a class other than the type and for a field the type doesn't declare, which need the reasoner or a declaration", () => {
		expect(() => heldMembers({ named: NOTE }, TASK, QUADS, relsOf)).toThrow(notTheTypeBeingReadRefusal(NOTE, TASK));
		const priority = hasValue("priority", "high");
		expect(() => heldMembers(priority, TASK, QUADS, relsOf)).toThrow(undeclaredFieldRefusal(TASK, "priority", manchesterOf(priority)));
	});
});
