// @vitest-environment jsdom
/**
 * The editor of a text over a page's own calls: it shows the draft, marks the passages a record quotes, states how the page's words stand with
 * the instance, and saves the text where the person presses Save. What a person types goes through CodeMirror, as a key press does.
 */
import { IDBFactory } from "fake-indexeddb";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { BODY_LABEL, TEXT_DRAFT_UPDATE_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import { LinkRelations, noteAnnotation, type TAnnotationView } from "@haibun/core/lib/domains/resources.js";
import { quadObservation } from "@haibun/core/lib/steps/domains/quad-types.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { movedPageClock, newPage, type TManualClock, type TShuTestHandle } from "../../../test/setup.js";
import type { TEvent } from "../../ports.js";
import { DRAFT_SAID, NOTHING_UNSAVED, type TDraftedText } from "../domains/draft-session.js";
import { DraftInstance, typedElsewhere } from "../draft-instance.test-fake.js";
import { QUOTED_PASSAGE } from "./draft-text-view.js";
import { OTHERS_WAIT, ShuTextEditor } from "./shu-text-editor.js";
import { FORK_LABEL, SAVE_LABEL } from "../../../domains/elements.js";

/** jsdom names Safari's vendor, by which CodeMirror reads a selection through a command that jsdom doesn't have. */
vi.hoisted(() => Object.defineProperty(navigator, "vendor", { value: "", configurable: true }));

const [ADA, BEN] = ["did:example:ada", "did:example:ben"];

describe("the editor of a text", () => {
	let handle: TShuTestHandle;
	let time: TManualClock;
	let instance: DraftInstance;
	let text: TDraftedText;

	beforeEach(async () => {
		newPage();
		// Each case is a device of its own.
		vi.stubGlobal("indexedDB", new IDBFactory());
		time = movedPageClock();
		instance = new DraftInstance();
		text = await instance.note("The cat sat.", Access.confidential);
		handle = instance.pageOf(ADA);
	});
	afterEach(() => {
		handle.teardown();
		vi.unstubAllGlobals();
	});

	/** Closes the page, and opens one that `person` paired in the same browser. */
	const pageOf = (person: string) => {
		handle.teardown();
		newPage();
		time = movedPageClock();
		handle = instance.pageOf(person);
	};
	/** Shows the editor of the text, with `quotes` on it, once it holds the text. */
	const shown = async (quotes: readonly TAnnotationView[] = []) => {
		const editor = Object.assign(new ShuTextEditor(), { drafted: text, quotes });
		document.body.append(editor);
		await vi.waitFor(() => expect(part(editor, SHU_TARGETS["draft-text"]), part(editor, SHU_TARGETS["draft-status"])?.textContent).not.toBeNull());
		return editor;
	};
	/** Waits until the editor states `said`, once what the person typed has had its pause. */
	const states = async (editor: ShuTextEditor, said: string) => {
		await time.idle();
		await vi.waitFor(() => expect(part(editor, SHU_TARGETS["draft-status"])?.textContent).toBe(said));
	};
	const part = (editor: ShuTextEditor, target: string): HTMLElement | null => editor.renderRoot.querySelector<HTMLElement>(targetSelector(target));
	/** The surface a person types in. */
	const surface = (editor: ShuTextEditor): EditorView => {
		const view = EditorView.findFromDOM(part(editor, SHU_TARGETS["draft-text"]) as HTMLElement);
		if (view === null) throw new Error("the editor shows no surface to type in");
		return view;
	};

	it("shows the draft with what another person typed, names them, and sends what this person types", async () => {
		await typedElsewhere(instance, text, BEN, "Look: ");
		const editor = await shown();
		expect(surface(editor).state.doc.toString()).toBe("Look: The cat sat.");
		expect(part(editor, SHU_TARGETS["draft-writers"])?.textContent).toContain(BEN);
		expect(surface(editor).contentDOM.getAttribute("aria-label")).toBe(`The body of ${text.record.label} ${text.record.id}`);
		surface(editor).dispatch({ changes: { from: 0, insert: "Now. " } });
		await states(editor, DRAFT_SAID.following);
		expect(await instance.records(TEXT_DRAFT_UPDATE_LABEL)).toHaveLength(2);
		expect(editor.summarizeForContext()).toEqual({ "@type": text.record.label, "@id": text.record.id, body: "Now. Look: The cat sat." });
	});

	it("saves the text where the person presses Save, which it offers only for a text that changed", async () => {
		const editor = await shown();
		const save = () => part(editor, SHU_TARGETS["draft-save"]) as HTMLButtonElement;
		expect(save().textContent).toBe(SAVE_LABEL);
		await states(editor, NOTHING_UNSAVED);
		expect(save().disabled).toBe(true);
		surface(editor).dispatch({ changes: { from: 0, insert: "Look: " } });
		await states(editor, DRAFT_SAID.following);
		save().click();
		await states(editor, NOTHING_UNSAVED);
		expect(await instance.textOf(text)).toBe("Look: The cat sat.");
		expect(save().disabled).toBe(true);
	});

	it("names its control Fork for a record that was sent, and a press sends the text as a new record and leaves the record's text", async () => {
		const forked: string[] = [];
		const editor = Object.assign(new ShuTextEditor(), { drafted: text, fork: (made: string) => Promise.resolve(void forked.push(made)) });
		document.body.append(editor);
		await vi.waitFor(() => expect(part(editor, SHU_TARGETS["draft-text"])).not.toBeNull());
		const control = () => part(editor, SHU_TARGETS["draft-save"]) as HTMLButtonElement;
		expect(control().textContent).toBe(FORK_LABEL);
		surface(editor).dispatch({ changes: { from: 0, insert: "Look: " } });
		await states(editor, DRAFT_SAID.following);
		control().click();
		await vi.waitFor(() => expect(forked).toEqual(["Look: The cat sat."]));
		await time.idle();
		expect(await instance.textOf(text)).toBe("The cat sat.");
	});

	it("keeps the cursor beside its word where another person saves, and the draft starts again from the saved text", async () => {
		const editor = await shown();
		const view = surface(editor);
		view.dispatch({ selection: { anchor: "The cat".length } });
		await typedElsewhere(instance, text, BEN, "Look: ", (session) => session.save());
		const saved = { accessLevel: Access.confidential, namedGraph: BODY_LABEL, subject: text.body, predicate: LinkRelations.CONTENT.rel, object: "", timestamp: 1 };
		handle.emit(quadObservation("0.1", 1, [saved]) as unknown as TEvent);
		await time.idle();
		await vi.waitFor(() => expect(view.state.doc.toString()).toBe("Look: The cat sat."));
		expect(view.state.sliceDoc(0, view.state.selection.main.head)).toBe("Look: The cat");
		view.dispatch({ changes: { from: 0, insert: "Now. " } });
		expect(editor.summarizeForContext()).toMatchObject({ body: "Now. Look: The cat sat." });
	});

	it("shows the text of another draft it is given, and keeps the keyboard only where the person had it", async () => {
		const editor = await shown();
		const typing = () => editor.shadowRoot?.activeElement === surface(editor).contentDOM;
		expect(typing(), "a person who asked to edit").toBe(true);
		const given = async (words: string) => {
			editor.drafted = await instance.note(words, Access.confidential);
			await vi.waitFor(() => expect(surface(editor).state.doc.toString()).toBe(words));
		};
		await given("The dog ran.");
		expect(typing(), "a person who was typing").toBe(true);
		surface(editor).contentDOM.blur();
		await given("The hen flew.");
		expect(typing(), "a person who was elsewhere").toBe(false);
	});

	it("marks each passage a record quotes, and moves the mark with the text", async () => {
		const passage = { exact: "cat", prefix: "The ", suffix: " sat", specificResourceId: "s1", source: text.body, sourceDigest: "sha-256" };
		const quote = noteAnnotation("q1", passage);
		const editor = await shown([quote]);
		const marked = () => [...editor.renderRoot.querySelectorAll(`.${QUOTED_PASSAGE}`)].map(({ textContent }) => textContent);
		expect(marked()).toEqual(["cat"]);
		surface(editor).dispatch({ changes: { from: 0, insert: "Look: " } });
		expect(marked()).toEqual(["cat"]);
	});

	it("states that words another person typed in this browser wait for them", async () => {
		const typed = await shown();
		instance.offline.add(ADA);
		surface(typed).dispatch({ changes: { from: 0, insert: "Offline. " } });
		await time.turn();
		await vi.waitFor(() => expect(part(typed, SHU_TARGETS["draft-status"])?.textContent).toBe(DRAFT_SAID.unreachable));
		typed.remove();
		// The editor that closed sends its words once more, while the site doesn't respond.
		await time.idle();
		instance.offline.delete(ADA);
		pageOf(BEN);
		const editor = await shown();
		await vi.waitFor(() => expect(editor.renderRoot.querySelector(".draft-notes")?.textContent).toContain(OTHERS_WAIT));
		expect(surface(editor).state.doc.toString()).toBe("The cat sat.");
	});

	it("keeps the text shown where the instance refuses it, and states why with the remedy", async () => {
		const editor = await shown();
		instance.revoked.add(ADA);
		surface(editor).dispatch({ changes: { from: 0, insert: "Kept. " } });
		await states(editor, DRAFT_SAID.refused);
		expect(part(editor, SHU_TARGETS["draft-refusal"]), "the refusal, whose remedy is its control").toMatchObject({ refusal: { remedy: { do: "request" } } });
		expect(surface(editor).state.doc.toString()).toBe("Kept. The cat sat.");
	});
});
