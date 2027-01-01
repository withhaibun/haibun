import * as ts from "../adapters/typescript-source.js";
import { describe, expect, it } from "vitest";
import type { TFound } from "./baseline.js";
import type { TSources } from "./repository-files.js";
import {
	BOUNDS_ITS_HOST,
	buttonLookFindings,
	buttonWordFindings,
	explainsByHand,
	explanationFindings,
	COMPONENT_CALLS,
	DRAWS_ITS_TOOLTIP,
	DRAWS_TEXT_IN_A_STYLE,
	handBuiltFindings,
	handBuiltSaid,
	MOUNTS_BY_HAND,
	retypesAWord,
	SETS_UP_BY_HAND,
	STATES_A_BUTTONS_LOOK,
	viewFindings,
	viewTestFindings,
	type TViewComponents,
} from "./view-rules.js";

/** The sources `files` states, each parsed under its path. */
const sourcesOf = (files: Record<string, string>): TSources => new Map(Object.entries(files).map(([file, text]) => [file, ts.parseSource(file, text)]));
const stated = (found: TFound[]): string[] => found.map(({ file, finding }) => `${file}: ${finding}`);
const VIEWS: TViewComponents = {
	views: ["views"],
	homes: { a: ["views/component.ts"], details: ["views/disclosure.ts"], option: ["views/option.ts"], "shu-refusal": ["views/refusal.ts"] },
};

describe("the elements a view writes by hand", () => {
	it("are found outside the components of each, and not in a component, a test or a file outside the views", () => {
		const sources = sourcesOf({
			"views/link.ts": "export const link = (href) => html`<a href=${href}>here</a>`;",
			"views/plain.ts": "export const plain = html`<a>words</a>`;",
			"views/abbr.ts": "export const abbr = html`<abbr title=${t}>x</abbr>`;",
			"views/component.ts": "export const linkTpl = (href) => html`<a href=${href}>here</a>`;",
			"views/section.ts": "export const section = html`<details ?open=${open}><summary>x</summary></details>`;",
			"views/disclosure.ts": "export const disclosure = html`<details ?open=${open}><summary>x</summary></details>`;",
			"views/select.ts": "export const select = html`<select>${levels.map((level) => html`<option value=${level}>${level}</option>`)}</select>`;",
			"views/option.ts": "export const optionTpl = (value) => html`<option value=${value}>${value}</option>`;",
			"views/link.test.ts": 'const shown = `<a href="#x">x</a>`;',
			"views/failure.ts": "const shown = html`<shu-refusal .refusal=${refusal}></shu-refusal>`;",
			"views/refusal.ts": "const shown = html`<shu-refusal .refusal=${refusal}></shu-refusal>`;",
			"src/server.ts": 'const page = `<a href="/">home</a>`;',
		});
		expect(stated(handBuiltFindings(sources, VIEWS))).toEqual([
			`views/link.ts: ${handBuiltSaid("a")}`,
			`views/plain.ts: ${handBuiltSaid("a")}`,
			`views/section.ts: ${handBuiltSaid("details")}`,
			`views/select.ts: ${handBuiltSaid("option")}`,
			`views/failure.ts: ${handBuiltSaid("shu-refusal")}`,
		]);
	});
});

describe("the controls a view draws", () => {
	it("finds a style that states the look of a button, by its element or its class, and not one that places it or that states the looks", () => {
		const sources = sourcesOf({
			"views/own.ts": "const styles = css`.bar button { color: red; }`;",
			"views/named.ts": 'const styles = css`.send:hover { ${FILLED} background: red; }`; const shown = html`<button type="button" class="link send">${word}</button>`;',
			"views/placed.ts": 'const styles = css`.send { float: right; } button > span { color: red; }`; const shown = html`<button class="send">${word}</button>`;',
			"views/looks.ts": "const styles = css`button { color: red; }`;",
			"views/head.ts":
				'const CLASS = { LABEL: "head-label" } as const; const styles = css`.head-label { padding: 0; }`; const shown = html`<button class=${CLASS.LABEL}>${word}</button>`;',
			"views/strip.ts": 'const shown = html`<button class="status ${open ? "wide" : ""}">${word}</button>`;',
			"views/strip-styles.ts": "const styles = css`.status { background: none; } .wide { color: red; }`;",
		});
		expect(stated(buttonLookFindings(sources, { ...VIEWS, buttonLooks: "views/looks.ts" }))).toEqual([
			`views/own.ts: ${STATES_A_BUTTONS_LOOK}`,
			`views/named.ts: ${STATES_A_BUTTONS_LOOK}`,
			`views/head.ts: ${STATES_A_BUTTONS_LOOK}`,
			`views/strip-styles.ts: ${STATES_A_BUTTONS_LOOK}`,
			`views/strip-styles.ts: ${STATES_A_BUTTONS_LOOK}`,
		]);
	});

	it("finds a word that two buttons write, or that a label's constant states, whatever its case, and not a word one button writes alone", () => {
		const sources = sourcesOf({
			"domains/labels.ts": 'export const SAVE_LABEL = "Save";',
			"views/form.ts": "const shown = html`<button @click=${() => close()}>Cancel</button><button>${SAVE_LABEL}</button>`;",
			"views/draft.ts": 'const shown = html`<button type="button">cancel</button><button>save</button><button>Send</button>`;',
		});
		expect(stated(buttonWordFindings(sources, VIEWS))).toEqual([
			`views/form.ts: ${retypesAWord("Cancel")}`,
			`views/draft.ts: ${retypesAWord("cancel")}`,
			`views/draft.ts: ${retypesAWord("save")}`,
		]);
	});
});

