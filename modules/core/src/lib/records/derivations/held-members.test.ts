/**
 * The members of a class expression among the records a graph's facts state: the working set of a plan, the open tasks and the tasks an
 * open task requires, read from the facts a page holds, as the site's reasoner reads them from its store.
 */
import { describe, expect, it } from "vitest";
import type { TQuad } from "../../steps/domains/quad-types.js";
import { Access, LinkRelations } from "../../domains/resources.js";
import { anyOf, allOf, hasValue, manchesterOf, type TClassExpression } from "../domains/class-expression.js";
import { heldMembers, notTheTypeBeingReadRefusal, type TRelOf, undeclaredFieldRefusal } from "./held-members.js";

const TASK = "Task";
const NOTE = "Note";
const [STATUS, REQUIRES, ABOUT] = ["actionStatus", "requires", "about"];
const RELS: Record<string, Record<string, string>> = {
	[TASK]: { [STATUS]: LinkRelations.ACTION_STATUS.rel, [REQUIRES]: "time:intervalAfter" },
	[NOTE]: { [ABOUT]: "schema:about" },
};
const relOf: TRelOf = (label, property) => RELS[label]?.[property];
const fact = (namedGraph: string, subject: string, predicate: string, object: string, objectType?: string): TQuad => ({
	subject,
	predicate,
	object,
	namedGraph,
	timestamp: 0,
	accessLevel: Access.public,
	...(objectType === undefined ? {} : { objectType }),
});
/** Task a is open and requires b, b is done and requires c, c is done; a note is about c. */
const QUADS: TQuad[] = [
	fact(TASK, "a", LinkRelations.ACTION_STATUS.rel, "open"),
	fact(TASK, "a", "time:intervalAfter", "b", TASK),
	fact(TASK, "b", LinkRelations.ACTION_STATUS.rel, "done"),
	fact(TASK, "b", "time:intervalAfter", "c", TASK),
	fact(TASK, "c", LinkRelations.ACTION_STATUS.rel, "done"),
	fact(NOTE, "n", "schema:about", "c", TASK),
];
const open = hasValue(STATUS, "open");
const sorted = (members: Set<string>): string[] => [...members].sort();

describe("heldMembers", () => {
	it("reads the records a literal states, and the records an open record requires, as the working set of a plan", () => {
		const workingSet = anyOf([open, { property: REQUIRES, inverse: true, some: open }]);
		expect(sorted(heldMembers(workingSet, TASK, QUADS, relOf))).toEqual(["a", "b"]);
	});

	it("reads a restriction through a link in its own direction, and an inverse from another type", () => {
		expect(sorted(heldMembers({ property: REQUIRES, inverse: false, some: hasValue(STATUS, "done") }, TASK, QUADS, relOf))).toEqual(["a", "b"]);
		expect(sorted(heldMembers({ property: ABOUT, inverse: true, some: { named: NOTE } }, TASK, QUADS, relOf))).toEqual(["c"]);
	});

	it("narrows a working set by a field's value, as a chip's panel adds one", () => {
		const narrowed: TClassExpression = allOf([hasValue(STATUS, "done"), anyOf([open, { property: REQUIRES, inverse: true, some: open }])]);
		expect(sorted(heldMembers(narrowed, TASK, QUADS, relOf))).toEqual(["b"]);
	});

	it("throws for a class other than the type and for a field the type doesn't declare, which need the reasoner or a declaration", () => {
		expect(() => heldMembers({ named: NOTE }, TASK, QUADS, relOf)).toThrow(notTheTypeBeingReadRefusal(NOTE, TASK));
		const priority = hasValue("priority", "high");
		expect(() => heldMembers(priority, TASK, QUADS, relOf)).toThrow(undeclaredFieldRefusal(TASK, "priority", manchesterOf(priority)));
	});
});
