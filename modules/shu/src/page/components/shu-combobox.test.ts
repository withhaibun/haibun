// @vitest-environment jsdom
/**
 * The combobox offers its options and holds the one a reader picks. A press offers them, whether or not the control
 * already holds focus, and the control shows what it holds: the text its holder states, else the chosen option's label.
 */
import { describe, it, expect, afterEach } from "vitest";
import { ShuCombobox } from "./shu-combobox.js";
import { mounted, movedPageClock } from "../../test/setup.js";
import { endPage } from "../adapters/page-held.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

const OPTIONS = [
	{ value: "email-domain", label: "Email" },
	{ value: "file-domain", label: "File" },
];

type TCombobox = ShuCombobox & { updateComplete: Promise<unknown>; options: typeof OPTIONS; value: string; shown: string };

async function aCombobox(): Promise<TCombobox> {
	const combo = new ShuCombobox() as TCombobox;
	await mounted(combo);
	combo.options = OPTIONS;
	combo.value = "email-domain";
	await combo.updateComplete;
	return combo;
}

const input = (combo: TCombobox): HTMLInputElement => {
	const found = combo.shadowRoot?.querySelector<HTMLInputElement>(".combo-input");
	if (!found) throw new Error("the combobox didn't render an input");
	return found;
};

/** The options the control offers, as its list holds them. */
async function offered(combo: TCombobox): Promise<string[]> {
	await combo.updateComplete;
	// The option the control holds carries a mark, which isn't part of what it is called.
	return Array.from(combo.shadowRoot?.querySelectorAll<HTMLElement>('ul[role="listbox"] li') ?? []).map((item) => item.textContent.trim().replace(SYMBOLS.chosen.glyph, ""));
}

