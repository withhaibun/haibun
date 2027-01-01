// @vitest-environment jsdom
/**
 * A field whose type declares it an edge names a record, so it renders as a link to that record wherever a view shows
 * it: a thread card's sender, a key a delegation names, an item an items table lists. A field declared as anything else
 * is its text.
 */
import { type TCatalogSpec, declareSpec } from "../../test/catalog-fixture.js";
import { newPage, serveThePage } from "../../test/setup.js";
import { beforeEach, describe, expect, it } from "vitest";
import { render } from "lit";
import { LinkRelations, PRINCIPAL_LABEL } from "@haibun/core/lib/domains/resources.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { fieldRef } from "./shu-ref.js";
import "./shu-ref-element.js";
import { ShuPageKey } from "./shu-page-key.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { paneHref } from "../derivations/pane-kinds.js";
import { SHU_TAG } from "../../domains/elements.js";

const [EMAIL, PERSON, NOTE] = ["Email", "Person", "Note"];
const [SENDER, SUBJECT] = ["from", "subject"];
const ADDRESS = "sender@example.com";
const KEY = "did:key:z6MkexampleKey";
const META: TCatalogSpec = {
	types: [EMAIL, PERSON, NOTE],
	idFields: { [EMAIL]: "messageId", [PERSON]: "id", [NOTE]: "id" },
	rels: { [EMAIL]: { messageId: LinkRelations.IDENTIFIER.rel, [SENDER]: LinkRelations.ATTRIBUTED_TO.rel, [SUBJECT]: LinkRelations.NAME.rel }, [PERSON]: {}, [NOTE]: {} },
	edgeRanges: { [EMAIL]: { [SENDER]: [PERSON] } },
	queryable: {},
	validTimeFields: {},
	ui: {},
};

/** The references rendered under `root`, as the kind and target each names. */
const refsIn = (root: ParentNode) => [...root.querySelectorAll(SHU_TAG.REF)].map((ref) => [ref.getAttribute("kind"), JSON.parse(ref.getAttribute("linkTarget") ?? "{}")]);

beforeEach(() => {
	newPage();
	serveThePage();
	declareSpec(META);
});

describe("a field a type declares an edge", () => {
	it("links the record it names, and a field declared as anything else is its text", () => {
		const host = document.body.appendChild(document.createElement("div"));
		render([fieldRef(EMAIL, SENDER, ADDRESS), fieldRef(EMAIL, SUBJECT, "hello")], host);
		expect(refsIn(host)).toEqual([[REF_DENOTES.individual, { persistedAs: PERSON, id: ADDRESS }]]);
		expect(host.textContent, "and the subject reads as its text").toContain("hello");
	});
});

describe("a key a delegation names", () => {
	it("links the Principal it is recorded as", async () => {
		const key = document.body.appendChild(new ShuPageKey());
		key.setAttribute("controller", KEY);
		await key.updateComplete;
		expect(refsIn(key.shadowRoot as ParentNode)).toEqual([[REF_DENOTES.individual, { persistedAs: PRINCIPAL_LABEL, id: KEY }]]);
	});
});

describe("an items table", () => {
	it("links each item that names its type and identity to that record", async () => {
		const column = document.body.appendChild(new ShuEntityColumn());
		column.openProducts({ _type: NOTE, _summary: "n-1", id: "n-1", title: "a note", listed: [{ "@id": recordIri(NOTE, "n-2"), "@type": NOTE, title: "another" }] });
		await column.updateComplete;
		const linked = [...(column.shadowRoot?.querySelectorAll(".items-table a") ?? [])].map((anchor) => anchor.getAttribute("href"));
		expect(linked).toEqual([paneHref({ paneType: "entity", persistedAs: NOTE, id: "n-2" })]);
	});
});
