// @vitest-environment jsdom
/**
 * A reference lit reuses for another record shows that record: its text and its address follow the attributes. A reference to a record
 * that carries bytes (its type declares a `content` call, as a File's does) is the page's one file view: it reads the bytes through the
 * call its type declares, shows them as an image where the reference shows its image, and shows the refusal's remedy where the caller
 * may not read them. It links the record's view, which saves the file.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { html, render, type TemplateResult } from "lit";
import { ICON_STEP_COMPLETED } from "@haibun/core/lib/domains/protocol.js";
import { REF_DENOTES } from "@haibun/core/lib/domains/references.js";
import { passedStatementTpl, recordRef } from "./shu-ref.js";
import "./shu-ref-element.js";
import type { ShuRef } from "./shu-ref-element.js";
import { renderRef, type TRef } from "../derivations/markdown.js";
import { refHref } from "./ref-navigation.js";
import { safeHTML } from "../derivations/safe-html.js";
import { newPage, stepsShown } from "../../test/setup.js";
import { catalogOf, declareRegistry, type TCatalogSpec } from "../../test/catalog-fixture.js";
import type { TFileCall } from "../controllers/catalog-controller.js";

/** The calls the page made the file's reader follow, as the reference derived them from its type's declaration. */
const fileReads = vi.hoisted(() => ({ calls: [] as TFileCall[], refuse: undefined as unknown }));
/** The address the page shows the file's bytes at. */
const FILE_BYTES = "blob:haibun.test/shot.png";

vi.mock("../controllers/file-controller.js", () => ({
	loadFile: vi.fn((call: TFileCall) => {
		fileReads.calls.push(call);
		return fileReads.refuse === undefined ? Promise.resolve(FILE_BYTES) : Promise.reject(fileReads.refuse);
	}),
}));

/** The File the reference names, and the words it shows it by. */
const SHOT: TRef = { kind: REF_DENOTES.individual, target: { persistedAs: "File", id: "docs/shot.png" } };
const WORDS = "the shot";

/** The catalog the file references are read against: a File's records carry bytes, read by the file stepper's `contentOf`. */
const FILE_SPEC: TCatalogSpec = { types: ["File"], links: { File: { content: { method: "FileStepper-contentOf", param: "file", summary: "Open the file" } } } };

/** Opens a reference in a page that holds the catalog and steps above, and waits for it to read its file, which a reference that
 *  shows the file's image does and one that only links to it doesn't. */
async function openReference(markup: TemplateResult, readsBytes = true): Promise<ShuRef> {
	const host = document.body.appendChild(document.createElement("div"));
	render(markup, host);
	const ref = host.querySelector("shu-ref") as ShuRef | null;
	if (ref === null) throw new Error("the template doesn't render a reference");
	await ref.updateComplete;
	if (readsBytes)
		await vi.waitFor(async () => {
			await ref.updateComplete;
			if (fileReads.calls.length === 0) throw new Error("the reference hasn't read its file yet");
		});
	else await ref.updateComplete;
	return ref;
}

describe("<shu-ref>", () => {
	it("shows the record its attributes name now, after lit binds it to another", async () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		render(recordRef({ persistedAs: "Task", id: "t1" }, "the first"), host);
		render(recordRef({ persistedAs: "Task", id: "t2" }, "the second"), host);
		const ref = host.querySelector("shu-ref") as ShuRef | null;
		if (ref === null) throw new Error("the template doesn't render a reference");
		await ref.updateComplete;
		const shown = ref.shadowRoot;
		expect(shown?.querySelector("code")?.textContent).toBe("the second");
		expect(shown?.querySelector("a")?.getAttribute("href")).toContain("t2");
	});

	it("passedStatementTpl formats CHECK_YES with statement and links method and path", () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		render(passedStatementTpl("Renew permit", { method: "Permits-renewPermit", path: [0, 1, 0, 5] }), host);
		const span = host.querySelector(".passed-step");
		expect(span).not.toBeNull();
		expect(span?.textContent).toContain(ICON_STEP_COMPLETED);
		expect(span?.textContent).toContain("Renew permit");
		expect(span?.textContent).not.toContain("succeeded");
		const ref = span?.querySelector("shu-ref");
		expect(ref).not.toBeNull();
		expect(ref?.getAttribute("kind")).toBe("step");
	});
});

describe("a reference to a record that carries bytes", () => {
	beforeEach(() => {
		fileReads.calls.length = 0;
		fileReads.refuse = undefined;
		document.body.innerHTML = "";
		newPage();
		declareRegistry(
			stepsShown(
				[
					{
						method: "FileStepper-contentOf",
						stepperName: "FileStepper",
						stepName: "contentOf",
						pattern: "the bytes of {file}",
						contract: { read: true },
						paramDomains: { file: "muskeg-file" },
					},
				],
				{},
				catalogOf(FILE_SPEC),
			),
		);
	});
	afterEach(() => {
		document.body.innerHTML = "";
	});

	it("reads the bytes through the call its type declares, and shows them as the image the reference names", async () => {
		const ref = await openReference(html`${safeHTML(renderRef(SHOT, WORDS, true))}`);
		expect(fileReads.calls).toEqual([{ method: "FileStepper-contentOf", params: { file: "docs/shot.png" }, summary: "Open the file" }]);
		const image = ref.shadowRoot?.querySelector("img");
		expect(image?.getAttribute("src"), "the image shows the bytes read, not the words the link names").toBe(FILE_BYTES);
		expect(image?.getAttribute("alt")).toBe(WORDS);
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
		const refusal = ref.shadowRoot?.querySelector("shu-refusal") as (HTMLElement & { refusal?: { error?: string } }) | null;
		expect(refusal?.refusal?.error).toContain("File:read");
		expect(ref.shadowRoot?.querySelector("img")).toBeNull();
	});
});
