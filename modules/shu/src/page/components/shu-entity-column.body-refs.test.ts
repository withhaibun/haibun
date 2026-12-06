// @vitest-environment jsdom
/**
 * A record's body is shown in a sandboxed iframe, where a reference doesn't work, so the references the body makes are
 * listed beside it, once each: a markdown body's `#Type:id` links and an HTML body's.
 */
import { type TCatalogSpec, declareSpec } from "../../test/catalog-fixture.js";
import { bodyRendered, newPage } from "../../test/setup.js";
import { beforeEach, describe, expect, it } from "vitest";
import { REF_DENOTES } from "@haibun/core/lib/domains/typed-links.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { ShuEntityColumn } from "./shu-entity-column.js";
import { provideLayout } from "../../test/jsdom-layout.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";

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

/** The references listed beside a body of this text and media type. */
async function refsBeside(content: string, mediaType: string) {
	const column = document.body.appendChild(new ShuEntityColumn());
	column.openProducts({ _type: NOTE, _summary: "n-1", id: "n-1", hasBody: [{ id: "b-1", content, mediaType }] });
	await bodyRendered(column);
	return [...(column.shadowRoot?.querySelectorAll(`${targetSelector(SHU_TARGETS["body-refs"])} shu-ref`) ?? [])].map((ref) => [
		ref.getAttribute("kind"),
		JSON.parse(ref.getAttribute("linkTarget") ?? "{}"),
	]);
}

describe("the references a record's body makes", () => {
	beforeEach(() => {
		newPage();
		provideLayout();
		declareSpec(META);
		document.body.innerHTML = "";
	});

	it("are listed beside the body, once each, from markdown and from HTML", async () => {
		const survey = [REF_DENOTES.individual, { persistedAs: SURVEY, id: "s-1" }];
		expect(await refsBeside(`See [the survey](#${SURVEY}:s-1), [again](#${SURVEY}:s-1) and [surveys](#${SURVEY}).`, MEDIA_TYPE.markdown)).toEqual([
			survey,
			[REF_DENOTES.type, { domain: SURVEY }],
		]);
		expect(await refsBeside(`<p>See <a href="#${SURVEY}:s-1">the survey</a> and <a href="#intro">below</a>.</p>`, MEDIA_TYPE.html)).toEqual([survey]);
	});

	it("are empty where the body doesn't make a reference", async () => {
		expect(await refsBeside("Plain words.", MEDIA_TYPE.markdown)).toEqual([]);
	});
});
