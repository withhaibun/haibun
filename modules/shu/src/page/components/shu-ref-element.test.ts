// @vitest-environment jsdom
/**
 * A reference lit reuses for another record shows that record: its text and its address follow the attributes. A reference to a record
 * that carries bytes (its type declares a `content` call, as a File's does) is the page's one file view: it reads the bytes through the
 * call its type declares, shows them as an image where the reference shows its image, and shows the refusal's remedy where the caller
 * may not read them. It links the record's view, which saves the file.
 */
import { Access } from "@haibun/core/lib/domains/resources.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { html, render, type TemplateResult } from "lit";
import { REF_DENOTES, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { recordKey } from "@haibun/core/lib/records/domains/unit.js";
import type { TShownRecord } from "../controllers/record-context.js";
import { RecordHost } from "../controllers/record-context.test-fake.js";
import { UNHELD_LINK } from "./link-styles.js";
import { passedStatementTpl, recordRef, statementRef } from "./shu-ref.js";
import "./shu-ref-element.js";
import type { ShuRef } from "./shu-ref-element.js";
import { renderRef, type TRef } from "../derivations/markdown.js";
import { refHref } from "./ref-navigation.js";
import { safeHTML } from "../derivations/safe-html.js";
import { newPage, stepsShown, refusalsIn, stepNames } from "../../test/setup.js";
import { catalogOf, declareRegistry, type TCatalogSpec } from "../../test/catalog-fixture.js";
import type { TFileCall } from "../controllers/catalog-controller.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { RECORD_CHANGE } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

URL.createObjectURL = () => FILE_BYTES;

const CONTENT_OF = stepMethodName("FileStepper", "contentOf");

/** The calls the page made the file's reader follow, as the reference derived them from its type's declaration. */
const fileReads = vi.hoisted(() => ({ calls: [] as TFileCall[], refuse: undefined as unknown }));
/** The address the page shows the file's bytes at. */
const FILE_BYTES = "blob:haibun.test/shot.png";

vi.mock("../controllers/file-controller.js", () => ({
	readFile: vi.fn((call: TFileCall) => {
		fileReads.calls.push(call);
		return fileReads.refuse === undefined ? Promise.resolve(new Blob([], { type: MEDIA_TYPE.png })) : Promise.reject(fileReads.refuse);
	}),
}));

/** The File the reference names, and the words it shows it by. */
const SHOT = { kind: REF_DENOTES.individual, target: { persistedAs: "File", id: "docs/shot.png" } } satisfies TRef;
const WORDS = "the shot";

/** The catalog the file references are read against: a File's records carry bytes, read by the file stepper's `contentOf`. */
const FILE_SPEC: TCatalogSpec = { types: ["File"], links: { File: { content: { method: CONTENT_OF, param: "file", summary: "Open the file" } } } };

/** A record a view shows, which names `unheld`, each a record the store holds only as a reference. */
const naming = (...unheld: TIndividualAddress[]): TShownRecord => ({
	address: { persistedAs: "Task", id: "t0" },
	links: {},
	unheld: new Set(unheld.map(({ persistedAs, id }) => recordKey({ label: persistedAs, id }))),
	changed: new Map(),
});

/** Opens a reference in a page that holds the catalog and steps above, and waits until it shows the image it read, or the refusal of that read. A
 *  reference that only links the file reads nothing. */
async function openReference(markup: TemplateResult, readsBytes = true): Promise<ShuRef> {
	const host = document.body.appendChild(document.createElement("div"));
	render(markup, host);
	const ref = host.querySelector(SHU_TAG.REF) as ShuRef | null;
	if (ref === null) throw new Error("the template doesn't render a reference");
	await ref.updateComplete;
	if (readsBytes) await vi.waitFor(() => expect(ref.shadowRoot?.querySelector("img") !== null || refusalsIn(ref).length > 0, "the reference read its file").toBe(true));
	return ref;
}

describe("<shu-ref>", () => {
	it("shows the record its attributes name now, after lit binds it to another", async () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		render(recordRef({ persistedAs: "Task", id: "t1" }, "the first"), host);
		render(recordRef({ persistedAs: "Task", id: "t2" }, "the second"), host);
		const ref = host.querySelector(SHU_TAG.REF) as ShuRef | null;
		if (ref === null) throw new Error("the template doesn't render a reference");
		await ref.updateComplete;
		const shown = ref.shadowRoot;
		expect(shown?.querySelector("code")?.textContent).toBe("the second");
		expect(shown?.querySelector("a")?.getAttribute("href")).toContain("t2");
	});

	it("draws a record that the view's record names and the store doesn't hold as an absent target, and as any link once the store holds it", async () => {
		const host = document.body.appendChild(new RecordHost());
		host.record.setValue(naming({ persistedAs: "Task", id: "t1" }));
		render(recordRef({ persistedAs: "Task", id: "t1" }, "the first"), host);
		const ref = host.querySelector(SHU_TAG.REF) as ShuRef | null;
		if (ref === null) throw new Error("the template doesn't render a reference");
		await ref.updateComplete;
		expect(ref.shadowRoot?.querySelector("a")?.classList.contains(UNHELD_LINK)).toBe(true);
		expect(ref.shadowRoot?.querySelector("a")?.getAttribute("href"), "a reader still follows it").toContain("t1");
		host.record.setValue(naming());
		await ref.updateComplete;
		expect(ref.shadowRoot?.querySelector("a")?.classList.contains(UNHELD_LINK)).toBe(false);
	});

	it("marks a link to a record that changed after the record that holds the link was written, and no other link", async () => {
		const host = document.body.appendChild(new RecordHost());
		const [changed, same] = [
			{ persistedAs: "Task", id: "t1" },
			{ persistedAs: "Task", id: "t2" },
		];
		host.record.setValue({ ...naming(), changed: new Map([[recordKey({ label: changed.persistedAs, id: changed.id }), RECORD_CHANGE.changed]]) });
		render(html`${recordRef(changed, "the first")}${recordRef(same, "the second")}`, host);
		const refs = [...host.querySelectorAll<ShuRef>(SHU_TAG.REF)];
		await Promise.all(refs.map((ref) => ref.updateComplete));
		const marks = refs.map((ref) => ref.shadowRoot?.querySelector(`a ${concernSelector(pageConcern("link-changed"))}`)?.getAttribute("title"));
		expect(marks).toEqual(["changed after this was written", undefined]);
	});

	it("shows a statement a record holds as its line, which links its step, and takes no other value as a statement", () => {
		const method = stepMethodName("Permits", "renewPermit");
		const stated = { statement: { functor: method, args: [], options: [] }, line: "renew the permit" };
		const host = document.body.appendChild(document.createElement("div"));
		render(html`${statementRef(stated)}`, host);
		const ref = host.querySelector(SHU_TAG.REF);
		expect([ref?.getAttribute("kind"), ref?.getAttribute("linktarget"), ref?.getAttribute("text")]).toEqual(["step", JSON.stringify({ method }), stated.line]);
		expect([statementRef(stated.line), statementRef({ line: stated.line })]).toEqual([undefined, undefined]);
	});

	it("passedStatementTpl formats SYMBOLS.passed.glyph with statement and links method and path", () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		render(passedStatementTpl("Renew permit", { method: stepMethodName("Permits", "renewPermit"), path: [0, 1, 0, 5] }), host);
		const span = host.querySelector(".passed-step");
		expect(span).not.toBeNull();
		expect(span?.textContent).toContain(SYMBOLS.passed.glyph);
		expect(span?.textContent).toContain("Renew permit");
		expect(span?.textContent).not.toContain("succeeded");
		const ref = span?.querySelector(SHU_TAG.REF);
		expect(ref).not.toBeNull();
		expect(ref?.getAttribute("kind")).toBe("step");
	});
});

