// A serialized report inlines a component's JS only when that component's view is in the final report (the columns
// shown at endFeature). A heavy external-component bundle is embedded when its view is shown, and omitted otherwise:
// keeping ordinary reports small while never dropping a component the report displays.
import { describe, it, expect } from "vitest";
import { INLINED_BUNDLES_ATTRIBUTE } from "@haibun/core/lib/domains/digest.js";
import { buildReportHtml, inlineScriptsForView } from "./page-html.js";
import { SHU_TAG } from "../domains/elements.js";

const VIEWER_JS = "/* heavy external viewer bundle */ customElements.define('x-heavy-viewer', class extends HTMLElement{});";
const domains = {
	"x-heavy-viewer": { ui: { component: "x-heavy-viewer", js: "/assets/x-heavy-viewer.js", jsContent: VIEWER_JS } },
	"x-status-badge": { ui: { component: "x-status-badge", js: "/assets/x-status-badge.js", jsContent: "/* badge */" } },
	"graph-query": { schema: {} }, // without ui
	[SHU_TAG.POLYMORPHIC_GRAPH_VIEW]: { ui: { component: SHU_TAG.POLYMORPHIC_GRAPH_VIEW } }, // built into the main bundle, so it doesn't have jsContent
};

describe("report inlines a component's JS only when its view is in the final report", () => {
	it("INCLUDES a heavy external component's bundle when its view is a final-view column", () => {
		const scripts = inlineScriptsForView(domains, new Set([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, "x-heavy-viewer"]));
		expect(scripts).toContain(VIEWER_JS);
	});

	it("OMITS the heavy bundle when its view is not shown", () => {
		const scripts = inlineScriptsForView(domains, new Set([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, SHU_TAG.DOCUMENT_COLUMN]));
		expect(scripts).not.toContain(VIEWER_JS);
		expect(scripts).toEqual([]); // the shown components don't carry jsContent
	});

	it("carries a bundle that defines several shown components once", () => {
		const shared = {
			"x-scene-a": { ui: { component: "x-scene-a", js: "/assets/x-scenes.js", jsContent: VIEWER_JS } },
			"x-scene-b": { ui: { component: "x-scene-b", js: "/assets/x-scenes.js", jsContent: VIEWER_JS } },
		};
		expect(inlineScriptsForView(shared, new Set(["x-scene-a", "x-scene-b"]))).toEqual([VIEWER_JS]);
	});

	it("includes only the in-view components that carry jsContent (skips main-bundle and ui-less domains)", () => {
		const scripts = inlineScriptsForView(domains, new Set(["x-heavy-viewer", "x-status-badge", SHU_TAG.POLYMORPHIC_GRAPH_VIEW, "graph-query"]));
		expect(scripts.sort()).toEqual([VIEWER_JS, "/* badge */"].sort());
	});
});

describe("a report's document", () => {
	it("states the file names of the bundles its payload holds, whether or not the payload is gzipped", () => {
		const stated = `${INLINED_BUNDLES_ATTRIBUTE}="shu-report-bundle.js x-heavy-viewer.js"`;
		for (const payload of [{ plain: "{}" }, { gzipped: "H4sI" }]) expect(buildReportHtml(payload, ["shu-report-bundle.js", "x-heavy-viewer.js"])).toContain(stated);
	});
});
