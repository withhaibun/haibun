// @vitest-environment jsdom
/**
 * Capture and apply: a scene holds exactly what a view persists across a reload, and returning to one sets those
 * choices back through the view's ordinary state path.
 */
import { NAMESPACE, termPage } from "@haibun/core/lib/domains/vocabularies.js";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import { type TCatalogSpec, declareSpec } from "../../../test/catalog-fixture.js";
import { beforeEach, describe, it, expect } from "vitest";
import { EARL_TEST_CRITERION, AS_COLLECTION, PROV_AGENT } from "@haibun/core/lib/domains/vocabularies.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { catalog } from "../../controllers/catalog-controller.js";
import { Access, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { html, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, unknownSceneOptionRefusal } from "../../components/shu-element.js";
import {
	BUILT_IN_RULES,
	sceneTerms,
	sceneTypes,
	applyScene,
	builtInScenes,
	shownState,
	captureScene,
	layoutsDrawing,
	provedSetOf,
	workingSetOf,
	storedAccessLevel,
	sceneUnoffered,
	unsavableLevelRefusal,
	viewNotOnPageRefusal,
	SCENE_PER_TYPE_LIMIT,
} from "./scenes-controller.js";
import { GRAPH_FOLLOW } from "../../domains/route.js";
import { clearStoredFields } from "../../../test/setup.js";
import { FORCE_LAYOUT, SceneLayout, type TLayoutOptions } from "../../../test/scene-layout.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import type { TQuad } from "@haibun/core/lib/quad-types.js";
import { SHU_TAG } from "../../../domains/elements.js";

const StateSchema = z.object({ overrides: z.record(z.string(), z.boolean()).default({}), limit: z.number().default(10), hovered: z.string().optional() });

class TestView extends ShuElement<typeof StateSchema> {
	static persistFields = ["overrides", "limit"] as const;
	announced = 0;
	constructor() {
		super(StateSchema, {});
	}
	summarizeForContext() {
		return null;
	}
	render(): TemplateResult {
		return html`<span>${this.state.limit}</span>`;
	}
	set(partial: Partial<z.infer<typeof StateSchema>>) {
		this.setState(partial);
	}
	read() {
		return this.state;
	}
	override applySceneState(fields: Record<string, unknown>): void {
		super.applySceneState(fields);
		this.announced++;
	}
}
customElements.define("test-scene-view", TestView);

const mount = (): TestView => document.body.appendChild(new TestView());

/** The types the built-in scene `name` selects from the catalog the test declares. */
const typesOf = (name: keyof typeof BUILT_IN_RULES): string[] => sceneTypes(BUILT_IN_RULES[name]);

describe("what a saved scene is stored at", () => {
	it("states the one level its type declares, whatever level the reader views", () => {
		for (const viewing of ["all", Access.unrestricted, Access.confidential]) expect(storedAccessLevel(viewing, [Access.confidential])).toBe(Access.confidential);
	});

	it("states the level the reader views where its type declares several and that one among them", () => {
		expect(storedAccessLevel(Access.unrestricted, [Access.unrestricted, Access.confidential])).toBe(Access.unrestricted);
	});

	it("takes the least restricted declared level at least as restricted as both the viewed level and centred record's level, and refuses when none exists", () => {
		expect(storedAccessLevel(Access.unrestricted, [Access.unrestricted, Access.disclosed, Access.confidential], Access.confidential)).toBe(Access.confidential);
		expect(
			storedAccessLevel(Access.unrestricted, [Access.unrestricted, Access.disclosed, Access.confidential], Access.disclosed),
			"a scene is a new record, which every reader of a disclosed record reads",
		).toBe(Access.unrestricted);
		expect(
			storedAccessLevel(Access.unrestricted, [Access.disclosed, Access.confidential], Access.disclosed),
			"a type that declares no level a record is created at with those readers",
		).toBe(Access.confidential);
		expect(storedAccessLevel(Access.confidential, [Access.unrestricted, Access.disclosed, Access.confidential], Access.unrestricted)).toBe(Access.confidential);
		expect(() => storedAccessLevel(Access.unrestricted, [Access.unrestricted], Access.confidential)).toThrow(unsavableLevelRefusal([Access.unrestricted], Access.confidential));
		expect(() => storedAccessLevel(Access.confidential, [Access.unrestricted, Access.disclosed])).toThrow(
			unsavableLevelRefusal([Access.unrestricted, Access.disclosed], Access.confidential),
		);
	});

	it("refuses a level its type declares several of where the reader views all, which a record isn't stored at", () => {
		expect(() => storedAccessLevel(AccessQuery.all, [Access.unrestricted, Access.confidential])).toThrow(
			unsavableLevelRefusal([Access.unrestricted, Access.confidential], AccessQuery.all),
		);
	});
});

describe("scenes", () => {
	beforeEach(() => clearStoredFields("test-scene-view"));

	it("captures exactly the options a view persists, and doesn't capture an option it does not persist", () => {
		const view = mount();
		view.set({ overrides: { Email: false }, limit: 25, hovered: "Person" });
		expect(captureScene([view])).toEqual({ "test-scene-view": { overrides: { Email: false }, limit: 25 } });
	});

	it("returns a view to a scene, replacing what it holds rather than merging into it", () => {
		const view = mount();
		view.set({ overrides: { Email: false } });
		const scene = captureScene([view]);
		view.set({ overrides: { Email: true, Person: false, File: true }, limit: 99 });
		applyScene([view], scene);
		expect(view.read().overrides).toEqual({ Email: false });
		expect(view.read().limit).toBe(10);
	});

	it("returns an option the scene doesn't state to its initial value, so one scene's choice doesn't stay under the next", () => {
		const view = mount();
		applyScene([view], { "test-scene-view": { limit: 40 } });
		applyScene([view], { "test-scene-view": { overrides: { Email: false } } });
		expect(view.read()).toMatchObject({ overrides: { Email: false }, limit: 10 });
	});

	it("lets a view announce that its choices were restored, as it announces every other change to them", () => {
		const view = mount();
		applyScene([view], captureScene([view]));
		expect(view.announced).toBe(1);
	});

	it("fails on a scene naming an option the view does not persist, rather than half-applying", () => {
		const view = mount();
		expect(() => applyScene([view], { "test-scene-view": { hovered: "Person" } })).toThrow(unknownSceneOptionRefusal("test-scene-view", "hovered"));
	});

	it("fails on a scene naming a view that is not on the page", () => {
		expect(() => applyScene([mount()], { "other-view": { limit: 5 } })).toThrow(viewNotOnPageRefusal("other-view"));
	});
});

describe("what a built-in scene states it shows", () => {
	it("names in its text each term it links, so the refusal reads the terms its selection tests", () => {
		for (const [name, rule] of Object.entries(BUILT_IN_RULES)) {
			const { states, terms } = sceneTerms(rule);
			for (const term of terms) expect(states, name).toContain(term);
		}
	});
});

describe("the scene every deployment has", () => {
	/** A site that declares just enough: a request naming who performed it, a step naming what allowed it, and the
	 *  types those name. The site doesn't list scene members; the scene reads the declarations. */
	const site = {
		types: ["HttpRequest", "Endpoint", "SeqPath", "Principal", "Note", "Email", "Body"],
		idFields: {},
		rels: {
			HttpRequest: { performedBy: "performedBy", url: "identifier" },
			SeqPath: { allowedAction: "allowedAction", stepText: "content" },
			Principal: { publicKey: "publicKey" },
			Note: { attributedTo: "attributedTo" },
			Email: { subject: "name" },
		},
		edgeRanges: { HttpRequest: { target: ["Endpoint"], hasBody: ["Body"] }, SeqPath: { performedBy: ["Principal"] } },
		queryable: {},
		validTimeFields: {},
		ui: {},
	} as unknown as TCatalogSpec;

	it("reads its types off the site's own declarations, and reaches what they point at", () => {
		declareSpec(site);
		const types = typesOf(BUILT_IN_SCENE.network);
		expect(types, "what declares who acted or what allowed it, and what those point at").toEqual(["Endpoint", "HttpRequest", "Principal", "SeqPath"]);
		expect(types, "a record merely attributed to someone is not part of the exchange").not.toContain("Note");
		expect(types, "nor is what a record carries, as against who it came from and what it was aimed at").not.toContain("Body");
		expect(types, "nor is an ordinary record").not.toContain("Email");
	});

	it("is offered whether or not anything was ever saved, as the view and the types to show", () => {
		declareSpec(site);
		const scene = itemAt(builtInScenes(), 0);
		expect(scene.id).toBe(BUILT_IN_SCENE.network);
		expect(scene.state[SHU_TAG.POLYMORPHIC_GRAPH_VIEW], "an exchange reads as a sequence").toEqual({ viewType: "sequence", nodeLabels: true, edgeLabels: true });
		expect(scene.state[SHU_TAG.GRAPH_FILTER], "the exchange shown and everything else hidden, so the scene is the exchange rather than the graph with it added").toEqual({
			overrides: { Endpoint: true, HttpRequest: true, Principal: true, SeqPath: true, Note: false, Email: false, Body: false },
		});
	});

	it("doesn't offer a scene where a site doesn't declare an exchange", () => {
		declareSpec({ ...site, types: ["Email"], rels: { Email: { subject: "name" } }, edgeRanges: {} } as unknown as TCatalogSpec);
		expect(builtInScenes(), "a deployment without an exchange to show isn't offered a scene of one").toEqual([]);
	});
});

describe("the actuality scene every deployment with step records has", () => {
	const actualitySite = {
		types: ["SeqPath", "LogMessage", "Fact", "RunArtifact", "Principal", "Note", "Email", "Body"],
		instrumentationTypes: ["SeqPath", "LogMessage", "Fact", "RunArtifact"],
		rels: {
			SeqPath: { isPartOf: "isPartOf", precededBy: "precededBy", performedBy: "performedBy", askedIn: "inReplyTo", delegation: "capability" },
			LogMessage: { isPartOf: "isPartOf" },
			Fact: { wasGeneratedBy: "wasGeneratedBy" },
			RunArtifact: { isPartOf: "isPartOf" },
			Email: { subject: "name" },
		},
		edgeRanges: {
			SeqPath: { isPartOf: ["SeqPath"], precededBy: ["SeqPath"], performedBy: ["Principal"], askedIn: ["Note"], delegation: ["Resource"] },
			LogMessage: { isPartOf: ["SeqPath"] },
			Fact: { wasGeneratedBy: ["SeqPath"] },
			RunArtifact: { isPartOf: ["SeqPath"] },
		},
		queryable: {},
		validTimeFields: {},
		ui: {},
	} as unknown as TCatalogSpec;

	it("selects the spine seed, 1-hop attachments, and concrete context anchors while excluding generic Resource and unrelated domain types", () => {
		declareSpec(actualitySite);
		const types = typesOf(BUILT_IN_SCENE.actuality);
		expect(types).toEqual(["Fact", "LogMessage", "Note", "Principal", "RunArtifact", "SeqPath"]);
		expect(types).not.toContain("Email");
		expect(types).not.toContain("Body");
		expect(types).not.toContain("Resource");
	});

	it("offers the built-in actuality scene with spine view and uncluttered markers without locking view toggles", () => {
		declareSpec(actualitySite);
		const scene = builtInScenes().find((s) => s.id === BUILT_IN_SCENE.actuality);
		expect(scene).toBeDefined();
		expect(scene?.state[SHU_TAG.POLYMORPHIC_GRAPH_VIEW]).toEqual({ viewType: "spine", nodeLabels: false, edgeLabels: false });
		expect(scene?.state[SHU_TAG.GRAPH_FILTER]).toEqual({
			overrides: { Body: false, Email: false, Fact: true, LogMessage: true, Note: true, Principal: true, RunArtifact: true, SeqPath: true },
			perTypeLimit: SCENE_PER_TYPE_LIMIT,
		});
	});
});

describe("the tasks gantt scene every deployment with scheduled or dependency-linked tasks has", () => {
	const ganttSite = {
		types: ["Action", "SeqPath", "Note", "Email"],
		instrumentationTypes: ["SeqPath"],
		rels: {
			Action: { startTime: "startedAtTime", endTime: "endedAtTime", requires: "requires", actionStatus: "actionStatus" },
			SeqPath: { startedAtTime: "startedAtTime", endedAtTime: "endedAtTime", actionStatus: "actionStatus" },
			Note: { generatedAtTime: "generatedAtTime", startedAtTime: "startedAtTime", endedAtTime: "endedAtTime" },
			Email: { subject: "name" },
		},
		edgeRanges: { Action: { requires: ["Action"] } },
		queryable: {},
		validTimeFields: {},
		ui: {},
	} as unknown as TCatalogSpec;

	it("selects non-instrumentation task types from edge rels and actionStatus, excluding dated non-task records", () => {
		declareSpec(ganttSite);
		expect(typesOf(BUILT_IN_SCENE.tasksGantt)).toEqual(["Action"]);
	});

	it("leaves out a configuration type that states a schedule and dependencies, as it leaves out instrumentation", () => {
		declareSpec({
			...ganttSite,
			types: ["Action", "Binding"],
			configurationTypes: ["Binding"],
			rels: { Action: ganttSite.rels?.Action ?? {}, Binding: { startTime: "startedAtTime", endTime: "endedAtTime", requires: "requires", actionStatus: "actionStatus" } },
			edgeRanges: { Action: { requires: ["Action"] }, Binding: { requires: ["Binding"] } },
		} as unknown as TCatalogSpec);
		expect(typesOf(BUILT_IN_SCENE.tasksGantt)).toEqual(["Action"]);
	});

	it("selects edge-only dependency types without start/end fields", () => {
		declareSpec({
			...ganttSite,
			types: ["Milestone", "Note"],
			rels: { Milestone: { dependsOn: "dependsOn" }, Note: { startedAtTime: "startedAtTime", endedAtTime: "endedAtTime" } },
			edgeRanges: { Milestone: { dependsOn: ["Milestone"] } },
		} as unknown as TCatalogSpec);
		expect(typesOf(BUILT_IN_SCENE.tasksGantt)).toEqual(["Milestone"]);
	});

	it("falls back to non-instrumentation types with start and end when no type declares task status or dependencies", () => {
		declareSpec({
			types: ["Schedule", "Email", "SeqPath"],
			instrumentationTypes: ["SeqPath"],
			rels: {
				Schedule: { startedAtTime: "startedAtTime", endedAtTime: "endedAtTime" },
				SeqPath: { startedAtTime: "startedAtTime", endedAtTime: "endedAtTime" },
				Email: { subject: "name" },
			},
			edgeRanges: {},
			queryable: {},
			validTimeFields: {},
			ui: {},
		} as unknown as TCatalogSpec);
		expect(typesOf(BUILT_IN_SCENE.tasksGantt)).toEqual(["Schedule"]);
	});

	it("isn't offered where no type states a start and an end or a dependency, and a request for it states why, linking each term's definition", () => {
		declareSpec({ ...ganttSite, types: ["Email"], rels: { Email: { subject: "name", published: "published" } }, edgeRanges: {} } as unknown as TCatalogSpec);
		expect(builtInScenes().map((scene) => scene.id)).not.toContain(BUILT_IN_SCENE.tasksGantt);
		const refusal = sceneUnoffered(BUILT_IN_SCENE.tasksGantt);
		expect(refusal.error).toBe(
			"the tasks-gantt scene shows the types that declare a relation beneath time:intervalAfter, or a relation beneath schema:startTime and a relation beneath schema:endTime, and none of the types this page loaded declares any of these",
		);
		expect(refusal.remedy.do === "open-address" ? refusal.remedy.addresses.map(({ label, href }) => [label, href]) : []).toEqual([
			["time:intervalAfter", termPage(`${NAMESPACE.time}intervalAfter`)],
			["schema:startTime", "https://schema.org/startTime"],
			["schema:endTime", "https://schema.org/endTime"],
		]);
		expect(sceneUnoffered("mine").error, "a name no built-in scene has is one nobody saved").toBe(`no scene is saved under the name "mine"`);
		expect(sceneUnoffered("constructor").error, "a name an object inherits isn't a built-in scene").toBe(`no scene is saved under the name "constructor"`);
	});

	it("offers the built-in tasks gantt scene showing only task types in gantt layout, drawn in monochrome so its labels read", () => {
		declareSpec(ganttSite);
		const scene = builtInScenes().find((s) => s.id === BUILT_IN_SCENE.tasksGantt);
		expect(scene).toBeDefined();
		expect(scene?.state[SHU_TAG.POLYMORPHIC_GRAPH_VIEW]).toEqual({ viewType: "gantt", nodeLabels: true, edgeLabels: true, monochrome: true });
		expect(scene?.state[SHU_TAG.GRAPH_FILTER]).toMatchObject({ overrides: { Action: true, Email: false, Note: false, SeqPath: false } });
	});

	it("reads the scene a type declares its records open in, and none for a type that declares none", () => {
		declareSpec({ ...ganttSite, ui: { Action: { scene: BUILT_IN_SCENE.tasksGantt } } } as unknown as TCatalogSpec);
		expect(catalog().type("Action")?.scene).toBe(BUILT_IN_SCENE.tasksGantt);
		expect(catalog().type("Note")?.scene).toBeUndefined();
	});

	it("names each built-in layout that draws a type, and none for a type no layout draws", () => {
		declareSpec(ganttSite);
		expect(layoutsDrawing(["Action"])).toContainEqual({ id: BUILT_IN_SCENE.tasksGantt, viewType: "gantt" });
		expect(layoutsDrawing(["Note"]).map(({ id }) => id)).not.toContain(BUILT_IN_SCENE.tasksGantt);
	});

	it("opens on each task type's working set: the records whose declared status is open, named from the type's declarations", () => {
		declareSpec(ganttSite);
		const expected = 'actionStatus value "schema:PotentialActionStatus" or actionStatus value "schema:ActiveActionStatus"';
		expect(workingSetOf("Action")).toBe(expected);
		expect(builtInScenes().find((s) => s.id === BUILT_IN_SCENE.tasksGantt)?.state[SHU_TAG.GRAPH_FILTER]).toMatchObject({ queries: { Action: expected } });
		expect(workingSetOf("Email"), "a type that declares no status has no working set").toBeUndefined();
	});

	it("draws what the tasks gantt scene opens on: each task on its own row under the heading of the task it is part of, and an undated record in the section of its group", async () => {
		const partOf = "isPartOf";
		declareSpec({
			...ganttSite,
			rels: { ...ganttSite.rels, Action: { ...ganttSite.rels?.Action, [partOf]: LinkRelations.PART_OF.rel } },
			edgeRanges: { Action: { requires: ["Action"], [partOf]: ["Action"] } },
		});
		const view = builtInScenes().find((s) => s.id === BUILT_IN_SCENE.tasksGantt)?.state[SHU_TAG.POLYMORPHIC_GRAPH_VIEW] as Pick<TLayoutOptions, "viewType" | "grouped" | "groupBy">;
		expect(view).toMatchObject({ grouped: true, groupBy: partOf });
		const quad = (subject: string, predicate: string, object: string, objectType?: string): TQuad => ({
			subject,
			namedGraph: "Action",
			predicate,
			object,
			timestamp: 0,
			accessLevel: Access.confidential,
			objectType,
		});
		const task = (id: string, start: string, parent?: string): TQuad[] => [
			quad(id, LinkRelations.STARTED_AT_TIME.rel, `2026-12-07T${start}:00:00.000Z`),
			quad(id, LinkRelations.ENDED_AT_TIME.rel, "2026-12-07T14:00:00.000Z"),
			...(parent === undefined ? [] : [quad(id, partOf, parent, "Action")]),
		];
		const layout = new SceneLayout({ ...FORCE_LAYOUT, ...view, containerRels: catalog().containerEdges });
		const bake = "Bake the rye bread";
		await layout.feed([
			...task(bake, "06"),
			...task("Mill the rye flour", "07", bake),
			...task("Mix the rye dough", "09", bake),
			quad("A note", LinkRelations.CONTENT.rel, "text"),
		]);
		const sections = layout.ruler?.sections ?? [];
		expect(sections.map(({ title }) => title)).toContain(bake);
		const rowOf = new Map(layout.nodes.map((n) => [n.id, n.y]));
		expect(new Set(rowOf.values()).size).toBe(rowOf.size);
		const bakeHeading = sections.find(({ title }) => title === bake)?.y ?? Number.NEGATIVE_INFINITY;
		for (const bar of ["Mill the rye flour", "Mix the rye dough"]) expect(rowOf.get(bar)).toBeLessThan(bakeHeading);
		// A record that is part of nothing, such as the undated note, shares the section of the other records that are part of nothing, after its dated one.
		expect(rowOf.get("A note")).toBeLessThan(rowOf.get(bake) ?? Number.NaN);
		expect(rowOf.get("A note")).toBeGreaterThan(bakeHeading);
	});
});

describe("the proof scene every deployment whose records conform to tests has", () => {
	const proofSite = {
		types: ["Action", "TestCase", "Section", "Assertion", "FragmentSelector", "Email"],
		instrumentationTypes: ["Assertion"],
		rels: {
			Action: { requires: "requires", conformsTo: "conformsTo", agent: "agent", isPartOf: "isPartOf" },
			Assertion: { test: "context" },
			FragmentSelector: { conformsTo: "conformsTo" },
			Email: { subject: "name" },
		},
		edgeRanges: { Action: { requires: ["Action"], conformsTo: ["TestCase"], agent: ["Email"], isPartOf: ["Section"] }, Assertion: { test: ["TestCase"] } },
		queryable: {},
		validTimeFields: {},
		ui: {},
	} as unknown as TCatalogSpec;

	it("selects the types that conform to a record through an edge, the tests they conform to, the tasks they wait for and the records they are part of, and not a type that states a specification as a value", () => {
		declareSpec(proofSite);
		expect(typesOf(BUILT_IN_SCENE.proof).sort()).toEqual(["Action", "Section", "TestCase"]);
	});

	it("selects each kind of test criterion where a record conforms to the document that declares its test, and none where no record conforms to one", () => {
		const subClassOf = { TestCase: [EARL_TEST_CRITERION] };
		declareSpec({ ...proofSite, subClassOf, edgeRanges: { Action: { conformsTo: ["Email"] } } });
		expect(typesOf(BUILT_IN_SCENE.proof).sort()).toEqual(["Action", "Email", "TestCase"]);
		declareSpec({ ...proofSite, subClassOf, edgeRanges: {} });
		expect(typesOf(BUILT_IN_SCENE.proof)).toEqual([]);
	});

	it("offers the scene top-down with its nodes and edges labelled and its unlinked records pruned, showing those types alone, and names it as a layout that draws a task and a test", () => {
		declareSpec(proofSite);
		const scene = builtInScenes().find((s) => s.id === BUILT_IN_SCENE.proof);
		expect(scene?.state[SHU_TAG.POLYMORPHIC_GRAPH_VIEW]).toEqual({ viewType: "td", nodeLabels: true, edgeLabels: true, prune: true });
		expect(scene?.state[SHU_TAG.GRAPH_FILTER]).toMatchObject({ overrides: { Action: true, TestCase: true, Assertion: false, FragmentSelector: false, Email: false } });
		expect(layoutsDrawing(["TestCase"])).toContainEqual({ id: BUILT_IN_SCENE.proof, viewType: "td" });
		expect(layoutsDrawing(["Action"]).map(({ id }) => id)).toContain(BUILT_IN_SCENE.proof);
	});

	it("opens on the records that conform to a test and those they wait for, stated as one class expression over the type's own edges, and on every record of a type that states no such edge", () => {
		declareSpec({
			...proofSite,
			rels: { ...proofSite.rels, Action: { requires: LinkRelations.REQUIRES.rel, conformsTo: LinkRelations.CONFORMS_TO.rel, isPartOf: LinkRelations.PART_OF.rel } },
		});
		const conforming = "conformsTo some TestCase";
		expect(builtInScenes().find((s) => s.id === BUILT_IN_SCENE.proof)?.state[SHU_TAG.GRAPH_FILTER]).toMatchObject({
			queries: { Action: `${conforming} or inverse requires some ${conforming}` },
			perTypeLimit: SCENE_PER_TYPE_LIMIT,
		});
		expect(provedSetOf("Section"), "a type without an edge to a test has no such set").toBeUndefined();
	});

	it("isn't offered where no type conforms to a record through an edge, and a request for it states the term, linking its definition", () => {
		declareSpec({ ...proofSite, types: ["FragmentSelector", "Email"], edgeRanges: {} } as unknown as TCatalogSpec);
		expect(builtInScenes().map((scene) => scene.id)).not.toContain(BUILT_IN_SCENE.proof);
		const refusal = sceneUnoffered(BUILT_IN_SCENE.proof);
		expect(refusal.error).toBe(
			"the proof scene shows the types that declare a relation beneath dcterms:conformsTo to a record, and none of the types this page loaded declares any of these",
		);
		expect(refusal.remedy.do === "open-address" ? refusal.remedy.addresses.map(({ label }) => label) : []).toEqual(["dcterms:conformsTo"]);
	});
});

describe("the authority scene every deployment with authority or assertion records has", () => {
	const authoritySite = {
		types: ["Grant", "Assertion", "Principal", "Credential", "Passkey", "DIDDocument", "Person", "Actor", "Anchor", "Proof", "SeqPath", "Email", "Note", "Folder"],
		instrumentationTypes: ["SeqPath"],
		configurationTypes: ["Grant"],
		subClassOf: { Person: [PROV_AGENT], Folder: [AS_COLLECTION] },
		rels: {
			Grant: {
				allowedAction: LinkRelations.ALLOWED_ACTION.rel,
				invocationTarget: LinkRelations.INVOCATION_TARGET.rel,
				controller: LinkRelations.TO_ACTOR.rel,
				delegator: LinkRelations.ATTRIBUTED_TO.rel,
				grantedBy: LinkRelations.CONTEXT.rel,
				parentGrant: LinkRelations.IN_REPLY_TO.rel,
			},
			Assertion: { allowedAction: LinkRelations.ALLOWED_ACTION.rel, credential: LinkRelations.USED.rel, controller: LinkRelations.ATTRIBUTED_TO.rel },
			DIDDocument: { controller: LinkRelations.CONTROLLER.rel },
			Person: { name: LinkRelations.NAME.rel, email: LinkRelations.IDENTIFIER.rel },
			Actor: { verifiedDid: LinkRelations.SAME_AS.rel },
			Anchor: { accredits: LinkRelations.TO_ACTOR.rel },
			Proof: { wasAttributedTo: LinkRelations.WAS_ATTRIBUTED_TO.rel },
			SeqPath: { allowedAction: LinkRelations.ALLOWED_ACTION.rel },
			Email: { subject: "name" },
			Note: { content: "content" },
			Folder: { name: LinkRelations.NAME.rel },
		},
		edgeRanges: {
			Grant: { controller: ["Principal"], delegator: ["Principal"], grantedBy: ["Credential"], parentGrant: ["Grant"] },
			Assertion: { credential: ["Passkey"], controller: ["Principal"] },
			DIDDocument: { controller: ["Principal"] },
			Actor: { verifiedDid: ["Principal"] },
			Anchor: { accredits: ["Principal"] },
			Proof: { wasAttributedTo: ["Principal"] },
		},
		queryable: {},
		validTimeFields: {},
		ui: {},
	} as unknown as TCatalogSpec;

	it("shows the types that state both what they allow and where, with each type they link and each collection, which a permission can be over, and nothing else that states an action", () => {
		declareSpec(authoritySite);
		expect(typesOf(BUILT_IN_SCENE.authority)).toEqual(["Credential", "Folder", "Grant", "Principal"]);
	});

	it("offers the scene as a tree with labels and pruning enabled and the scene per-type limit", () => {
		declareSpec(authoritySite);
		const scene = builtInScenes().find((s) => s.id === BUILT_IN_SCENE.authority);
		expect(scene).toBeDefined();
		expect(scene?.state[SHU_TAG.POLYMORPHIC_GRAPH_VIEW]).toEqual({
			viewType: "tree-lr",
			nodeLabels: true,
			edgeLabels: true,
			prune: true,
			grouped: false,
			flatten: true,
			edgeStyle: "elbow",
			spacing: "compact",
			dragScope: "component",
		});
		expect(scene?.state[SHU_TAG.GRAPH_FILTER]).toEqual({
			overrides: {
				Actor: false,
				Anchor: false,
				Assertion: false,
				Credential: true,
				DIDDocument: false,
				Email: false,
				Folder: true,
				Grant: true,
				Note: false,
				Passkey: false,
				Person: false,
				Principal: true,
				Proof: false,
				SeqPath: false,
			},
			predicateOverrides: { delegator: false },
			perTypeLimit: SCENE_PER_TYPE_LIMIT,
		});
	});

	it("isn't offered where no type declares allowedAction or invocationTarget, and a request for it links both terms", () => {
		declareSpec({
			...authoritySite,
			types: ["Email", "Note"],
			configurationTypes: [],
			rels: { Email: { subject: "name" }, Note: { content: "content" } },
			edgeRanges: {},
		} as unknown as TCatalogSpec);
		expect(builtInScenes().map((scene) => scene.id)).not.toContain(BUILT_IN_SCENE.authority);
		const refusal = sceneUnoffered(BUILT_IN_SCENE.authority);
		expect(refusal.error).toBe(
			`the ${BUILT_IN_SCENE.authority} scene shows the types that declare a relation beneath ${LinkRelations.ALLOWED_ACTION.uri} and a relation beneath ${LinkRelations.INVOCATION_TARGET.uri}, and none of the types this page loaded declares any of these`,
		);
		expect(refusal.remedy.do === "open-address" ? refusal.remedy.addresses.map(({ label }) => label) : []).toEqual([
			LinkRelations.ALLOWED_ACTION.uri,
			LinkRelations.INVOCATION_TARGET.uri,
		]);
	});
});

describe("the options that show a stated graph", () => {
	const [view, focus] = [SHU_TAG.POLYMORPHIC_GRAPH_VIEW, { label: "Note", id: "n1" }];

	it("prune a scene about a record to that record's way, whatever the scene states, and leave a reader's own choice of what is drawn", () => {
		const unpruned = { [view]: { prune: false }, [SHU_TAG.GRAPH_FILTER]: {} };
		expect(shownState({ scene: "any", focus }, { scene: unpruned })[view]).toMatchObject({ follow: false, prune: true });
		expect(shownState({ scene: "any" }, { scene: unpruned })[view]).toMatchObject({ prune: false });
		expect(shownState({ focus }, { saved: unpruned })[view]).toMatchObject({ follow: true, prune: false });
		expect(shownState({ focus, follow: GRAPH_FOLLOW.off }, { saved: unpruned })[view], "an address that states whether it follows decides").toMatchObject({ follow: false });
		expect(shownState({ follow: GRAPH_FOLLOW.on }, { saved: unpruned })[view]).toMatchObject({ follow: true });
	});
});