describe("what a view explains", () => {
	it("finds a text of several sentences that a view draws, in its template, a title or a constant, and not one sentence, a refusal or a derivation", () => {
		const sources = sourcesOf({
			"views/components/form.ts":
				'const shown = html`<p>It holds ${count}. A later one <b>replaces</b> it.</p><p>A copy is kept. It can be deleted.</p><input title="The most it takes. Empty, it takes all.">`;',
			"views/domains/texts.ts":
				'export const KEPT_SAID = "The site doesn\'t respond. This device keeps it."; export const keptRefusal = "The site doesn\'t respond. Send it again.";',
			"views/components/plain.ts": 'const shown = html`<p>It holds ${count}.</p><p>A copy is kept, e.g. here.</p>`; if (!shown) throw new Error("It has no copy. Open it again.");',
			"views/derivations/cause.ts": 'export const why = "The address names no type. Open one that it does.";',
		});
		expect(stated(explanationFindings(sources, VIEWS))).toEqual([
			`views/components/form.ts: ${explainsByHand("The most it takes. Empty, it takes all.")}`,
			`views/components/form.ts: ${explainsByHand("It holds …. A later one")}`,
			`views/components/form.ts: ${explainsByHand("A copy is kept. It can be deleted.")}`,
			`views/domains/texts.ts: ${explainsByHand("The site doesn't respond. This device keeps it.")}`,
		]);
	});
});

describe("what a view's styles and calls leave to a shared piece", () => {
	const found = (files: Record<string, string>) => stated(viewFindings(sourcesOf(files), VIEWS));

	it("finds a tooltip a view draws, which an element's title states", () => {
		const files = {
			"views/box.ts": 'const box = html`<span role="tooltip">words</span>`;',
			"views/hover.ts": "const styles = css`.name:hover::after { content: attr(data-words); }`;",
			"views/title.ts": "const named = html`<span title=${words}>n</span>`;",
		};
		expect(found(files)).toEqual([`views/box.ts: ${DRAWS_ITS_TOOLTIP}`, `views/hover.ts: ${DRAWS_ITS_TOOLTIP}`]);
	});

	it("finds a style that draws text, and not an empty one or an object's field", () => {
		const files = {
			"views/mark.ts": 'const styles = css`.name::after { content: ":"; }`;',
			"views/box.ts": 'const styles = css`.box::before { content: ""; }`;',
			"views/field.ts": 'const note = { content: "words" };',
		};
		expect(found(files)).toEqual([`views/mark.ts: ${DRAWS_TEXT_IN_A_STYLE}`]);
	});

	it("finds a host that bounds its height and states no overflow, and not one that scrolls, grows or takes its height from a shared constant", () => {
		const files = {
			"views/bounded.ts": "const styles = css`:host { display: block; max-height: 40vh; }`;",
			"views/slotted.ts": 'const styles = css`:host([slot="x"]) { ${unsafeCSS(FLEX)} height: 100%; }`;',
			"views/scrolls.ts": "const styles = css`:host { height: 100%; overflow: auto; }`;",
			"views/grows.ts": "const styles = css`:host { min-height: 2rem; line-height: 1; }`;",
			"views/shared.ts": "const styles = css`:host { ${unsafeCSS(SHU_VIEWPORT_CSS)} }`;",
		};
		expect(found(files)).toEqual([`views/bounded.ts: ${BOUNDS_ITS_HOST}`, `views/slotted.ts: ${BOUNDS_ITS_HOST}`]);
	});

	it("finds a component that calls the site, and not a pipeline", () => {
		const call = 'const read = () => conduit().follow(link, "why", Schema);';
		expect(found({ "views/components/list.ts": call, "views/pipelines/read.ts": call })).toEqual([`views/components/list.ts: ${COMPONENT_CALLS}`]);
	});
});

describe("what a test of a view leaves to the test kit", () => {
	const found = (files: Record<string, string>) => stated(viewTestFindings(sourcesOf(files)));

	it("finds a view added to the document whose update the next line awaits, and not one that waits on what it shows", () => {
		const files = {
			"components/a.test.ts": "document.body.appendChild(el);\nawait el.updateComplete;",
			"components/b.test.ts": "const el = document.body.append(new View()) as View;\nawait el.updateComplete;",
			"components/c.test.ts": "const el = await mounted(new View());",
			"components/d.test.ts": "document.body.appendChild(el);\nawait el.open(id);",
		};
		expect(found(files)).toEqual([`components/a.test.ts: ${MOUNTS_BY_HAND}`, `components/b.test.ts: ${MOUNTS_BY_HAND}`]);
	});

	it("finds a component's or a controller's test that installs what a page calls through, and not the conduit's own", () => {
		const files = {
			"components/a.test.ts": "installConduit(new TestConduit(answer));",
			"controllers/b.test.ts": 'installServedConduit("", required, own);',
			"controllers/c.test.ts": "page = setupShuTest({ dispatch });",
			"adapters/conduit.test.ts": "installConduit(new LiveConduit());",
		};
		expect(found(files)).toEqual([`components/a.test.ts: ${SETS_UP_BY_HAND}`, `controllers/b.test.ts: ${SETS_UP_BY_HAND}`]);
	});
});
