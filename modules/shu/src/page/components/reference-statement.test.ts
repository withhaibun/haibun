// @vitest-environment jsdom
/** A record the instance holds only as a reference is stated with what refers to it, the document that declares it and one remedy, and never as a refused call. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "lit";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { REFUSAL_CAUSE, type TUnheldCause } from "@haibun/core/lib/domains/refusal.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { makeEntityDispatch, setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { catalogOf } from "../../test/catalog-fixture.js";
import { getAvailableSteps } from "../controllers/registry-controller.js";
import { REFERENCE_MARK_STYLE } from "../derivations/status-mark.js";
import { MAY_ARRIVE_SAID, referenceTpl } from "./reference-statement.js";
import { SHU_TAG } from "../../domains/elements.js";

const ACTION = "Action";
const ROW = { persistedAs: ACTION, id: "lane-mdld" };
const PARENT = { persistedAs: ACTION, id: "lane-step-language" };
const DOCUMENT = { persistedAs: "File", id: "lanes.md" };
const NAMED: TUnheldCause = { cause: REFUSAL_CAUSE.unheld, ref: ROW, namedBy: [{ record: PARENT, rel: LinkRelations.REQUIRES.rel }] };
const declared = (featureRuns: boolean, held = false): TUnheldCause => ({ ...NAMED, definedBy: { record: DOCUMENT, held, featureRuns } });

describe("the statement of a reference", () => {
	let handle: TShuTestHandle;
	beforeEach(async () => {
		handle = setupShuTest({ dispatch: makeEntityDispatch({ entity: () => ({}), concerns: catalogOf({ types: [ACTION] }) }) });
		await getAvailableSteps();
	});
	afterEach(() => handle.teardown());

	const drawn = (cause: TUnheldCause): Element => {
		const host = document.createElement("div");
		render(referenceTpl(cause), host);
		const statement = host.querySelector(concernSelector(pageConcern("reference-statement")));
		if (statement === null) throw new Error("the statement of the reference isn't drawn");
		return statement;
	};
	const linked = (statement: Element) => [...statement.querySelectorAll(SHU_TAG.REF)].map((ref) => JSON.parse(ref.getAttribute("linkTarget") ?? "null"));

	it("names the record, the record that refers to it and the document that declares it, with the remedy that opens the document, and no refusal", () => {
		const statement = drawn(declared(false));
		expect(linked(statement)).toEqual([ROW, PARENT, DOCUMENT, DOCUMENT]);
		expect(statement.querySelector(concernSelector(pageConcern("reference-remedy")))?.getAttribute("linkTarget")).toBe(JSON.stringify(DOCUMENT));
		expect(statement.textContent).toContain(REFERENCE_MARK_STYLE.symbol.glyph);
		expect(statement.querySelector(SHU_TAG.REFUSAL)).toBeNull();
	});

	it("opens the type's records where no link names a document", () => {
		expect(linked(drawn(NAMED))).toEqual([ROW, PARENT, { domain: ACTION }]);
	});

	it("states that the record may still arrive while the feature that read its link runs, and doesn't once the feature has ended", () => {
		expect(drawn(declared(true)).textContent).toContain(MAY_ARRIVE_SAID);
		expect(drawn(declared(false)).textContent).not.toContain(MAY_ARRIVE_SAID);
	});
});
