// @vitest-environment jsdom
// A record's view names its type as a link to the type's own view, which holds the description, and lists the record's fields.
import { MAKER } from "@haibun/core/lib/domains/domain-topology.js";
import { declareCatalog } from "../../test/catalog-fixture.js";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { pagePinned } from "../adapters/page-held.js";
import { CONTEXT_DOCUMENT_KEY } from "../graph/root.js";
import { render as renderInto } from "lit";
import { ShuEntityColumn, foldedTargets } from "./shu-entity-column.js";
import { buildConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { mapDefinitionsToDomains } from "@haibun/core/lib/domains/domains.js";
import { CONTEXT_DOCUMENT, contextDocumentAddress, HAIBUN_NS, LinkRelations, PROPERTY_HOLDS, SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { HYPERMEDIA } from "@haibun/core/lib/domains/protocol.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { refHref } from "./ref-navigation.js";
import { disclosure } from "./styles.js";
import { newPage, persistedTypeDefinition, refusalsIn } from "../../test/setup.js";
import { SHU_ATTR, SHU_TAG } from "../../domains/elements.js";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { recordIri } from "@haibun/core/lib/records/derivations/record-iri.js";
import { resolveOrigin } from "@haibun/core/lib/adapters/source-files.js";
import { SHU_CONCERNS, SHU_TARGETS } from "../../domains/concern-targets.js";
import { CONCERN_ATTRIBUTE, targetSelector, concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { RDF_TYPE_TERM } from "@haibun/core/lib/domains/vocabularies.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

/** The href of a link to a type's view, as the column's markup serializes it. */
const typeHref = (domain: string) => `href="${refHref({ kind: REF_DENOTES.type, target: { domain } })}"`;

/** The context document a site serves, as the page's one reader of it returns it: each field of the type the record is, stated
 *  as its genuine vocabulary IRI. A record names this document by address and carries none of these terms. */
const SERVED_CONTEXT = {
	"@version": 1.1,
	hbn: HAIBUN_NS,
	vcstatus: "https://w3id.org/vc-status#",
	Document: {
		"@id": "cred:Document",
		"@context": { type: { "@id": RDF_TYPE_TERM }, statusListIndex: { "@id": "vcstatus:statusListIndex" }, accessLevel: { "@id": "hbn:accessLevel" } },
	},
};

/** The name a Flag declares an edge and a Widget a property. */
const FLAGGED = "flags";

/** The page's read of its served context document, which the provenance test reads the address of. */
const readServedContextDocument = vi.fn(async () => SERVED_CONTEXT);
const GENERATING_STEP = { local: "actuality.0.1.2", external: "urn:uuid:step" } as const;

/** A record's view of `products`, showing its details where its pane would. */
const open = async (products: Record<string, unknown>, details = false): Promise<ShuEntityColumn> => {
	const el = document.createElement(SHU_TAG.ENTITY_COLUMN) as ShuEntityColumn;
	el.toggleAttribute(SHU_ATTR.SHOW_DETAILS, details);
	document.body.appendChild(el);
	el.openProducts(products);
	await el.updateComplete;
	return el;
};

describe("shu-entity-column type and fields", () => {
	beforeEach(() => {
		newPage();
		declareCatalog(
			buildConcernCatalog(
				mapDefinitionsToDomains(
					[
						persistedTypeDefinition("Widget", {
							description: "A widget.",
							properties: {
								name: LinkRelations.NAME.rel,
								note: LinkRelations.CONTEXT.rel,
								[FLAGGED]: LinkRelations.TAG.rel,
								source: { rel: LinkRelations.SOURCE.rel, iri: LinkRelations.SOURCE.uri, mediaType: MEDIA_TYPE.markdown },
								error: LinkRelations.ERROR.rel,
								sent: LinkRelations.PUBLISHED.rel,
								status: LinkRelations.ACTION_STATUS.rel,
							},
						}),
						persistedTypeDefinition("Flag", {
							edges: { [FLAGGED]: { rel: LinkRelations.INVALIDATED.rel, range: "Widget", reference: true, functional: true } },
							displayLabel: FLAGGED,
						}),
					],
					resolveOrigin,
				),
				[],
			),
		);
		if (!customElements.get(SHU_TAG.SPINNER)) customElements.define(SHU_TAG.SPINNER, class extends HTMLElement {});
		// The page's one reader of the context document its site serves: every column of this file reads a field's term from it.
		pagePinned(CONTEXT_DOCUMENT_KEY, () => ({ read: readServedContextDocument }));
	});

	it("shows a field its type declares a property though another type declares an edge of that name", async () => {
		const el = await open({ [HYPERMEDIA.TYPE]: "Widget", id: "x1", [FLAGGED]: "twice" });
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field"](FLAGGED)))?.textContent).toContain("twice");
	});

	it("renders the markdown of a field its type declares markdown, so a reader follows its links", async () => {
		const el = await open({ [HYPERMEDIA.TYPE]: "Widget", id: "x1", source: "[the review](#Widget:x2), item 3" });
		const source = el.shadowRoot?.querySelector(`${targetSelector(SHU_TARGETS["entity-field"]("source"))} ${SHU_TAG.MARKDOWN}`)?.shadowRoot;
		await vi.waitFor(() => expect(source?.querySelector(SHU_TAG.REF)?.textContent).toBe("the review"));
		expect(source?.textContent).toContain("the review, item 3");
	});

	it("is about no record where it shows products that don't state a type", async () => {
		const el = await open({ [HYPERMEDIA.SUMMARY]: "3 found", count: 3 });
		expect(el.presents()).toEqual([]);
		expect(el.paneSubject()).toBeNull();
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field"]("count")))?.textContent, "the products read as their fields").toContain("3");
		expect(
			[...(el.shadowRoot?.querySelectorAll("a[href]") ?? [])].map((link) => link.getAttribute("href")),
			"a field of no type leads to no type's records",
		).toEqual([]);
	});

	it("shows a revocation time that products state without a record, and no badge, which states a record's revocation", async () => {
		const revokedAt = "2026-11-30T09:15:00Z";
		const el = await open({ [LinkRelations.REVOKED.rel]: revokedAt }, true);
		expect(el.shadowRoot?.textContent).toContain(revokedAt);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field-revoked"](LinkRelations.REVOKED.rel)))).toBeNull();
	});

	it("is about the record its products state by its type and id, not by their summary", async () => {
		const el = await open({ [HYPERMEDIA.TYPE]: "Widget", [HYPERMEDIA.SUMMARY]: "one widget", id: "x1", name: "Example" });
		expect(el.presents()).toEqual([{ label: "Widget", id: "x1" }]);
	});

	it("holds the whole record as JSON in its details alone", async () => {
		const el = await open({ _type: "Widget", id: "x1", name: "Example", note: "n" });
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-json"]))).toBeNull();
	});

	it("states the reason a record holds for its failure first, as a refusal states it, and the whole reason in its field", async () => {
		const el = document.createElement(SHU_TAG.ENTITY_COLUMN) as ShuEntityColumn;
		document.body.appendChild(el);
		el.openProducts({ _type: "Widget", id: "x1", name: "Example", error: "the nonce does not match (W3C Data Integrity): challenge=abc" });
		await el.updateComplete;
		expect(refusalsIn(el)).toMatchObject([{ error: "the nonce does not match" }]);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field"]("error")))?.textContent).toContain("challenge=abc");
	});

	it("reads its identity, its reading and what links it before its details, whether or not its details show", async () => {
		const el = await open({ _type: "Widget", id: "x1", name: "Example", note: "n" }, true);
		const content = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-details"]));
		const children = [...(content?.children ?? [])];
		expect(children[0]?.textContent, "its title leads").toBe("Example");
		expect(children.at(-1)?.getAttribute(CONCERN_ATTRIBUTE.concern), "the details close the record").toBe(SHU_CONCERNS["record-details"]);
	});

	it("shows the fields its type declares in a visible fields section, and each other field in its details", async () => {
		const el = await open({ _type: "Widget", id: "x1", name: "Example", note: "what it was invoked for", meta: { a: 1 } });
		const root = el.shadowRoot;
		expect(root?.querySelector(targetSelector(SHU_TARGETS["entity-fields"]))).not.toBeNull();
		expect(root?.querySelector(targetSelector(SHU_TARGETS["entity-field"]("note")))?.textContent).toContain("what it was invoked for");
		expect(root?.querySelector(targetSelector(SHU_TARGETS["entity-field"]("meta"))), "an undeclared field is in the details, which are closed").toBeNull();
		const detailed = await open({ _type: "Widget", id: "x1", name: "Example", note: "n", meta: { a: 1 } }, true);
		// an object-valued field renders as formatted JSON
		expect(detailed.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["field-json"]("meta")))).not.toBeNull();
	});

	it("shows each field's value in full, and the whole record last in its details, as JSON in a disclosure", async () => {
		const error = `page.goto: Protocol error (Page.navigate): ${"a reason that runs well past any line ".repeat(4)}ends here`;
		const el = await open({ _type: "Widget", id: "x1", name: "Example", note: error }, true);
		expect(el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field"]("note")))?.textContent, "the value isn't cut").toContain(error);
		const record = el.shadowRoot?.querySelector(`${targetSelector(SHU_TARGETS["record-details"])} > ${targetSelector(SHU_TARGETS["record-json"])}:last-child`);
		expect(record?.querySelector(concernSelector({ concern: SHU_CONCERNS["json"] }))?.textContent, "the record is last, as JSON").toContain(`"${error}"`);
	});

	it.each([
		{ reference: referenceTo(SEQ_PATH_LABEL, GENERATING_STEP.local), id: GENERATING_STEP.local },
		{ reference: { "@id": recordIri(SEQ_PATH_LABEL, GENERATING_STEP.local), "@type": SEQ_PATH_LABEL }, id: GENERATING_STEP.local },
		{ reference: { "@id": GENERATING_STEP.external, "@type": SEQ_PATH_LABEL }, id: GENERATING_STEP.external },
	])("links a resource-valued field to its record: $id", async ({ reference, id }) => {
		const el = await open({ _type: "Widget", id: "x1", name: "Example", provenance: reference }, true);
		const field = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field"]("provenance")));
		expect(field?.querySelector(SHU_TAG.REF)?.getAttribute("linkTarget")).toBe(JSON.stringify({ persistedAs: SEQ_PATH_LABEL, id }));
		expect(field?.querySelector(concernSelector({ concern: SHU_CONCERNS["field-json"] }))).toBeNull();
		expect(el.copyOf("provenance")).toBe(reference["@id"]);
	});

	it("lists reference-only arrays as resource links and retains literal objects in the items table", async () => {
		const el = await open(
			{ _type: "Widget", id: "x1", name: "Example", peers: [referenceTo("Widget", "x2"), referenceTo("Widget", "x3")], items: [{ note: "literal item" }] },
			true,
		);
		const field = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-field"]("peers")));
		expect([...(field?.querySelectorAll(SHU_TAG.REF) ?? [])].map((ref) => JSON.parse(ref.getAttribute("linkTarget") ?? "{}"))).toEqual([
			{ persistedAs: "Widget", id: "x2" },
			{ persistedAs: "Widget", id: "x3" },
		]);
		expect(el.shadowRoot?.querySelectorAll(".items-table")).toHaveLength(1);
		expect(el.shadowRoot?.querySelector(".items-table")?.textContent).toContain("literal item");
		expect(el.copyOf("peers")).toBe("Widget:x2, Widget:x3");
	});

	it("links an items table's reference-valued cell to its record and shows a literal object as its structure", async () => {
		const el = await open({ _type: "Widget", id: "x1", name: "Example", items: [{ note: "literal item", about: referenceTo("Widget", "x2"), shape: { side: 2 } }] });
		const table = el.shadowRoot?.querySelector(".items-table");
		expect([...(table?.querySelectorAll(SHU_TAG.REF) ?? [])].map((ref) => JSON.parse(ref.getAttribute("linkTarget") ?? "{}"))).toEqual([{ persistedAs: "Widget", id: "x2" }]);
		expect(table?.querySelectorAll(concernSelector({ concern: SHU_CONCERNS["json"] })), "the object is a disclosure of its fields").toHaveLength(1);
		expect(table?.textContent, "the object isn't its raw JSON text").not.toContain(JSON.stringify({ side: 2 }));
		expect(table?.textContent).not.toContain('"@id"');
	});

	it("heads a record with its name as its title and when it was published, and leaves both out of its fields", async () => {
		const sent = "2026-11-30T09:15:00Z";
		const el = await open({ _type: "Widget", id: "x1", name: "Example", sent, ...Object.fromEntries(Array.from({ length: 8 }, (_, at) => [`field${at}`, `value ${at}`])) }, true);
		const root = el.shadowRoot;
		expect(root?.querySelector(`h2.entity-title${targetSelector(SHU_TARGETS["entity-field"]("name"))}`)?.textContent).toBe("Example");
		const time = root?.querySelector(`${targetSelector(SHU_TARGETS["entity-heading"])} time`);
		expect(time?.getAttribute("datetime")).toBe(sent);
		expect(time?.textContent).not.toBe(sent);
		const [declared, others] = [...(root?.querySelectorAll(targetSelector(SHU_TARGETS["entity-fields"])) ?? [])];
		const namesIn = (table: Element | undefined): (string | undefined)[] => [...(table?.querySelectorAll("td.field-name") ?? [])].map((td) => td.textContent.trim());
		expect(namesIn(declared), "the declared fields the record states").toEqual(["id"]);
		expect(namesIn(others), "every other field, in full, in the details").toEqual(Array.from({ length: 8 }, (_, at) => `field${at}`));
		expect(root?.textContent).toContain("Example");
		expect(declared?.textContent).not.toContain("Example");
	});

	it("heads a record whose type is titled by an edge with a link to the record the edge reaches, not with the edge's reference", async () => {
		const el = await open({ _type: "Flag", id: "f1", flags: referenceTo("Widget", "x2") });
		const heading = el.shadowRoot?.querySelector(`h2.entity-title${targetSelector(SHU_TARGETS["entity-field"]("flags"))}`);
		expect(JSON.parse(heading?.querySelector(SHU_TAG.REF)?.getAttribute("linkTarget") ?? "{}")).toEqual({ persistedAs: "Widget", id: "x2" });
		expect(heading?.textContent).not.toContain("@id");
	});

	it("heads a record with each key field its type declares, as its status, and leaves it out of its fields", async () => {
		const el = await open({ _type: "Widget", id: "x1", name: "Example", status: "schema:PotentialActionStatus" });
		const root = el.shadowRoot;
		const heading = root?.querySelector(targetSelector(SHU_TARGETS["entity-heading"]));
		const status = heading?.querySelector(targetSelector(SHU_TARGETS["entity-field"]("status")));
		expect(status?.textContent.trim()).toContain("PotentialActionStatus");
		expect(status?.previousElementSibling?.textContent.trim(), "the key field is named by its predicate").toBe("status");
		const [declared] = [...(root?.querySelectorAll(targetSelector(SHU_TARGETS["entity-fields"])) ?? [])];
		expect([...(declared?.querySelectorAll("td.field-name") ?? [])].map((td) => td.textContent.trim())).toEqual(["id"]);
	});

	it("shows a reference group's first targets and collapses the rest behind a disclosure naming how many", () => {
		const targets = ["a", "b", "c", "d", "e", "f"];
		const folded = (shown: readonly string[]): HTMLElement => {
			const into = document.createElement("div");
			renderInto(
				foldedTargets(shown, (content, count) => disclosure("More references", content, false, { count })),
				into,
			);
			return into;
		};
		const many = folded(targets);
		expect(many.querySelector(".shu-disclosure > summary")?.textContent.trim(), "the summary names how many targets it holds").toBe("More references (2)");
		expect(many.querySelector("details")?.textContent).toContain("e, f");
		expect(many.textContent).toContain("a, b, c, d");
		const few = folded(targets.slice(0, 4));
		expect(few.textContent, "a group within the threshold is listed whole").toBe("a, b, c, d");
		expect(few.querySelector("details")).toBeNull();
	});

	it("marks field provenance from the context document the record names by address: the genuine vocabulary, not a rel guess", async () => {
		const el = await open(
			{
				_type: "Document",
				id: "doc1",
				type: ["Document", "CommercialPermit"],
				statusListIndex: "0",
				accessLevel: Access.confidential,
				"@context": contextDocumentAddress(HAIBUN_NS),
			},
			true,
		);
		const details = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["record-details"]));
		const vocabulary = await vi.waitFor(() => {
			const found = details?.querySelector(targetSelector(SHU_TARGETS["record-vocabulary"]));
			if (found === undefined || found === null) throw new Error("the served context document isn't read yet");
			return found;
		}, 5000);
		expect(readServedContextDocument, "the column reads the document at the address the site serves it under").toHaveBeenCalledWith(CONTEXT_DOCUMENT.namespace);
		const html = el.shadowRoot?.innerHTML ?? "";
		// vcstatus is a standard vocabulary → its prefix is shown; hbn is haibun's own → faint. (Not mis-attributed to `as`.)
		expect(vocabulary.querySelector("summary")?.textContent.trim(), "the details hold each field's term, behind one disclosure").toBe("Vocabulary (3)");
		expect(vocabulary.querySelector(targetSelector(SHU_TARGETS.vocab("statusListIndex")))?.className).toContain("vocab-standard");
		expect(vocabulary.querySelector(targetSelector(SHU_TARGETS.vocab("accessLevel")))?.className).toContain("vocab-haibun");
		expect(vocabulary.textContent).toContain("vcstatus:statusListIndex");
		const label = el.shadowRoot
			?.querySelector(targetSelector(SHU_TARGETS["entity-field"]("statusListIndex")))
			?.closest("tr")
			?.querySelector(".field-name");
		expect(label?.textContent.trim(), "a field's label reads as its name alone").toBe("statusListIndex");
		// rdf:type renders as the standard @type keyword, each class an explorable link.
		expect(html).toContain(">@type</td>");
		expect(html).toContain(typeHref("CommercialPermit"));
		// Who may see the record is shown in its details as its field, without a heading of its own.
		const governance = el.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["entity-governance"]));
		expect(
			[...(governance?.querySelectorAll("tr") ?? [])].map((row) => [...row.querySelectorAll("td")].length),
			"its name and its value in cells apart",
		).toEqual([2]);
		expect(html).not.toContain(">Governance<");
	});
});

describe("a field whose relation points at a record (HM17)", () => {
	beforeEach(() => {
		newPage();
		declareCatalog(
			buildConcernCatalog(
				mapDefinitionsToDomains(
					[
						persistedTypeDefinition("Widget", {
							description: "A widget.",
							properties: { name: LinkRelations.NAME.rel, owner: { rel: LinkRelations.ATTRIBUTED_TO.rel, holds: PROPERTY_HOLDS.address, maker: MAKER.source } },
						}),
					],
					resolveOrigin,
				),
				[],
			),
		);
	});

	it("links its value, as a field of the iri range", async () => {
		const el = document.createElement(SHU_TAG.ENTITY_COLUMN) as ShuEntityColumn;
		document.body.appendChild(el);
		el.openProducts({ _type: "Widget", id: "x1", name: "Example", owner: "did:example:alice" });
		await el.updateComplete;
		expect(el.shadowRoot?.querySelector(`${targetSelector(SHU_TARGETS["entity-field"]("owner"))} a`)?.textContent).toBe("did:example:alice");
	});
});
