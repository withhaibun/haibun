import { describe, it, expect, beforeEach } from "vitest";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { catalog, getSelectValues, graphOfRecord, graphOfTypes, hasSelectValues, nameMediaOf, undeclaredIn, unfetchedValuesRefusal } from "./catalog-controller.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { GRAPH_PARAM, INITIAL_ROUTE } from "../domains/route.js";
import { graphRoute, type TGraphShown } from "../derivations/graph-shown.js";
import { patched } from "../derivations/address.js";
import { VIEW } from "../graph/domains/views.js";
import { newPage } from "../../test/setup.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { unreadStepsRefusal } from "../pipelines/held-catalog.js";

describe("a catalog read before actuality's steps", () => {
	beforeEach(() => newPage());

	it("throws and names what is read", () => {
		expect(() => catalog().labels).toThrow(unreadStepsRefusal("the concern catalog"));
	});
});

describe("the catalog of the registry the page holds", () => {
	beforeEach(() => declareSpec({ types: ["Email"] }));

	it("derives the registry's catalog once across 1,000 reads", () => {
		const first = catalog().edgeRels;
		for (let read = 0; read < 1000; read++) expect(catalog().edgeRels).toBe(first);
	});

	it("derives a registry read again", () => {
		const first = catalog().edgeRels;
		declareSpec({ types: ["Email"] });
		expect(catalog().edgeRels).not.toBe(first);
	});
});

describe("the dropdown values of a type", () => {
	it("throws where a view reads the dropdowns of a type the page didn't read them for", () => {
		expect(hasSelectValues("NeverFetched")).toBe(false);
		expect(() => getSelectValues("NeverFetched")).toThrow(unfetchedValuesRefusal("NeverFetched"));
	});
});

describe("the type the index opens on and the groups of types a view hides", () => {
	it("opens on the first declared type that isn't instrumentation or configuration", () => {
		declareSpec({ types: ["SeqPath", "Binding", "Email", "Person"], instrumentationTypes: ["SeqPath"], configurationTypes: ["Binding"] });
		expect(catalog().landingType).toBe("Email");
	});

	it("lists each group that holds a type, with its types in declared order", () => {
		declareSpec({ types: ["SeqPath", "Binding", "Email", "Capability"], instrumentationTypes: ["SeqPath"], configurationTypes: ["Binding", "Capability"] });
		expect(catalog().groups).toEqual([
			{ group: "instrumentation", label: "Instrumentation", types: ["SeqPath"] },
			{ group: "configuration", label: "Configuration", types: ["Binding", "Capability"] },
		]);
	});

	it("is none where every declared type is in a hidden group", () => {
		declareSpec({ types: ["SeqPath"], instrumentationTypes: ["SeqPath"] });
		expect(catalog().landingType).toBeUndefined();
	});
});

describe("a type's name field's media", () => {
	beforeEach(() => newPage());

	it("is the media its name field declares, and none where the name field declares none", () => {
		declareSpec({ types: ["Memo", "Tag"], rels: { Memo: { title: "name" }, Tag: { title: "name" } }, fieldMedia: { Memo: { title: MEDIA_TYPE.markdown } } });
		expect(nameMediaOf("Memo")).toBe(MEDIA_TYPE.markdown);
		expect(nameMediaOf("Tag")).toBeUndefined();
	});
});

describe("the graph of a view's records", () => {
	const [EVENT, NOTE, TASK, GHOST] = ["Event", "Note", "Action", "Ghost"];
	beforeEach(() => {
		newPage();
		declareSpec({
			types: [EVENT, NOTE, TASK],
			rels: { [EVENT]: { begins: LinkRelations.START_TIME.rel, title: "name" }, [NOTE]: { title: "name" }, [TASK]: { begins: LinkRelations.START_TIME.rel } },
			edgeRanges: { [NOTE]: { about: [EVENT] } },
			ui: { [TASK]: { scene: "tasks-gantt" } },
		});
	});

	it("is along time where each type declares when its records start, in the scene one type declares, and of the declared types alone", () => {
		expect(graphOfTypes([EVENT])).toEqual({ types: [EVENT], layout: VIEW.gantt });
		expect(graphOfTypes([EVENT, NOTE, EVENT, GHOST], { [NOTE]: "title value 'door'" })).toEqual({ types: [EVENT, NOTE], queries: { [NOTE]: "title value 'door'" } });
		expect(graphOfTypes([TASK]), "a type's own scene states its layout and its types").toEqual({ scene: "tasks-gantt" });
		expect([graphOfTypes([GHOST]), graphOfTypes([])]).toEqual([undefined, undefined]);
	});

	it("marks one record, and is none for a record of an undeclared type or before the page holds a catalog", () => {
		expect(graphOfRecord({ label: NOTE, id: "1" })).toEqual({ focus: { label: NOTE, id: "1" } });
		expect(graphOfRecord({ label: GHOST, id: "1" })).toBeUndefined();
		newPage();
		expect([graphOfRecord({ label: NOTE, id: "1" }), graphOfTypes([NOTE])]).toEqual([undefined, undefined]);
	});

	it.each<[string, TGraphShown, string[]]>([
		["a declared type, field, edge and record", { types: [NOTE], queries: { [NOTE]: "title value 'door' and about some Event" }, focus: { label: EVENT, id: "1" } }, []],
		["a field of the record a relation reaches, which the read resolves", { queries: { [NOTE]: "about some (Event and begins value 'x')" } }, []],
		["an undeclared type", { types: [NOTE, GHOST] }, [GRAPH_PARAM.TYPES]],
		["an undeclared field", { queries: { [NOTE]: "colour value 'red'" } }, [GRAPH_PARAM.QUERIES]],
		["another type's field", { queries: { [NOTE]: "begins value 'x'" } }, [GRAPH_PARAM.QUERIES]],
		["a query of an undeclared type", { queries: { [GHOST]: "title value 'x'" } }, [GRAPH_PARAM.QUERIES]],
		["a query that isn't a class expression", { queries: { [NOTE]: "title value" } }, [GRAPH_PARAM.QUERIES]],
		["a record of an undeclared type", { focus: { label: GHOST, id: "1" } }, [GRAPH_PARAM.FOCUS]],
	])("an address that states %s is checked for the names the catalog declares", (_, shown, refused) =>
		expect(undeclaredIn(patched(INITIAL_ROUTE, graphRoute(shown)))).toEqual(refused),
	);
});