describe("a reference to a record that carries bytes", () => {
	beforeEach(() => {
		fileReads.calls.length = 0;
		fileReads.refuse = undefined;
		newPage();
		declareRegistry(
			stepsShown(
				[
					{
						...stepNames("FileStepper", "contentOf"),
						pattern: "the bytes of {file}",
						contract: { read: true },
						readsRecordsAt: Access.unrestricted,
						paramDomains: { file: "muskeg-file" },
					},
				],
				{},
				catalogOf(FILE_SPEC),
			),
		);
	});

	it("reads the bytes through the call its type declares, and shows them as the image the reference names", async () => {
		const ref = await openReference(html`${safeHTML(renderRef(SHOT, WORDS, true))}`);
		expect(fileReads.calls).toEqual([{ method: CONTENT_OF, params: { file: "docs/shot.png" }, summary: "Open the file" }]);
		const image = ref.shadowRoot?.querySelector("img");
		expect(image?.getAttribute("src"), "the image shows the bytes read, not the words the link names").toBe(FILE_BYTES);
		expect(image?.getAttribute("alt")).toBe(WORDS);
	});

	it("reads no bytes of a file that the store holds only as a reference, whose link stays", async () => {
		const host = document.body.appendChild(new RecordHost());
		host.record.setValue(naming(SHOT.target));
		render(html`${safeHTML(renderRef(SHOT, WORDS, true))}`, host);
		const ref = host.querySelector(SHU_TAG.REF) as ShuRef;
		await ref.updateComplete;
		expect(fileReads.calls).toEqual([]);
		expect(ref.shadowRoot?.querySelector("a")?.getAttribute("href")).toBe(refHref(SHOT));
	});

	it("reads the image again where the reference moves in the page, and lets go of bytes that come after it left", async () => {
		const ref = await openReference(html`${safeHTML(renderRef(SHOT, WORDS, true))}`);
		document.body.appendChild(ref);
		await vi.waitFor(() => expect(fileReads.calls).toHaveLength(2));
		await vi.waitFor(() => expect(ref.shadowRoot?.querySelector("img")?.getAttribute("src")).toBe(FILE_BYTES));
		const revoked = vi.spyOn(URL, "revokeObjectURL");
		document.body.appendChild(ref);
		await vi.waitFor(() => expect(fileReads.calls).toHaveLength(3));
		ref.remove();
		await vi.waitFor(() => expect(revoked.mock.calls, "the bytes shown before the move, and the bytes read for a reference that left").toEqual([[FILE_BYTES], [FILE_BYTES]]));
		revoked.mockRestore();
	});

	it("links the record's view, which saves the file, with no control of its own and no image", async () => {
		const ref = await openReference(recordRef(SHOT.target, WORDS), false);
		expect(ref.shadowRoot?.querySelector("code")?.textContent).toBe(WORDS);
		expect(ref.shadowRoot?.querySelector("a")?.getAttribute("href")).toBe(refHref(SHOT));
		expect(ref.shadowRoot?.querySelector("button")).toBeNull();
		expect(ref.shadowRoot?.querySelector("img")).toBeNull();
	});

	it("states the refusal and its remedy where the caller may not read the file, and shows no image", async () => {
		fileReads.refuse = new Error("the caller lacks the action File:read");
		const ref = await openReference(html`${safeHTML(renderRef(SHOT, WORDS, true))}`);
		expect(refusalsIn(ref)).toMatchObject([{ error: expect.stringContaining("File:read") }]);
		expect(ref.shadowRoot?.querySelector("img")).toBeNull();
	});
});
