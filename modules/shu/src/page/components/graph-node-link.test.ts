// @vitest-environment jsdom
/** What a press on each kind of node of a projected graph opens: a pane of the page, the form of a step, or a declaration's source. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EARL_LABEL } from "@haibun/core/lib/domains/earl.js";
import { PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { SHU_EVENT } from "../../domains/elements.js";
import { followPaneRequests } from "../../test/pane-requests.js";
import { arriveAt, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { featureAddress } from "../derivations/feature-address.js";
import { nodeLinks, NODE_TARGETS, type TLinkSite, type TNodeNames, type TNodeTargets } from "../derivations/node-links.js";
import { openGraphNode } from "./graph-node-link.js";

const SITE: TLinkSite = { goals: new Set(["report"]), typeOf: (domain) => `T-${domain}`, stepShownAs: () => "Step" };
const FORM = { method: stepMethodName("Kiln", "fire"), args: { heat: "900" } };
const FACT = "1790000000000-1.1.2";
const SOURCE = { package: "@haibun/example", path: "features/a.feature.ts", line: 1, href: "https://example.org/features/a.feature.ts#L1" };
const typePane = (domain: string) => ({ paneType: "type", persistedAs: SITE.typeOf(domain) });
const recordPane = (record: { persistedAs: string; id: string }) => ({ paneType: "entity", ...record });
const pathPane = (plan: string) => ({ paneType: "path", plan });

/** What a press opened: the panes it requested, the forms it chose and the tabs it opened. */
type TOpened = { panes?: unknown[]; forms?: unknown[]; tabs?: unknown[] };
/** Each kind, with nodes of it and what a press on each opens. A kind the table gains without a case here doesn't compile. */
const CASES: { readonly [K in keyof TNodeNames]: readonly (readonly [string, TNodeNames[K], TOpened])[] } = {
	step: [["a step", FORM, { forms: [FORM] }]],
	argument: [["an argument, by the step that takes it", FORM, { forms: [FORM] }]],
	fact: [["a fact, by the step that produced it", FACT, { panes: [recordPane({ persistedAs: "Step", id: FACT })] }]],
	record: [
		["a record", { persistedAs: PRINCIPAL_LABEL, id: "did:site:0" }, { panes: [recordPane({ persistedAs: PRINCIPAL_LABEL, id: "did:site:0" })] }],
		["a capability", { persistedAs: "Capability", id: "urn:uuid:c1" }, { panes: [recordPane({ persistedAs: "Capability", id: "urn:uuid:c1" })] }],
		["a credential", { persistedAs: "VerifiableCredential", id: "urn:uuid:v1" }, { panes: [recordPane({ persistedAs: "VerifiableCredential", id: "urn:uuid:v1" })] }],
		["a record the site refers to and doesn't hold", { persistedAs: "Action", id: "heat-oven" }, { panes: [recordPane({ persistedAs: "Action", id: "heat-oven" })] }],
	],
	criterion: [
		["a requirement", "Action:door", { panes: [pathPane("Action:door")] }],
		["a waypoint", `${EARL_LABEL.testCase}:waypoint/opened`, { panes: [pathPane(`${EARL_LABEL.testCase}:waypoint/opened`)] }],
	],
	feature: [
		["a feature whose file a package holds", { path: "/a.feature.ts", declaration: SOURCE }, { tabs: [SOURCE.href] }],
		["a feature whose file no package holds", { path: "/a.feature.ts", declaration: null }, { panes: [recordPane(featureAddress("/a.feature.ts"))] }],
	],
	goal: [["the goal a graph is of", "report", { panes: [typePane("report")] }]],
	domain: [
		["a domain that is a goal", "report", { panes: [pathPane("report")] }],
		["any other domain", "kiln", { panes: [typePane("kiln")] }],
	],
	composite: [["a composite", "order", { panes: [typePane("order")] }]],
	field: [["a field, by the domain it accepts", "report", { panes: [pathPane("report")] }]],
};

describe("a press on a node of a projected graph", () => {
	let handle: TShuTestHandle;
	beforeEach(() => {
		handle = setupShuTest();
		arriveAt("#");
	});
	afterEach(() => {
		vi.restoreAllMocks();
		handle.teardown();
	});

	/** Presses the node of `stands` that `named` names, and returns what it opened. */
	const pressed = <K extends keyof TNodeNames>(stands: K, named: TNodeNames[K]): Required<TOpened> => {
		const from = document.body.appendChild(document.createElement("div"));
		const forms: unknown[] = [];
		from.addEventListener(SHU_EVENT.STEP_CHOOSE, (e) => forms.push((e as CustomEvent).detail));
		const tabs = vi.spyOn(window, "open").mockReturnValue(null);
		const opened = followPaneRequests();
		openGraphNode(from, { id: stands, label: stands, link: nodeLinks(SITE)(stands, named) });
		opened.stop();
		from.remove();
		return { panes: opened.requested, forms, tabs: tabs.mock.calls.map(([href]) => href) };
	};
	const casesOf = <K extends keyof TNodeNames>(stands: K) => CASES[stands].map(([said, named, opens]) => ({ said, press: () => pressed(stands, named), opens }));

	it.each((Object.keys(NODE_TARGETS) as (keyof TNodeNames)[]).flatMap((stands) => casesOf(stands)))("opens $said", ({ press, opens }) => {
		expect(press()).toEqual({ panes: [], forms: [], tabs: [], ...opens });
	});

	it("has a target for each kind, so a kind without one doesn't compile", () => {
		const { step: _, ...others } = NODE_TARGETS;
		// @ts-expect-error the table lacks the target of a step
		const lacking: TNodeTargets = others;
		expect("step" in lacking).toBe(false);
	});
});
