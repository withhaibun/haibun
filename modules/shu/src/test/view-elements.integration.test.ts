import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { callsByName, drawsItsOwnControl, viewDirectories, VIEWS } from "./data-access-scan.js";
import { controlsUnnamed, ELEMENT_BASE, elementsOffBase, enteringViews, inDirectories, readModules, scrollingViews, tagsUnimported } from "./view-elements-scan.js";

/**
 * Every element a view module defines extends ShuElement, and a view imports as a value the module that defines each shu
 * tag it renders, doesn't call `scrollIntoView`, follows what a reader points at through `pointed.ts`, and names each control that
 * shows a mark or a chosen value (`view-elements-scan.ts`). A view takes the steps its controls call from `OfferedSteps` (`data-access-scan.ts`).
 */
const REPOSITORY = fileURLToPath(new URL("../../../../", import.meta.url));
const SRC = fileURLToPath(new URL("../", import.meta.url));
const modules = readModules(REPOSITORY, SRC);
const views = inDirectories(modules, viewDirectories(SRC, [VIEWS]));

describe("a view's elements", () => {
	it(`extend ${ELEMENT_BASE}`, () => {
		expect(views.length, "the scan reads shu's views").toBeGreaterThan(50);
		expect(elementsOffBase(views, modules)).toEqual([]);
	});

	it("are defined by a module the view imports as a value", () => {
		expect(tagsUnimported(views, modules).map((found) => found.replace(SRC, ""))).toEqual([]);
	});

	it("reveal an element within shu's document, rather than through scrollIntoView", () => {
		expect(scrollingViews(views).map((path) => path.replace(SRC, ""))).toEqual([]);
	});

	it("follow what a reader points at through pointed.ts, apart from the page, which marks the target that a press would take", () => {
		expect(enteringViews(views).map((path) => path.replace(SRC, ""))).toEqual(["page/components/pointed.ts", "page/components/shu-page.ts"]);
	});

	it("take the steps their controls call from OfferedSteps, rather than call a step by its name", () => {
		const example = (module: string, name: string): string => `import { ${name} } from "../controllers/${module}.js";`;
		expect(
			[
				example("read-controller", "callStep"),
				example("registry-controller", "findStep, requireStep as methodOf"),
				'import * as reads from "../controllers/read-controller.js";',
			].map(callsByName),
			"the scan finds a view that does",
		).toEqual([true, true, true]);
		expect([example("read-controller", "followCall"), example("pane-access-controller", "OfferedSteps")].map(callsByName)).toEqual([false, false]);
		const naming = views.filter(({ path }) => callsByName(readFileSync(path, "utf8"))).map(({ path }) => path.replace(SRC, ""));
		expect(naming, "each takes its step from OfferedSteps.named, and its read from a controller").toEqual([]);
	});

	it("draw each control for a step through stepControl, which alone locks it, titles it, names it and takes its press", () => {
		const offers = "readonly #offered = new OfferedSteps(this, pane); const offered = this.#offered.named(READS);";
		expect(
			[`${offers} html\`<button @click=\${() => reads()}>Read</button>\``, "offered.press(() => reads())", "title=${lockedStepTitle(summary, lacks)}"].map(drawsItsOwnControl),
			"the scan finds a view that doesn't",
		).toEqual([true, true, true]);
		expect([`${offers} stepControl(offered, { title }, reads)`, `${offers} iconToggle({ title, offered, press })`].map(drawsItsOwnControl)).toEqual([false, false]);
		const drawing = views.filter(({ path }) => drawsItsOwnControl(readFileSync(path, "utf8"))).map(({ path }) => path.replace(SRC, ""));
		// The command line lists steps as options, a path's start opens a step in the command line, and links the action the page lacks in its place, the icon toggle hands
		// its press to stepControl, and a drag of a task's bar isn't a control.
		expect(drawing).toEqual([
			"page/components/actions-bar-steps.ts",
			"page/components/shu-path-column.ts",
			"page/components/step-control.ts",
			"page/components/styles.ts",
			"page/graph/components/shu-polymorphic-graph-view.ts",
		]);
	});

	it("name each button whose content is a mark, and each choice", () => {
		expect(controlsUnnamed(views).map((found) => found.replace(SRC, ""))).toEqual([]);
	});
});
