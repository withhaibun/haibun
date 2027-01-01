import { describe, expect, it } from "vitest";
import { CLASS_LABEL, LinkRelations, PROPERTY_LABEL, Access } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import type { FGNode } from "../domains/graph-types.js";
import { nodeOpens, nowhereSaid, UNUSED_PROPERTY_SAID } from "./node-pane.js";

const node = (fields: Partial<FGNode> & { id: string; type: string }): FGNode => ({ name: fields.id, ...fields }) as FGNode;
const quad = (namedGraph: string, predicate: string): TQuad => ({ accessLevel: Access.confidential, subject: "s", predicate, object: "o", namedGraph, timestamp: 0 });

describe("what a press on a graph node opens", () => {
	it("expands a cluster, opens a Class's type and an individual's entity column", () => {
		expect(nodeOpens(node({ id: "Email", type: "Email", isCluster: true }), [])).toEqual({ cluster: "Email" });
		expect(nodeOpens(node({ id: "Email", type: CLASS_LABEL }), [])).toEqual({ pane: { paneType: "type", persistedAs: "Email" }, individual: false });
		expect(nodeOpens(node({ id: "m-1", type: "Email" }), [])).toEqual({ pane: { paneType: "entity", persistedAs: "Email", id: "m-1" }, individual: true });
	});

	it("opens a Property's instances in the first type whose data uses it or a rel below it, and leads nowhere, with the reason, where the data doesn't use it", () => {
		const inReplyTo = LinkRelations.IN_REPLY_TO.rel;
		expect(nodeOpens(node({ id: inReplyTo, type: PROPERTY_LABEL }), [quad(CLASS_LABEL, inReplyTo), quad("Email", inReplyTo)])).toEqual({
			pane: { paneType: "filter-prop", persistedAs: "Email", predicate: inReplyTo },
			individual: false,
		});
		const unused = node({ id: inReplyTo, type: PROPERTY_LABEL });
		expect(nodeOpens(unused, [quad("Email", "subject")])).toEqual({ nowhere: UNUSED_PROPERTY_SAID });
		expect([nowhereSaid(unused, [quad("Email", "subject")]), nowhereSaid(unused, [quad("Email", inReplyTo)])]).toEqual([UNUSED_PROPERTY_SAID, undefined]);
	});
});
