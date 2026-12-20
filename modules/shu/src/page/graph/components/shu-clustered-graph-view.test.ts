// @vitest-environment jsdom
/** A graph view's own scene and filter: the ones its light DOM renders, never those of a graph view nested in it. */
import { beforeAll, describe, expect, it } from "vitest";
import { installTestMediaQueries, provideLayout } from "../../../test/jsdom-layout.js";
import { graphHostOf } from "./shu-clustered-graph-view.js";
import { SHU_TAG } from "../../../domains/elements.js";
import "./shu-polymorphic-graph-view.js";

describe("graphHostOf", () => {
	beforeAll(() => {
		provideLayout();
		installTestMediaQueries();
	});

	it("names the graph view nearest above an element, so a host doesn't take the scene of a presenter nested in it", () => {
		const outer = document.createElement(SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
		const own = outer.appendChild(document.createElement("div")).appendChild(document.createElement("shu-graph-scene"));
		const nested = outer.appendChild(document.createElement("div")).appendChild(document.createElement(SHU_TAG.POLYMORPHIC_GRAPH_VIEW));
		const nestedScene = nested.appendChild(document.createElement("shu-graph-scene"));
		expect([graphHostOf(own), graphHostOf(nestedScene), graphHostOf(outer)]).toEqual([outer, nested, null]);
	});
});
