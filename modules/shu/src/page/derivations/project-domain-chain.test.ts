import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { describe, it, expect } from "vitest";
import {
	projectDomainChain,
	waypointNodeId,
	waypointRelatedNodes,
	factNodeId,
	featureNodeId,
	unificationHref,
	type TChainLinks,
	type TUnificationSnapshot,
} from "./project-domain-chain.js";
import { FEATURE_EVIDENCE, FEATURE_EVIDENCE_SAID, type TFeatureEntry } from "@haibun/core/lib/domains/goal-resolution.js";
import { FEATURE_WAYPOINTS_LABEL } from "@haibun/core/lib/actuality/domains/feature-waypoints.js";
import { UNIFICATION_PARAM } from "../../domains/elements.js";
import { paneHref } from "./pane-kinds.js";
import { factIdWithoutRecordRefusal } from "@haibun/core/lib/seq-path.js";
import { CAUSE, causeSaid } from "@haibun/core/lib/actuality/domains/feature-trace.js";
import { LEVEL_STATUS } from "@haibun/core/lib/actuality/domains/level-status.js";
import { PROV_WAS_INFORMED_BY, WAYPOINT_TERMS } from "@haibun/core/lib/domains/vocabularies.js";
import { EDGE_KIND, featureNodeKind, waypointNodeKind } from "../domains/graph.js";
import { graphToQuads } from "./graph-quads.js";
import { DomainKeySchema } from "@haibun/core/lib/domains/domains.js";
import { WAYPOINT_ENSURE_METHOD } from "@haibun/core/lib/steps/domains/waypoint-call.js";

/** A domain's key, as a reader states one. */
const d = (key: string) => DomainKeySchema.parse(key);

/** The links the chain draws its nodes with: each domain persists as a type named for it, and a step's record is a Step. */
const LINKS: TChainLinks = { typeOf: (domain) => `T-${domain}`, stepShownAs: () => "Step" };

/** The link to the view of the type the domain `domain` persists as. */
const typeLink = (domain: string): string => paneHref({ paneType: "type", persistedAs: LINKS.typeOf(domain) });

/** A fact's id: the record of the step that produced it, then the fact's field. */
const FACT_ID = "1790000000000-1.0.1.3.2";

