// @vitest-environment jsdom
/** A record's pane offers to edit its text where the type keeps the texts an edit replaces and the record offers the page its edit call, and shows the editor in the text's place. */
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { RECORD_REL } from "@haibun/core/lib/domains/hypermedia.js";
import { IndividualWithEdgesSchema } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { SHU_TAG } from "../../../domains/elements.js";
import { newPage, type TShuTestHandle } from "../../../test/setup.js";
import { ShuEntityColumn } from "../../components/shu-entity-column.js";
import type { TDraftedText } from "../domains/draft-session.js";
import { DraftInstance } from "../draft-instance.test-fake.js";
import type { ShuTextEditor } from "./shu-text-editor.js";

const ADA = "did:example:ada";
const LinksSchema = z.record(z.string(), z.unknown());

describe("the text of a record's pane", () => {
	let handle: TShuTestHandle;
	let text: TDraftedText;
	/** The rels of the calls the instance leaves out of the record. */
	let left: readonly string[];

	beforeEach(async () => {
		newPage();
		const instance = new DraftInstance();
		text = await instance.note("The cat sat.", Access.confidential);
		left = [];
		handle = instance.pageOf(ADA);
		const answers = instance.dispatchAs(ADA);
		handle.answers(async (method, params, link) => {
			const answered = await answers(method, params, link);
			if (params.label !== text.record.label) return answered;
			const read = IndividualWithEdgesSchema.parse(answered);
			const links = Object.entries(LinksSchema.parse(read.vertex._links)).filter(([rel]) => !left.includes(rel));
			return { ...read, vertex: { ...read.vertex, _links: Object.fromEntries(links) } };
		});
	});
	afterEach(() => handle.teardown());

	const opened = async () => {
		const pane = document.body.appendChild(new ShuEntityColumn());
		await pane.open(text.record.id, text.record.label);
		await vi.waitFor(() => expect(pane.renderRoot.textContent).toContain("The cat sat."));
		return pane;
	};
	const control = (pane: ShuEntityColumn) => pane.renderRoot.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["edit-text"]));

	it("is edited in its place, and read again once the person closes the editor", async () => {
		const pane = await opened();
		control(pane)?.click();
		await pane.updateComplete;
		expect(pane.renderRoot.querySelector<ShuTextEditor>(SHU_TAG.TEXT_EDITOR)?.drafted).toEqual(text);
		expect(control(pane)?.getAttribute("aria-pressed")).toBe("true");
		control(pane)?.click();
		await pane.updateComplete;
		expect(pane.renderRoot.querySelector(SHU_TAG.TEXT_EDITOR)).toBeNull();
	});

	it("offers no editor to a page that the record offers no edit", async () => {
		left = [RECORD_REL.edit];
		expect(control(await opened())).toBeNull();
	});
});
