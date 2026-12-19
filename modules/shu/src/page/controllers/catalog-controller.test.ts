import { describe, it, expect, beforeEach } from "vitest";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { actorTypesFor, getEdgeRelMap, getSelectValues, getTypes, hasSelectValues, landingType, nameMediaOf, typeGroups, unfetchedValuesRefusal } from "./catalog-controller.js";
import { declareSpec } from "../../test/catalog-fixture.js";
import { newPage } from "../../test/setup.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { unreadStepsRefusal } from "../pipelines/held-catalog.js";

describe("a catalog read before actuality's steps", () => {
	beforeEach(() => newPage());

	it("throws and names what read it", () => {
		expect(() => getTypes()).toThrow(unreadStepsRefusal("the types"));
	});
});

describe("the catalog of the registry the page holds", () => {
	beforeEach(() => declareSpec({ types: ["Email"] }));

	it("derives the registry's catalog once across 1,000 reads", () => {
		const first = getEdgeRelMap();
		for (let read = 0; read < 1000; read++) expect(getEdgeRelMap()).toBe(first);
	});

	it("derives a registry read again", () => {
		const first = getEdgeRelMap();
		declareSpec({ types: ["Email"] });
		expect(getEdgeRelMap()).not.toBe(first);
	});
});

describe("the dropdown values of a type", () => {
	it("throws where a view reads the dropdowns of a type the page didn't read them for", () => {
		expect(hasSelectValues("NeverFetched")).toBe(false);
		expect(() => getSelectValues("NeverFetched")).toThrow(unfetchedValuesRefusal("NeverFetched"));
	});
});

describe("the types an exchange is between", () => {
	// A hidden type isn't fetched, so the quads don't state its edges point at it. The declaration states so regardless, so a
	// view that needs actors brings them back and doesn't draw bars without a participant on them.
	beforeEach(() =>
		declareSpec({
			types: ["Permit"],
			rels: { Permit: { issuedBy: LinkRelations.FROM_ACTOR.rel, filedIn: LinkRelations.TO_ACTOR.rel, about: LinkRelations.ATTACHMENT.rel } },
			edgeRanges: { Permit: { issuedBy: ["Party"], filedIn: ["Registry"], about: ["Cargo"] } },
		}),
	);

	it("names a shown type's actor edges' targets, whether or not anything of those types has been read", () => {
		expect(actorTypesFor(["Permit"]).sort()).toEqual(["Party", "Registry"]);
	});

	it("doesn't name actor types for an empty list of shown types, so a view brings back only the parties of the types it shows", () => {
		expect(actorTypesFor([])).toEqual([]);
	});
});

describe("the type the index opens on and the groups of types a view hides", () => {
	it("opens on the first declared type that isn't instrumentation or configuration", () => {
		declareSpec({ types: ["SeqPath", "Binding", "Email", "Person"], instrumentationTypes: ["SeqPath"], configurationTypes: ["Binding"] });
		expect(landingType()).toBe("Email");
	});

	it("lists each group that holds a type, with its types in declared order", () => {
		declareSpec({ types: ["SeqPath", "Binding", "Email", "Capability"], instrumentationTypes: ["SeqPath"], configurationTypes: ["Binding", "Capability"] });
		expect(typeGroups()).toEqual([
			{ group: "instrumentation", label: "Instrumentation", types: ["SeqPath"] },
			{ group: "configuration", label: "Configuration", types: ["Binding", "Capability"] },
		]);
	});

	it("is none where every declared type is in a hidden group", () => {
		declareSpec({ types: ["SeqPath"], instrumentationTypes: ["SeqPath"] });
		expect(landingType()).toBeUndefined();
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