describe("the combobox", () => {
	afterEach(() => endPage());

	it("names its input by its label, and leaves an input without a label unnamed", async () => {
		const combo = await aCombobox();
		expect(input(combo).hasAttribute("aria-label"), "a control without a label").toBe(false);
		combo.setAttribute("label", "Model");
		await combo.updateComplete;
		expect(input(combo).getAttribute("aria-label")).toBe("Model");
	});

	it("shows the details of the option a reader pointed at or moved to with the keys last", async () => {
		const combo = await aCombobox();
		combo.options = OPTIONS.map((o) => ({ ...o, details: `about ${o.label}` }));
		input(combo).dispatchEvent(new FocusEvent("focus"));
		const detailed = async (): Promise<string | undefined> => {
			await combo.updateComplete;
			return combo.shadowRoot?.querySelector("aside")?.textContent;
		};
		const point = (type: string): boolean | undefined => combo.shadowRoot?.querySelector('li[data-value="file-domain"]')?.dispatchEvent(new PointerEvent(type));
		expect(await detailed(), "the first option before either").toBe("about Email");
		point("pointermove");
		expect(await detailed()).toBe("about File");
		point("pointerleave");
		expect(await detailed(), "the pointer left the option on its way to the details").toBe("about File");
		input(combo).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
		expect(await detailed(), "the keys moved to an option after the pointer").toBe("about Email");
	});

	it("shows the details of the option pointed at while the list offers it, and of the first option offered otherwise", async () => {
		const combo = await aCombobox();
		combo.options = [...OPTIONS, { value: "folder-domain", label: "Folder" }].map((o) => ({ ...o, details: `about ${o.label}` }));
		const detailed = async (filter: string): Promise<string | undefined> => {
			combo.enter(filter);
			await combo.updateComplete;
			return combo.shadowRoot?.querySelector("aside")?.textContent;
		};
		expect(await detailed("")).toBe("about Email");
		combo.shadowRoot?.querySelector('li[data-value="file-domain"]')?.dispatchEvent(new PointerEvent("pointermove"));
		expect(await detailed("f"), "File is now the first option, and Folder stands where File did").toBe("about File");
		expect(await detailed("fo"), "the list doesn't offer File").toBe("about Folder");
		combo.shadowRoot?.querySelector('li[data-value="folder-domain"]')?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
		expect(await detailed("")).toBe("about Email");
	});

	it("puts its list away 150 ms after the input loses focus, on the page's clock", async () => {
		const time = movedPageClock();
		const combo = await aCombobox();
		input(combo).dispatchEvent(new FocusEvent("focus"));
		input(combo).dispatchEvent(new FocusEvent("blur"));
		time.advance(149);
		expect(await offered(combo), "the list waits for a click on an option").toEqual(["Email", "File"]);
		time.advance(1);
		expect(await offered(combo), "and is put away once the delay passes").toEqual([]);
	});

	it("keeps its list open, with what a reader types after focus returns within the delay, so Enter picks the text typed", async () => {
		const time = movedPageClock();
		const combo = await aCombobox();
		combo.accepts = true;
		const changes: string[] = [];
		combo.addEventListener("combo-change", (e) => changes.push((e as CustomEvent<{ value: string }>).detail.value));
		input(combo).dispatchEvent(new FocusEvent("focus"));
		input(combo).dispatchEvent(new FocusEvent("blur"));
		time.advance(100);
		input(combo).dispatchEvent(new FocusEvent("focus"));
		input(combo).value = "did:key:z6MkTyped";
		input(combo).dispatchEvent(new Event("input"));
		time.advance(50);
		expect(await offered(combo), "the focus returned before the delay passed, so the list stays open").toEqual(["did:key:z6MkTypednew"]);
		expect(input(combo).value, "and the input holds what the reader typed").toBe("did:key:z6MkTyped");
		input(combo).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
		expect(changes, "Enter picks the text typed").toEqual(["did:key:z6MkTyped"]);
	});

	it("offers its options on a press after a pick, since a pick leaves the control holding focus", async () => {
		const combo = await aCombobox();
		input(combo).dispatchEvent(new FocusEvent("focus"));
		expect(await offered(combo), "the reader is offered every option").toEqual(["Email", "File"]);
		const file = Array.from(combo.shadowRoot?.querySelectorAll<HTMLElement>('ul[role="listbox"] li') ?? []).find((item) => item.textContent.includes("File"));
		file?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
		await combo.updateComplete;
		expect(combo.value, "the option the reader picked").toBe("file-domain");
		expect(await offered(combo), "and the list is put away").toEqual([]);
		input(combo).dispatchEvent(new Event("pointerdown"));
		expect(await offered(combo), "a press offers them again, where the control doesn't raise focus").toEqual(["Email", "File"]);
	});

	it("renders its list in its own shadow root as a manual popover, leaving the document's body as it was", async () => {
		const combo = await aCombobox();
		const bodyChildren = document.body.children.length;
		input(combo).dispatchEvent(new FocusEvent("focus"));
		await combo.updateComplete;
		expect(combo.shadowRoot?.querySelector("[popover]")?.getAttribute("popover")).toBe("manual");
		expect(document.body.children.length).toBe(bodyChildren);
	});

	it("moves its focus with the arrow keys, and picks the focused option at Enter", async () => {
		const combo = await aCombobox();
		const changes: string[] = [];
		combo.addEventListener("combo-change", (e) => changes.push((e as CustomEvent<{ value: string }>).detail.value));
		input(combo).dispatchEvent(new FocusEvent("focus"));
		await combo.updateComplete;
		for (const key of ["ArrowDown", "ArrowDown", "Enter"]) input(combo).dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }));
		await combo.updateComplete;
		expect(changes).toEqual(["file-domain"]);
		expect(await offered(combo), "and the list is put away").toEqual([]);
	});

	it.each([
		{ open: false, shiftKey: false },
		{ open: false, shiftKey: true },
		{ open: true, shiftKey: false },
		{ open: true, shiftKey: true },
	])("leaves its list closed and its value unchanged at Tab (open=$open, shift=$shiftKey)", async ({ open, shiftKey }) => {
		const combo = await aCombobox();
		const changes: Event[] = [];
		combo.addEventListener("combo-change", (event) => changes.push(event));
		if (open) input(combo).dispatchEvent(new FocusEvent("focus"));
		await combo.updateComplete;
		const tab = new KeyboardEvent("keydown", { key: "Tab", shiftKey, cancelable: true });
		input(combo).dispatchEvent(tab);
		expect(await offered(combo)).toEqual([]);
		expect(combo.value).toBe("email-domain");
		expect(changes).toEqual([]);
		expect(tab.defaultPrevented).toBe(false);
	});

	it("filters by the text a reader enters, and states where the text doesn't match an option", async () => {
		const combo = await aCombobox();
		combo.enter("fi");
		expect(await offered(combo)).toEqual(["File"]);
		combo.enter("zz");
		expect(await offered(combo)).toEqual(["The text doesn't match an option"]);
	});

	it("keeps what it holds, and shows it again, where a reader types and closes the list without a pick", async () => {
		for (const key of ["Escape", "Tab"]) {
			const combo = await aCombobox();
			combo.enter("fi");
			await combo.updateComplete;
			input(combo).dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }));
			await combo.updateComplete;
			expect([combo.value, input(combo).value], key).toEqual(["email-domain", "Email"]);
		}
	});

	it("holds the text a reader typed where it accepts any, and its value where they typed none, once its list closes", async () => {
		const combo = await aCombobox();
		combo.accepts = true;
		const tab = () => input(combo).dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", cancelable: true }));
		input(combo).dispatchEvent(new FocusEvent("focus"));
		tab();
		expect(combo.value).toBe("email-domain");
		combo.enter("did:key:z6MkNew");
		await combo.updateComplete;
		tab();
		await combo.updateComplete;
		expect([combo.value, input(combo).value]).toEqual(["did:key:z6MkNew", "did:key:z6MkNew"]);
	});

	it("holds the option whose title a reader typed whole and left without a pick, as Enter picks it, and any other text without the spaces around it", async () => {
		const combo = await aCombobox();
		combo.accepts = true;
		for (const [typed, held] of [
			["File", "file-domain"],
			["file-domain", "file-domain"],
			[" a new one ", "a new one"],
		] as const) {
			combo.enter(typed);
			await combo.updateComplete;
			expect(combo.entered, `a form reads ${typed} while its list is open`).toBe(held);
			input(combo).dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", cancelable: true }));
			expect(combo.value, `${typed} left with Tab`).toBe(held);
		}
	});

	it("tells a screen reader whether its list is open, and which option the arrow keys focus", async () => {
		const combo = await aCombobox();
		const stated = () => ["role", "aria-expanded", "aria-activedescendant"].map((name) => input(combo).getAttribute(name));
		expect(stated()).toEqual(["combobox", "false", null]);
		input(combo).dispatchEvent(new FocusEvent("focus"));
		input(combo).dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", cancelable: true }));
		await combo.updateComplete;
		const focused = combo.shadowRoot?.querySelector("li.focused");
		expect(focused?.textContent).toContain("Email");
		expect(stated()).toEqual(["combobox", "true", focused?.id]);
		expect(combo.shadowRoot?.getElementById(String(input(combo).getAttribute("aria-controls")))?.getAttribute("role")).toBe("listbox");
	});

	it("offers the text a reader enters as a new value first where it accepts one, and holds it once picked", async () => {
		const combo = await aCombobox();
		combo.accepts = true;
		const changes: string[] = [];
		combo.addEventListener("combo-change", (e) => changes.push((e as CustomEvent<{ value: string }>).detail.value));
		combo.enter("did:key:z6MkNew");
		expect(await offered(combo), "the text, marked as new").toEqual(["did:key:z6MkNewnew"]);
		combo.enter("file-domain");
		expect(await offered(combo), "an option's own value isn't offered again as new").toEqual(["File"]);
		combo.enter("did:key:z6MkNew");
		await combo.updateComplete;
		input(combo).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
		await combo.updateComplete;
		expect(changes, "Enter picks the one value offered").toEqual(["did:key:z6MkNew"]);
		expect(input(combo).value, "and the control shows it").toBe("did:key:z6MkNew");
	});

	it("picks at Enter the option whose label begins with the whole words entered, and else the text itself", async () => {
		const combo = await aCombobox();
		combo.accepts = true;
		combo.options = [
			{ value: "of", label: "individuals of {expression}" },
			{ value: "is-a", label: "individual {address} is a {expression}", mark: "● " },
		];
		const changes: string[] = [];
		combo.addEventListener("combo-change", (e) => changes.push((e as CustomEvent<{ value: string }>).detail.value));
		for (const text of ["Individual", "indiv"]) {
			combo.enter(text);
			await combo.updateComplete;
			input(combo).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
		}
		expect(changes).toEqual(["is-a", "indiv"]);
	});

	it("shows the text its holder states for what it holds, and the chosen option's label where its holder doesn't state one", async () => {
		const combo = await aCombobox();
		expect(input(combo).value, "the chosen option").toBe("Email");
		combo.shown = "Email: 3";
		await combo.updateComplete;
		expect(input(combo).value, "what its holder states").toBe("Email: 3");
		combo.value = "file-domain";
		await combo.updateComplete;
		expect(input(combo).value, "which stands until its holder states another").toBe("Email: 3");
	});

	it("keeps a value its holder states or a reader picked as options are read, though it is the label of another option", async () => {
		const combo = await aCombobox();
		combo.accepts = true;
		combo.value = "Notes";
		combo.options = [{ value: "notes-domain", label: "Notes" }];
		expect([combo.value, combo.entered]).toEqual(["Notes", "Notes"]);
	});

	it("holds the text a reader typed where more than one option is titled by it, so a call doesn't name a record the reader didn't pick", async () => {
		const combo = await aCombobox();
		combo.accepts = true;
		combo.options = [
			{ value: "n1", label: "Notes" },
			{ value: "n2", label: "Notes" },
		];
		for (const key of ["Tab", "Enter"]) {
			combo.enter("Notes");
			expect(combo.entered, "while the reader types").toBe("Notes");
			await combo.updateComplete;
			input(combo).dispatchEvent(new KeyboardEvent("keydown", { key, cancelable: true }));
			expect(combo.value, key).toBe("Notes");
		}
	});
});