describe("projectDomainChain", () => {
	it("maps the proved verdict to the satisfied node kind", () => {
		const snap: TUnificationSnapshot = {
			features: [],
			satisfiedDomains: [],
			forward: [{ stepperName: "S", stepName: "s", inputDomains: [d("a")], outputDomains: [d("b")], readyToRun: true }],
			goals: [{ domain: d("b"), resolution: { verdict: "proved" } }],
		};
		const g = projectDomainChain(snap, LINKS);
		const b = g.nodes.find((n) => n.id === "b");
		expect(b?.kind).toBe("satisfied");
	});

	it("maps the unknown verdict, which a plan would prove, to the `reachable` node kind", () => {
		const snap: TUnificationSnapshot = {
			features: [],
			satisfiedDomains: [],
			forward: [{ stepperName: "S", stepName: "s", inputDomains: [d("a")], outputDomains: [d("b")], readyToRun: false }],
			goals: [{ domain: d("b"), resolution: { verdict: "unknown" } }],
		};
		const g = projectDomainChain(snap, LINKS);
		expect(g.nodes.find((n) => n.id === "b")?.kind).toBe("reachable");
	});

	it("draws the domain a step that takes no domain returns, and no edge for the step, since each edge runs from a domain the step takes", () => {
		const snap: TUnificationSnapshot = {
			features: [],
			satisfiedDomains: [],
			forward: [{ stepperName: "S", stepName: "s", inputDomains: [], outputDomains: [d("b")], readyToRun: true }],
			goals: [],
		};
		const g = projectDomainChain(snap, LINKS);
		expect(g.nodes.map((n) => n.id)).toEqual(["b"]);
		expect(g.edges).toEqual([]);
	});

	it("emits synthetic field nodes and edges from composites map (topology.ranges)", () => {
		const snap: TUnificationSnapshot = {
			features: [],
			satisfiedDomains: [],
			forward: [{ stepperName: "S", stepName: "issue", inputDomains: [d("order")], outputDomains: [d("fulfilled-order")], readyToRun: true }],
			goals: [],
			composites: { order: { maker: "maker-vertex", proof: "proof" } },
		};
		const g = projectDomainChain(snap, LINKS);
		expect(g.nodes.find((n) => n.id === "order#maker")).toBeTruthy();
		expect(g.nodes.find((n) => n.id === "order#proof")).toBeTruthy();
		expect(g.nodes.find((n) => n.id === "maker-vertex")).toBeTruthy();
		const makerToField = g.edges.find((e) => e.from === "maker-vertex" && e.to === "order#maker");
		const fieldToComposite = g.edges.find((e) => e.from === "order#maker" && e.to === "order");
		expect(makerToField).toBeTruthy();
		expect(fieldToComposite).toBeTruthy();
		expect(g.nodes.find((n) => n.id === "order#maker")?.link?.href, "a field links the view of the domain it accepts").toBe(typeLink("maker-vertex"));
	});

	it("holds a node for every domain an edge ends at, including a composite that a step doesn't take or return, so the scene draws each edge", () => {
		const snap: TUnificationSnapshot = {
			features: [],
			satisfiedDomains: [],
			forward: [{ stepperName: "S", stepName: "s", inputDomains: [d("a")], outputDomains: [d("b")], readyToRun: true }],
			goals: [],
			composites: { unnamed: { part: "a" } },
		};
		const g = projectDomainChain(snap, LINKS);
		const ids = new Set(g.nodes.map((n) => n.id));
		expect(g.edges.filter((e) => !ids.has(e.from) || !ids.has(e.to))).toEqual([]);
		expect(() => graphToQuads(g)).not.toThrow();
	});

	it("marks a ready step's edge apart from a blocked one", () => {
		const snap: TUnificationSnapshot = {
			features: [],
			satisfiedDomains: [],
			forward: [
				{ stepperName: "A", stepName: "a", inputDomains: [d("x")], outputDomains: [d("y")], readyToRun: true },
				{ stepperName: "B", stepName: "b", inputDomains: [d("x")], outputDomains: [d("z")], readyToRun: false },
			],
			goals: [],
		};
		const g = projectDomainChain(snap, LINKS);
		expect(g.edges.find((e) => e.to === "y")?.kind).toBe("ready");
		expect(g.edges.find((e) => e.to === "z")?.kind).toBe("blocked");
	});

	it("links a goal's domain to its entry in the Unification view, and any other domain to the view of the type it persists as", () => {
		const snap: TUnificationSnapshot = {
			features: [],
			satisfiedDomains: [],
			forward: [{ stepperName: "S", stepName: "s", inputDomains: [d("a")], outputDomains: [d("b")], readyToRun: true }],
			goals: [{ domain: d("b"), resolution: { verdict: "unknown" } }],
		};
		const g = projectDomainChain(snap, LINKS);
		expect(g.nodes.find((n) => n.id === "b")?.link?.href).toBe(unificationHref(UNIFICATION_PARAM.GOAL, "b"));
		expect(g.nodes.find((n) => n.id === "a")?.link?.href).toBe(typeLink("a"));
	});

	it("exposes a unique producer via invokes so callers can dispatch directly", () => {
		const snap: TUnificationSnapshot = {
			features: [],
			satisfiedDomains: [],
			forward: [{ stepperName: "Greeter", stepName: "createGreeting", inputDomains: [d("name")], outputDomains: [d("greeting")], readyToRun: true }],
			goals: [],
		};
		const g = projectDomainChain(snap, LINKS);
		const greeting = g.nodes.find((n) => n.id === "greeting");
		expect(greeting?.link?.href).toBe(typeLink("greeting"));
		expect(greeting?.invokes).toEqual({ stepperName: "Greeter", stepName: "createGreeting" });
	});

	it("does not set invokes on a domain produced by multiple steps (ambiguous), but still links it", () => {
		const snap: TUnificationSnapshot = {
			features: [],
			satisfiedDomains: [],
			forward: [
				{ stepperName: "A", stepName: "a", inputDomains: [], outputDomains: [d("x")], readyToRun: true },
				{ stepperName: "B", stepName: "b", inputDomains: [], outputDomains: [d("x")], readyToRun: true },
			],
			goals: [],
		};
		const g = projectDomainChain(snap, LINKS);
		const x = g.nodes.find((n) => n.id === "x");
		expect(x?.invokes).toBeUndefined();
		expect(x?.link?.href).toBe(typeLink("x"));
	});

	it("colors a domain as satisfied when satisfiedDomains contains it, even when goals[] omits it (trivial-filtered)", () => {
		// The Unification view drops trivial single-step goals from `goals[]`, so an
		// asserted domain (e.g. a created issuer) would be invisible to the chain view
		// if it relied on `goals[]` alone. `satisfiedDomains` is the unfiltered set from
		// the facts; the chain view colours by that.
		const snap: TUnificationSnapshot = {
			features: [],
			forward: [{ stepperName: "Cred", stepName: "createIssuer", inputDomains: [], outputDomains: [d("maker-vertex")], readyToRun: true }],
			goals: [],
			satisfiedDomains: [d("maker-vertex")],
		};
		const g = projectDomainChain(snap, LINKS);
		expect(g.nodes.find((n) => n.id === "maker-vertex")?.kind).toBe("satisfied");
	});

	it("renders fact-instance nodes attached to their satisfied domain, each linked to the record of the step that produced it", () => {
		// A created issuer surfaces as a specific instance node (its factId) in the
		// chain, not just the green domain blob.
		const snap: TUnificationSnapshot = {
			features: [],
			forward: [{ stepperName: "Cred", stepName: "createIssuer", inputDomains: [], outputDomains: [d("maker-vertex")], readyToRun: true }],
			goals: [],
			satisfiedDomains: [d("maker-vertex")],
			satisfiedFacts: { "maker-vertex": [FACT_ID] },
		};
		const g = projectDomainChain(snap, LINKS);
		const fact = g.nodes.find((n) => n.id === factNodeId(FACT_ID));
		expect(fact?.kind).toBe("fact-instance");
		expect(fact?.link?.href).toBe(paneHref({ paneType: "entity", persistedAs: LINKS.stepShownAs(), id: FACT_ID }));
		const edge = g.edges.find((e) => e.from === "maker-vertex" && e.to === factNodeId(FACT_ID));
		expect(edge).toBeTruthy();
		expect(() => projectDomainChain({ ...snap, satisfiedFacts: { "maker-vertex": ["issuer-1"] } }, LINKS), "a fact no step produced is refused").toThrow(
			factIdWithoutRecordRefusal("issuer-1"),
		);
	});

	it("does NOT write the selected node into the projection, selection is a UI overlay handled in the view", () => {
		// Selection is a CSS class applied to the rendered SVG by the view, not written
		// into the projection: the projection returns the same kinds regardless of which
		// node is open, preserving each node's base resolver verdict colour.
		const snap: TUnificationSnapshot = {
			features: [],
			satisfiedDomains: [],
			forward: [{ stepperName: "S", stepName: "s", inputDomains: [d("a")], outputDomains: [d("b")], readyToRun: true }],
			goals: [{ domain: d("b"), resolution: { verdict: "unknown" } }],
		};
		const g = projectDomainChain(snap, LINKS);
		const b = g.nodes.find((n) => n.id === "b");
		expect(b?.kind).toBe("reachable");
		expect(b?.kind).not.toBe("current");
	});

	it("merges waypoints into nodes of the kind their verdict gives them", () => {
		const snap: TUnificationSnapshot = {
			features: [],
			satisfiedDomains: [],
			forward: [{ stepperName: "Cred", stepName: "issue", inputDomains: [], outputDomains: [d("vc")], readyToRun: true }],
			goals: [{ domain: d("vc"), resolution: { verdict: "unknown" } }],
			waypoints: [
				{ outcome: "VC issued", method: "WayfareStepper-VC issued", verdict: VERDICT.unknown, cause: "the issuer doesn't respond", proofStatements: ["the issuer responds"] },
				{ outcome: "Logged in as admin", method: "WayfareStepper-Logged in as admin", verdict: VERDICT.proved, proofStatements: [] },
			],
		};
		const g = projectDomainChain(snap, LINKS);
		const pending = g.nodes.find((n) => n.id === waypointNodeId("VC issued"));
		const ensured = g.nodes.find((n) => n.id === waypointNodeId("Logged in as admin"));
		expect(pending?.kind).toBe(waypointNodeKind(VERDICT.unknown));
		expect(pending?.link?.href, "a waypoint links its entry").toBe(unificationHref(UNIFICATION_PARAM.WAYPOINT, "VC issued"));
		expect(pending?.invokes).toEqual({ stepperName: "WayfareStepper", stepName: "VC issued" });
		expect(pending?.hint, "the hint states the verdict, its cause and each line of the proof").toBe("unknown: the issuer doesn't respond\nthe issuer responds");
		expect(ensured?.hint).toBe("proved");
		expect(ensured?.kind).toBe(waypointNodeKind(VERDICT.proved));
	});

	it("draws each feature of the kind its status gives it, with its declaration, and an edge to each drawn waypoint it uses and establishes", () => {
		const declaration = { package: "@haibun/example", path: "features/a.feature.ts", line: 1, href: "https://example.org/features/a.feature.ts#L1" };
		const used = { path: "/features/a.feature.ts", name: "A", evidence: FEATURE_EVIDENCE.trace, cause: null, uses: ["Ready", "Elsewhere"], establishes: ["Made"], declaration };
		const snap: TUnificationSnapshot = {
			features: [{ ...used, status: LEVEL_STATUS.completed }],
			satisfiedDomains: [],
			forward: [],
			goals: [],
			waypoints: [
				{ outcome: "Ready", method: WAYPOINT_ENSURE_METHOD, verdict: VERDICT.proved, proofStatements: [] },
				{ outcome: "Made", method: WAYPOINT_ENSURE_METHOD, verdict: VERDICT.refuted, cause: "its proof refuted", proofStatements: [] },
			],
		};
		const g = projectDomainChain(snap, LINKS);
		const id = featureNodeId(used.path, used.name);
		expect(g.nodes.find((n) => n.id === id)).toEqual({
			id,
			label: "feature: A",
			kind: featureNodeKind(LEVEL_STATUS.completed),
			hint: `${LEVEL_STATUS.completed}, ${FEATURE_EVIDENCE_SAID.trace}`,
			declaration,
		});
		const unheld = projectDomainChain({ ...snap, features: [{ ...used, path: "/elsewhere/b.feature.ts", status: LEVEL_STATUS.completed, declaration: null }] }, LINKS);
		expect(unheld.nodes.find((n) => n.label === "feature: A")?.link?.href, "a feature whose file a package doesn't hold links the record of its waypoints").toBe(
			paneHref({ paneType: "entity", persistedAs: FEATURE_WAYPOINTS_LABEL, id: "/elsewhere/b.feature.ts" }),
		);
		expect(
			g.edges.filter((e) => e.from === id),
			"a waypoint the chain doesn't draw doesn't take an edge",
		).toEqual([
			{ from: id, to: waypointNodeId("Ready"), kind: EDGE_KIND.uses, rel: WAYPOINT_TERMS.uses },
			{ from: id, to: waypointNodeId("Made"), kind: EDGE_KIND.establishes, rel: WAYPOINT_TERMS.establishes },
		]);
		expect(
			graphToQuads(g)
				.quads.filter((q) => q.subject === id && q.predicate === WAYPOINT_TERMS.uses)
				.map((q) => q.object),
		).toEqual([waypointNodeId("Ready")]);
	});

	it("states in a feature node's hint its status and where it was read, then why the feature ran or was skipped, where a cause is recorded", () => {
		const entry = (cause: TFeatureEntry["cause"], evidence: TFeatureEntry["evidence"] = FEATURE_EVIDENCE.trace) => ({
			path: "/features/a.feature",
			name: "A",
			evidence,
			cause,
			status: LEVEL_STATUS.completed,
			uses: [],
			establishes: [],
			declaration: null,
		});
		const hintOf = (cause: TFeatureEntry["cause"], evidence?: TFeatureEntry["evidence"]) =>
			projectDomainChain({ features: [entry(cause, evidence)], satisfiedDomains: [], forward: [], goals: [], waypoints: [] }, LINKS).nodes.find((n) => n.label === "feature: A")
				?.hint;
		const recorded = `${LEVEL_STATUS.completed}, ${FEATURE_EVIDENCE_SAID.trace}`;
		expect(hintOf({ kind: CAUSE.untested, line: "ensure The lamp answers", why: "the lamp doesn't respond", age: 1 })).toBe(
			`${recorded}\n${causeSaid({ kind: CAUSE.untested, line: "ensure The lamp answers", why: "the lamp doesn't respond", age: 1 })}`,
		);
		expect(hintOf({ kind: CAUSE.unchanged, age: 1 }), "a feature a --once run left states the verdict of the actuality that last ran it").toBe(
			`${recorded}\n${causeSaid({ kind: CAUSE.unchanged, age: 1 })}`,
		);
		expect(hintOf(null, FEATURE_EVIDENCE.actuality), "a feature its process didn't plan states its status alone").toBe(
			`${LEVEL_STATUS.completed}, ${FEATURE_EVIDENCE_SAID.actuality}`,
		);
	});

	it("draws an edge between a feature and the feature whose run explains its own, from the reader to the generator that informed it", () => {
		const feature = (name: string, cause: TFeatureEntry["cause"]) => ({
			path: `/features/${name}.feature.ts`,
			name,
			evidence: FEATURE_EVIDENCE.trace,
			cause,
			status: LEVEL_STATUS.completed,
			uses: [],
			establishes: [],
			declaration: null,
		});
		const [index, search, report] = [feature("index", null), feature("search", { kind: CAUSE.informed, of: "/features/index.feature.ts", age: 1 }), feature("report", null)];
		const provider = { ...report, cause: { kind: CAUSE.provides, of: "/features/search.feature.ts", age: 1 } as const };
		const edges = (features: TFeatureEntry[]) =>
			projectDomainChain({ features, satisfiedDomains: [], forward: [], goals: [], waypoints: [] }, LINKS).edges.filter((e) => e.kind === EDGE_KIND.informedBy);
		const idOf = ({ path, name }: TFeatureEntry) => featureNodeId(path, name);
		expect(edges([index, search])).toEqual([{ from: idOf(search), to: idOf(index), kind: EDGE_KIND.informedBy, rel: PROV_WAS_INFORMED_BY }]);
		expect(edges([search, provider]), "a feature that ran to provide another's input informs it").toEqual([
			{ from: idOf(search), to: idOf(provider), kind: EDGE_KIND.informedBy, rel: PROV_WAS_INFORMED_BY },
		]);
		expect(edges([report]), "a feature whose cause names no feature draws none").toEqual([]);
	});

	it("lights a selected waypoint with each feature that establishes it and each that uses it, and no other feature", () => {
		const feature = (name: string, uses: string[], establishes: string[]) => ({
			path: `/features/${name}.feature.ts`,
			name,
			evidence: FEATURE_EVIDENCE.none,
			cause: null,
			status: LEVEL_STATUS.pending,
			uses,
			establishes,
			declaration: null,
		});
		const features = [feature("maker", [], ["Made"]), feature("user", ["Made"], []), feature("other", ["Ready"], [])];
		expect(waypointRelatedNodes(features, "Made")).toEqual([
			waypointNodeId("Made"),
			featureNodeId("/features/maker.feature.ts", "maker"),
			featureNodeId("/features/user.feature.ts", "user"),
		]);
	});
});
