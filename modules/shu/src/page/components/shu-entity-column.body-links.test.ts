// @vitest-environment jsdom
/**
 * A record's body the page renders shows inline, and each of its links is the page's link component, `<shu-ref>`: a record, a type,
 * an address outside the store, or a link that opens nothing, which states why.
 */
import { type TCatalogSpec, declareSpec } from "../../test/catalog-fixture.js";
import { bodyRendered, newPage } from "../../test/setup.js";
import { beforeEach, describe, expect, it } from "vitest";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { LINK_TARGET } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { pathWithoutDocumentReason } from "@haibun/core/lib/mdld/derivations/link-resolution.js";
import { SHU_TAG } from "../../domains/elements.js";

const [NOTE, SURVEY] = ["Note", "SiteSurvey"];
const META: TCatalogSpec = {
	types: [NOTE, SURVEY],
	idFields: { [NOTE]: "id", [SURVEY]: "id" },
	rels: { [NOTE]: { id: "identifier" }, [SURVEY]: { id: "identifier" } },
	edgeRanges: {},
	queryable: {},
	validTimeFields: {},
	ui: {},
};

/** The links of a body of this text and media type, as the page shows them. */
async function linksOf(content: string, mediaType: string) {
	const column = document.body.appendChild(new ShuEntityColumn());
	column.openProducts({ _type: NOTE, _summary: "n-1", id: "n-1", hasBody: [{ id: "b-1", content, mediaType }] });
	await bodyRendered(column);
	return [...(column.shadowRoot?.querySelectorAll(`${targetSelector(SHU_TARGETS["body-content"])} ${SHU_TAG.REF}`) ?? [])].map((ref) => [
		ref.getAttribute("kind"),
		JSON.parse(ref.getAttribute("linkTarget") ?? "{}"),
	]);
}

describe("the links of a record's body", () => {
	beforeEach(() => {
		newPage();
		declareSpec(META);
	});

	it("are each the page's link component, in the body the page renders, so each opens its target", async () => {
		const links = await linksOf(
			`See [the survey](#${SURVEY}:s-1), [surveys](#${SURVEY}), [the model](https://www.w3.org/TR/annotation-model/) and [a path](../a.md).`,
			MEDIA_TYPE.markdown,
		);
		expect(links.slice(0, 3)).toEqual([
			[REF_DENOTES.individual, { persistedAs: SURVEY, id: "s-1" }],
			[REF_DENOTES.type, { domain: SURVEY }],
			[LINK_TARGET.external, { href: "https://www.w3.org/TR/annotation-model/" }],
		]);
		expect(links[3]).toEqual([LINK_TARGET.unresolved, { href: "../a.md", reason: pathWithoutDocumentReason("../a.md") }]);
	});

	it("are none where the body doesn't make a link", async () => {
		expect(await linksOf("Plain words.", MEDIA_TYPE.markdown)).toEqual([]);
	});
});
