// @vitest-environment jsdom
/** A type in its browser: its declaration first, its records as links, an empty type stated as empty, and a refused read stated as a refusal. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { SHU_TAG } from "../../../domains/elements.js";
import { declareGraphSpec } from "../../../test/catalog-fixture.js";
import { newPage, refusalsIn, setupShuTest, type TShuTestHandle } from "../../../test/setup.js";
import { NO_TYPE_CHOSEN_SAID } from "./shu-class-browser.js";

const TYPE = "Recipe";
const REFUSED = "the site refuses the recipes";
const quad = (subject: string) => ({ subject, predicate: "name", object: `the ${subject}`, namedGraph: TYPE, timestamp: 1, accessLevel: Access.unrestricted });

describe("a type in its browser", () => {
	let handle: TShuTestHandle;
	/** What the store holds of the type, or undefined where the site refuses the read. */
	let held: string[] | undefined;
	beforeEach(() => {
		newPage();
		held = ["bread", "soup"];
		handle = setupShuTest({
			dispatch: () => {
				if (held === undefined) throw new Error(REFUSED);
				return {
					vertices: held.map((id) => ({ "@type": TYPE, id, name: `the ${id}`, accessLevel: Access.unrestricted })),
					quads: held.map(quad),
					total: held.length,
					saturated: false,
				};
			},
		});
		declareGraphSpec({ types: [TYPE, "Ingredient"], rels: { [TYPE]: { name: "name" } } });
	});
	afterEach(() => {
		document.body.replaceChildren();
		handle.teardown();
	});

	type TBrowser = HTMLElement & { updateComplete: Promise<unknown>; openProducts(products: Record<string, unknown>): void };
	/** The browser on `focusType`, or on no type where a column names none, as a column mounts it. */
	const browsing = async (focusType?: string): Promise<TBrowser> => {
		const browser = document.body.appendChild(document.createElement(SHU_TAG.CLASS_BROWSER) as TBrowser);
		browser.openProducts(focusType === undefined ? {} : { focusType });
		await browser.updateComplete;
		return browser;
	};
	const at = (browser: TBrowser, target: string) => browser.querySelector(targetSelector(target));
	/** The ids of the records the browser links. */
	const linked = (browser: TBrowser) => ["bread", "soup"].filter((id) => at(browser, SHU_TARGETS["class-browser-individual"](id)) !== null);
	/** Shows the browser's view `mode`, as a reader selects it. */
	const show = async (browser: TBrowser, mode: string): Promise<void> => {
		const select = at(browser, SHU_TARGETS["class-browser-mode"]) as HTMLSelectElement;
		select.value = mode;
		select.dispatchEvent(new Event("change"));
		await browser.updateComplete;
	};

	it("opens on the type's declaration, which the page holds, so it reads no record", async () => {
		const browser = await browsing(TYPE);
		expect(at(browser, SHU_TARGETS["class-browser-declaration"])?.textContent).toContain("name");
		expect(at(browser, SHU_TARGETS["class-browser-individuals"])).toBeNull();
	});

	it("links the types the catalog declares where it doesn't declare the one named", async () => {
		const browser = await browsing("Unknown");
		expect(browser.querySelector(".empty")?.textContent).toContain("Unknown");
		expect([...browser.querySelectorAll(`.empty ${SHU_TAG.REF}`)].map((ref) => ref.getAttribute("text"))).toEqual(expect.arrayContaining([TYPE, "Ingredient"]));
	});

	it.each(["declaration", "individuals", "context"])(
		"asks for a type in its %s view where none is chosen, with each type the catalog declares as the choice, and reads nothing",
		async (mode) => {
			const browser = await browsing();
			await show(browser, mode);
			expect(browser.querySelector(".empty")?.textContent).toContain(NO_TYPE_CHOSEN_SAID);
			expect([...browser.querySelectorAll(`.empty ${SHU_TAG.REF}`)].map((ref) => ref.getAttribute("text"))).toEqual(expect.arrayContaining([TYPE, "Ingredient"]));
			expect(browser.textContent).not.toContain("doesn't declare");
			expect(browser.querySelector(SHU_TAG.WAITING)).toBeNull();
			expect(refusalsIn(browser)).toEqual([]);
		},
	);

	it("links each record of the type", async () => {
		const browser = await browsing(TYPE);
		await show(browser, "individuals");
		await vi.waitFor(() => expect(linked(browser)).toEqual(["bread", "soup"]));
	});

	it("states that the store has no record of an empty type, with the type as the next step", async () => {
		held = [];
		const browser = await browsing(TYPE);
		await show(browser, "individuals");
		await vi.waitFor(() => expect(at(browser, SHU_TARGETS["class-browser-individuals"])?.querySelector(`.empty ${SHU_TAG.REF}`)).not.toBeNull());
		expect(refusalsIn(browser)).toEqual([]);
	});

	it("states why its records weren't read, apart from an empty type, and reads them again as the reader opens them again", async () => {
		held = undefined;
		const browser = await browsing(TYPE);
		await show(browser, "individuals");
		await vi.waitFor(() => expect(refusalsIn(browser).map(({ error }) => error)).toEqual([expect.stringContaining(REFUSED)]));
		expect(at(browser, SHU_TARGETS["class-browser-individuals"]), "a failed read isn't an empty type").toBeNull();
		held = ["bread"];
		await show(browser, "declaration");
		await show(browser, "individuals");
		await vi.waitFor(() => expect(linked(browser)).toEqual(["bread"]));
		expect(refusalsIn(browser)).toEqual([]);
	});
});
