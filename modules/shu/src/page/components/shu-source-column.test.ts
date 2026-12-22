// @vitest-environment jsdom
/** A source's view reads the file its pane names with the page's own key, states each line, marks the line a link names, and moves to another line of the
 *  file without reading it again. A source link opens it where the instance serves the file, and the browser follows a link under another address. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "lit";
import { sourceAddress } from "@haibun/core/lib/domains/source-link.js";
import { SHOW_SOURCE_METHOD } from "@haibun/core/lib/step-discovery.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TARGETS } from "../../domains/concern-targets.js";
import { setupShuTest, type TShuTestHandle } from "../../test/setup.js";
import { deepLinkOf } from "./ref-navigation.js";
import * as Reveal from "./reveal.js";
import { sourceRef } from "./shu-ref.js";
import { ShuSourceColumn } from "./shu-source-column.js";

const SOURCE = { package: "@haibun/core", path: "modules/core/src/example.ts" };
const TEXT = "const first = 1;\n\tconst <second> = 2;\nconst third = 3;";

describe("a source's view", () => {
	let handle: TShuTestHandle;
	const read: unknown[] = [];
	const revealed: (string | null)[] = [];
	beforeEach(() => {
		read.length = 0;
		revealed.length = 0;
		vi.spyOn(Reveal, "revealInDocument").mockImplementation((line) => void revealed.push(line.textContent));
		handle = setupShuTest({
			dispatch: (method, params) => {
				if (method !== SHOW_SOURCE_METHOD) throw new Error(`unexpected ${method}`);
				read.push(params);
				return { ...SOURCE, text: TEXT };
			},
		});
	});
	afterEach(() => {
		handle.teardown();
		vi.restoreAllMocks();
		document.body.innerHTML = "";
	});

	it("states each line of the file as text, marks the line a link names, and marks another line without reading again", async () => {
		const view = document.body.appendChild(new ShuSourceColumn());
		await view.open(SOURCE, 2);
		await view.updateComplete;
		const lines = [...(view.shadowRoot?.querySelectorAll(".line") ?? [])].map((line) => line.textContent);
		const named = () => view.shadowRoot?.querySelector(targetSelector(SHU_TARGETS["source-line"]))?.textContent;
		expect(lines).toEqual(TEXT.split("\n"));
		expect(named()).toBe(lines[1]);
		await view.revealLine(3);
		expect(named()).toBe(lines[2]);
		expect(read).toEqual([SOURCE]);
		expect(revealed, "each line a link names is scrolled to").toEqual([lines[1], lines[2]]);
	});

	it("is what a link to a source the instance serves opens, and a link under a base opens in a tab of its own", () => {
		const linkTo = (href: string) => {
			const host = document.createElement("div");
			render(sourceRef({ ...SOURCE, line: 2, href }), host);
			return host.querySelector("a");
		};
		const served = linkTo(`${sourceAddress({ namespace: "https://example.org/records/" }, SOURCE)}#L2`);
		expect(deepLinkOf(String(served?.getAttribute("href")))?.pane).toEqual({ paneType: "source", ...SOURCE, line: 2 });
		const based = linkTo("https://example.org/blob/main/modules/core/src/example.ts#L2");
		expect([based?.getAttribute("href"), based?.target]).toEqual(["https://example.org/blob/main/modules/core/src/example.ts#L2", "_blank"]);
	});
});
