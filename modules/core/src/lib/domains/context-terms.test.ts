import { describe, expect, it } from "vitest";
import { iriIn, namespacesOfType } from "./context-terms.js";
import { LinkRelations } from "./link-relations.js";

describe("the served @context binds the prefix of every term core names", () => {
	it("expands each link relation's IRI through the namespaces every type's context binds", () => {
		const served = namespacesOfType({});
		const unbound = Object.values(LinkRelations).flatMap(({ uri }) => {
			try {
				iriIn(served, uri);
				return [];
			} catch {
				return [uri];
			}
		});
		expect(unbound, "a relation's prefix the served context doesn't bind").toEqual([]);
	});
});
