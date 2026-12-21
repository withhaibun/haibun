import { describe, expect, it } from "vitest";
import { callTrees } from "./derivation-calls.js";

const call = (path: string) => ({ path, stepText: `line ${path}` });
/** The tree of `called`, as a view shows it, with the calls it made. */
const tree = (called: ReturnType<typeof call>, made: unknown[] = []) => ({ path: called.path, line: called.stepText, made });

describe("callTrees", () => {
	it("nests each call beneath the nearest call whose record id its own extends, in the order the derivation states them", () => {
		const [root, first, inner, second] = [call("f.1"), call("f.1.1"), call("f.1.1.3"), call("f.1.2")];
		expect(callTrees([root, first, inner, second])).toEqual([tree(root, [tree(first, [tree(inner)]), tree(second)])]);
	});

	it("places a call that extends no other call's id at the top, and doesn't read an id that shares a prefix as a parent", () => {
		const [ten, one] = [call("f.10"), call("f.1")];
		expect(callTrees([one, ten])).toEqual([tree(one), tree(ten)]);
	});
});
