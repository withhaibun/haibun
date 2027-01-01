// @vitest-environment jsdom
/**
 * Regression guard for the lit finalize-via-observedAttributes contract.
 *
 * lit computes `elementStyles` lazily the first time its `static observedAttributes`
 * getter runs (`customElements.define` reads it). A subclass that overrode the getter
 * with a raw `return [...]` never called `super`, so `finalize()` never ran and the
 * component inherited the base class's empty `elementStyles`: every `static styles`
 * rule was silently dropped from the shadow root (without layout, sizing, a resize
 * handle or the aria-pressed highlight). jsdom doesn't apply CSS, so attribute-reflection
 * tests stayed green while the live UI was unstyled. This test pins the mechanism that
 * jsdom *can* see: declaring `observedHtmlAttributes` must still finalize styles.
 */
import { declareSpec } from "../../test/catalog-fixture.js";
import { graphRoute } from "../derivations/graph-shown.js";
import { VIEW } from "../graph/domains/views.js";
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { css, html, render, type TemplateResult } from "lit";
import { Signal } from "@lit-labs/signals";
import { RELOAD } from "@haibun/core/lib/domains/refusal-terms.js";
import { concernOfElement } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import * as z from "zod";
import {
	applyTapTarget,
	attributeWriteLead,
	CUT_MARK,
	describeStateWrite,
	EmptyStateSchema,
	findTapTarget,
	persistFieldUnknownRefusal,
	SHOW_CONTROLS_FIELD,
	ShowControlsSchema,
	ShuElement,
	sealedOverrideRefusal,
	stateWriteLead,
	undrawnRefusal,
	type TLinkedData,
} from "./shu-element.js";
import "./load-renders.js";
import { SHU_ATTR, SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import type { TPaneOpen } from "../derivations/pane-kinds.js";
import { ShuColumnPane } from "./shu-column-pane.js";
import { clearStoredFields, newPage, refusalsIn, reportedErrors, setupShuTest, storeFields, mounted } from "../../test/setup.js";
import { pagePreferences } from "../root.js";
import { shuBaseStyles } from "./styles.js";
import { getPageTapAction, TAP_ACTION_EVENT } from "../controllers/tap-action-controller.js";
import { Cell } from "@haibun/core/lib/machines/cell.js";

/** The place zod's account of a refused value names the field it refused, as its issue's path. */
const ZOD_ISSUE_PATH = "at label";

const S = z.object({ x: z.string().default("") });

class FinalizeProbe extends ShuElement<typeof S> {
	summarizeForContext() {
		return null;
	}

	static observedHtmlAttributes = ["foo", "bar"];
	static styles = [shuBaseStyles, css`:host { color: var(--shu-fg); }`];
	constructor() {
		super(S, { x: "" });
	}
	render(): TemplateResult {
		return html`<div></div>`;
	}
}
customElements.define("shu-finalize-probe", FinalizeProbe);

describe("ShuElement observedAttributes → finalize contract", () => {
	it("declared observedHtmlAttributes appear in observedAttributes (via super)", () => {
		expect(FinalizeProbe.observedAttributes).toEqual(expect.arrayContaining(["foo", "bar"]));
	});

	it("declaring attributes still triggers finalize so static styles are adopted (not inherited-empty)", () => {
		// Accessing observedAttributes is what the browser does at define() time; the base getter
		// calls super.observedAttributes, which runs finalize() and builds elementStyles on THIS class.
		void FinalizeProbe.observedAttributes;
		expect(Object.hasOwn(FinalizeProbe, "elementStyles")).toBe(true);
		const elementStyles = (FinalizeProbe as unknown as { elementStyles: unknown[] }).elementStyles;
		expect(elementStyles.length, "the styles of every component and its own").toBe([shuBaseStyles].flat(2).length + 1);
	});
});

describe("ShuElement's concern", () => {
	/** Renders `template` into a container of its own on the page and returns the probe it holds. */
	const rendered = (template: TemplateResult): HTMLElement | null => {
		const container = document.body.appendChild(document.createElement("div"));
		render(template, container);
		return container.querySelector("shu-finalize-probe");
	};

	it("is the CURIE its name states where its template doesn't state a page target on it", () => {
		expect(rendered(html`<shu-finalize-probe></shu-finalize-probe>`)?.dataset.concern).toBe(concernOfElement("shu-finalize-probe"));
	});

	it("keeps the page target its template states on it once it is connected", () => {
		expect(rendered(html`<shu-finalize-probe data-concern=${SHU_CONCERNS["chat-output"]}></shu-finalize-probe>`)?.dataset.concern).toBe(SHU_CONCERNS["chat-output"]);
	});
});

class SealedOverrideProbe extends ShuElement<typeof S> {
	summarizeForContext() {
		return null;
	}

	constructor() {
		super(S, { x: "" });
	}
	connectedCallback(): void {} // raw override of a sealed method, must throw at construction
	render(): TemplateResult {
		return html`<div></div>`;
	}
}
customElements.define("shu-sealed-override-probe", SealedOverrideProbe);

describe("ShuElement sealed-lifecycle guard", () => {
	it("throws at construction if a subclass overrides a sealed lifecycle method instead of the hook", () => {
		expect(() => new SealedOverrideProbe()).toThrow(sealedOverrideRefusal("shu-sealed-override-probe", "connectedCallback", "onConnected"));
	});
});

const watched = new Cell("before the element connected");
class WatchProbe extends ShuElement<typeof S> {
	read: string[] = [];
	summarizeForContext() {
		return null;
	}
	constructor() {
		super(S, { x: "" });
	}
	protected override onConnected(): void {
		this.watchSignal(watched, (value) => this.read.push(value));
	}
	render(): TemplateResult {
		return html``;
	}
}
customElements.define("shu-watch-probe", WatchProbe);

describe("ShuElement watchSignal", () => {
	it("reads the value a cell held before the element connected, then each change, as a page's stream that opened before the page mounted", () => {
		const probe = document.body.appendChild(new WatchProbe());
		watched.set("changed");
		expect(probe.read).toEqual(["before the element connected", "changed"]);
		probe.remove();
	});
});

describe("ShuElement off the page", () => {
	const subject = new Signal.State("Action");
	class FollowsProbe extends ShuElement<typeof S> {
		drawn: string[] = [];
		summarizeForContext() {
			return null;
		}
		constructor() {
			super(S, { x: "" });
		}
		override willUpdate(): void {
			this.drawn.push(subject.get());
		}
		render(): TemplateResult {
			return html`<div></div>`;
		}
	}
	customElements.define("shu-follows-probe", FollowsProbe);

	it("doesn't follow what the page shows where an update was due as it left, and draws once more as it returns", async () => {
		const probe = await mounted(new FollowsProbe());
		expect(probe.drawn).toEqual(["Action"]);
		probe.remove();
		probe.requestUpdate();
		await probe.updateComplete;
		subject.set("Email");
		await probe.updateComplete;
		expect(probe.drawn, "the view left the page").toEqual(["Action"]);
		await mounted(probe);
		expect(probe.drawn).toEqual(["Action", "Email"]);
		probe.remove();
	});
});

const P = z.object({ size: z.number().default(10), tone: z.string().default("plain"), volatile: z.string().default("") });

class PersistProbe extends ShuElement<typeof P> {
	summarizeForContext() {
		return null;
	}

	static persistFields = ["size", "tone"] as const;
	key: string | null = "";
	constructor() {
		super(P, {});
	}
	protected override get persistKey(): string | null {
		return this.key;
	}
	set(partial: Partial<z.infer<typeof P>>): void {
		this.setState(partial);
	}
	get current(): z.infer<typeof P> {
		return this.state;
	}
	render(): TemplateResult {
		return html`<div></div>`;
	}
}
customElements.define("shu-persist-probe", PersistProbe);

describe("ShuElement persistFields", () => {
	beforeEach(() => {
		clearStoredFields("shu-persist-probe");
	});

	const attach = (key: string | null = ""): PersistProbe => {
		const el = new PersistProbe();
		el.key = key;
		document.body.appendChild(el);
		return el;
	};

	it("setState write-through persists declared fields; a fresh instance with the same key restores them", () => {
		const a = attach();
		a.set({ size: 42, tone: "warm", volatile: "not persisted" });
		pagePreferences().flush();
		a.remove();
		const b = attach();
		expect(b.current.size).toBe(42);
		expect(b.current.tone).toBe("warm");
		expect(b.current.volatile).toBe("");
	});

	it("instances persist independently per persistKey", () => {
		const a = attach("one");
		a.set({ size: 1 });
		const b = attach("two");
		b.set({ size: 2 });
		pagePreferences().flush();
		a.remove();
		b.remove();
		expect(attach("one").current.size).toBe(1);
		expect(attach("two").current.size).toBe(2);
	});

	it("restores after a connected view receives its identity and follows only that identity's changes", async () => {
		storeFields("shu-persist-probe", "one", { size: 42, tone: "warm" });
		const el = attach(null);
		el.key = "one";
		el.requestUpdate();
		await el.updateComplete;
		expect(el.current.size).toBe(42);
		el.key = "two";
		el.requestUpdate();
		await el.updateComplete;
		expect(el.current.size).toBe(10);
		expect(el.current.tone).toBe("plain");
		const oldKey = attach("one");
		oldKey.set({ size: 99 });
		expect(el.current.size).toBe(10);
		el.set({ size: 7 });
		pagePreferences().flush();
		expect(attach("two").current.size).toBe(7);
		expect(attach("one").current.size).toBe(99);
	});

	it("keeps explicitly changed fields when a connected view changes its identity before rendering", async () => {
		storeFields("shu-persist-probe", "two", { size: 42, tone: "warm" });
		const el = attach("one");
		el.key = "two";
		el.set({ size: 7 });
		await el.updateComplete;
		expect(el.current.size).toBe(7);
		expect(el.current.tone).toBe("warm");
		pagePreferences().flush();
		expect(attach("two").current.size).toBe(7);
	});

	it("keeps a pending write under its original identity when the view changes records", async () => {
		const el = attach("one");
		el.set({ size: 7, tone: "warm" });
		el.key = "two";
		el.requestUpdate();
		await el.updateComplete;
		el.set({ size: 9 });
		pagePreferences().flush();
		expect(attach("one").current.size).toBe(7);
		expect(attach("one").current.tone).toBe("warm");
		expect(attach("two").current.size).toBe(9);
		expect(attach("two").current.tone).toBe("plain");
	});

	it("a null persistKey doesn't persist or restore", () => {
		storeFields("shu-persist-probe", "", { size: 99 });
		const el = attach(null);
		expect(el.current.size).toBe(10);
		el.set({ size: 5 });
		pagePreferences().flush();
		expect(pagePreferences().read("shu-persist-probe", "")).toEqual({ size: 99 });
	});

	it("a field set explicitly before attach is never overwritten by the remembered value; others restore", () => {
		storeFields("shu-persist-probe", "", { size: 7, tone: "cool" });
		const el = new PersistProbe();
		el.set({ size: 33 });
		document.body.appendChild(el);
		expect(el.current.size).toBe(33);
		expect(el.current.tone).toBe("cool");
	});

	it("stored fields the schema refuses, as an earlier version of a view stored them, are removed, and the view opens with its own state", () => {
		const handle = setupShuTest();
		storeFields("shu-persist-probe", "", { size: "not-a-number", tone: "cool" });
		let el: PersistProbe | undefined;
		expect(
			reportedErrors(() => {
				el = attach();
			}),
		).toEqual([]);
		expect([el?.current.size, el?.current.tone]).toEqual([10, "plain"]);
		expect(pagePreferences().read("shu-persist-probe", ""), "the refused fields are removed from the page's preferences").toBeUndefined();
		handle.teardown();
	});

	it("a typo'd persistFields entry fails fast at construction", () => {
		const Bad = class extends ShuElement<typeof P> {
			summarizeForContext() {
				return null;
			}

			static persistFields = ["nope"] as const;
			constructor() {
				super(P, {});
			}
			render(): TemplateResult {
				return html`<div></div>`;
			}
		};
		customElements.define("shu-persist-bad-probe", Bad);
		expect(() => new Bad()).toThrow(persistFieldUnknownRefusal("shu-persist-bad-probe", "nope"));
	});
});

/**
 * A bound attribute reads as the value the element wrote to it. The browser reports each attribute change as a reaction,
 * and delivers the reactions it holds for other attributes whenever the element writes one, as it does while it upgrades
 * an element parsed from markup.
 */
describe("ShuElement attribute fields", () => {
	const Schema = z.object({ open: z.boolean().default(true), marked: z.boolean().default(false), label: z.string().default(""), busy: z.boolean().nullish() });

	class FieldProbe extends ShuElement<typeof Schema> {
		summarizeForContext() {
			return null;
		}

		static attributeFields = {
			"data-open": "open",
			"data-marked": "marked",
			"data-label": "label",
			[SHU_ATTR.ARIA_EXPANDED]: "open",
			[SHU_ATTR.ARIA_PRESSED]: "marked",
			[SHU_ATTR.ARIA_LABEL]: "label",
			[SHU_ATTR.ARIA_BUSY]: "busy",
		};
		constructor() {
			super(Schema, { busy: true });
		}
		render(): TemplateResult {
			return html`<span></span>`;
		}
		read(): z.infer<typeof Schema> {
			return this.state;
		}
		write(partial: Partial<z.infer<typeof Schema>>): void {
			this.setState(partial);
		}

		/** The reactions the browser holds for this element and has not delivered. */
		queued: Array<[string, string | null]> = [];
		/** The browser delivers the reactions it holds whenever the element writes an attribute, which the element does as
		 *  it reflects its state. */
		private deliverQueued(): void {
			while (this.queued.length > 0) {
				const [name, value] = this.queued.shift() as [string, string | null];
				this.attributeChangedCallback(name, null, value);
			}
		}
		override setAttribute(name: string, value: string): void {
			super.setAttribute(name, value);
			this.deliverQueued();
		}
		override removeAttribute(name: string): void {
			super.removeAttribute(name);
			this.deliverQueued();
		}
	}
	if (!customElements.get("shu-field-probe")) customElements.define("shu-field-probe", FieldProbe);

	/** An attribute declared on the element, the reaction that reports it, and the reaction that reports the element's own write. */
	const declare = (el: FieldProbe, name: string, value: string): void => {
		el.setAttribute(name, value);
		el.attributeChangedCallback(name, null, value);
		el.attributeChangedCallback(name, value, el.getAttribute(name));
	};

	it("keeps a default-true boolean declared false where the reaction for its own write is delivered after it", () => {
		const el = document.createElement("shu-field-probe") as FieldProbe;
		declare(el, "data-open", "false");
		expect(el.read().open).toBe(false);
		expect(el.getAttribute("data-open")).toBe("false");
	});

	it("reads an attribute declared on it that the browser delivers while it writes another attribute back", () => {
		// What the browser does as it upgrades an element parsed from markup: it holds one reaction per attribute and
		// delivers them in order. Reading the first empties the label attribute, and that write delivers the second.
		const el = document.createElement("shu-field-probe") as FieldProbe;
		el.setAttribute("data-label", "x");
		el.queued = [["data-open", "false"]];
		el.attributeChangedCallback("data-label", "x", "");
		expect(el.read().label, "the attribute read first reaches the state").toBe("");
		expect(el.read().open, "and so does the one delivered while the element writes it back").toBe(false);
	});

	it("keeps a default-false boolean presence-based, so a style can select it", () => {
		const el = document.createElement("shu-field-probe") as FieldProbe;
		declare(el, "data-marked", "true");
		expect(el.read().marked).toBe(true);
		expect(el.getAttribute("data-marked")).toBe("");
		declare(el, "data-marked", "false");
		expect(el.read().marked).toBe(false);
		expect(el.hasAttribute("data-marked")).toBe(false);
	});

	it("exposes initial accessible flags and reflects later state changes as Boolean ARIA values", async () => {
		const el = document.body.appendChild(new FieldProbe());
		try {
			expect(el.getAttribute(SHU_ATTR.ARIA_EXPANDED)).toBe("true");
			expect(el.getAttribute(SHU_ATTR.ARIA_PRESSED)).toBe("false");
			el.write({ open: false, marked: true, label: "Options" });
			expect(el.getAttribute(SHU_ATTR.ARIA_EXPANDED)).toBe("false");
			expect(el.getAttribute(SHU_ATTR.ARIA_PRESSED)).toBe("true");
			expect(el.getAttribute(SHU_ATTR.ARIA_LABEL)).toBe(el.read().label);
			declare(el, SHU_ATTR.ARIA_EXPANDED, "true");
			expect(el.read().open).toBe(true);
			expect(el.getAttribute(SHU_ATTR.ARIA_EXPANDED)).toBe("true");
			await el.updateComplete;
		} finally {
			el.remove();
		}
	});

	it.each(["", "yes"])("rejects the invalid Boolean ARIA value %j without changing the state", (value) => {
		const el = new FieldProbe();
		expect(() => el.attributeChangedCallback(SHU_ATTR.ARIA_EXPANDED, null, value)).toThrow(attributeWriteLead("shu-field-probe", "open", SHU_ATTR.ARIA_EXPANDED, value));
		expect(el.read().open).toBe(true);
	});

	it.each([null, undefined])("removes an unset Boolean ARIA value %j without restoring its initial state", (value) => {
		const el = new FieldProbe();
		el.write({ busy: false });
		expect(el.getAttribute(SHU_ATTR.ARIA_BUSY)).toBe("false");
		el.write({ busy: value });
		expect(el.read().busy).toBe(value);
		expect(el.hasAttribute(SHU_ATTR.ARIA_BUSY)).toBe(false);
	});
});

/**
 * An invalid state write is a caller error, and the console is where it lands. A bare ZodError names only the failing
 * field. It doesn't name the element, the write or the attribute that drove it, and setState is re-entrant
 * (state → attribute → attributeChangedCallback → setState), so the stack does not show either.
 */
describe("ShuElement invalid state reporting", () => {
	const Schema = z.object({ label: z.string(), count: z.number().default(0) });

	class ReportProbe extends ShuElement<typeof Schema> {
		summarizeForContext() {
			return null;
		}

		// A number-bound attribute: a non-numeric attribute value coerces to NaN, which the schema rejects: the one way to
		// drive a rejected write in through attributeChangedCallback.
		static attributeFields = { "data-count": "count", "data-label": "label" };
		constructor() {
			super(Schema, { label: "start" });
		}
		render(): TemplateResult {
			return html`<span>${this.state.label}</span>`;
		}
		write(partial: Partial<z.infer<typeof Schema>>): void {
			this.setState(partial);
		}
		read(): z.infer<typeof Schema> {
			return this.state;
		}
	}
	if (!customElements.get("shu-report-probe")) customElements.define("shu-report-probe", ReportProbe);

	const probe = (): ReportProbe => document.createElement("shu-report-probe") as ReportProbe;

	it("names the element, the write, and the offending value, and keeps the original error as the cause", () => {
		let thrown: Error | undefined;
		try {
			probe().write({ label: undefined as unknown as string });
		} catch (e) {
			thrown = e as Error;
		}
		if (thrown === undefined) throw new Error("the write of a state its schema refuses doesn't throw");
		expect(thrown.message).toContain(stateWriteLead("shu-report-probe", describeStateWrite({ label: undefined })));
		expect(thrown.message).toContain(ZOD_ISSUE_PATH); // zod's own account of the failure, kept
		expect((thrown.cause as z.ZodError).issues[0]?.path).toEqual(["label"]);
	});

	it("reports the value that failed, not just the field name", () => {
		expect(() => probe().write({ count: "seven" as unknown as number })).toThrow(describeStateWrite({ count: "seven" }));
	});

	it("cuts a long value rather than flooding the console with it", () => {
		let thrown: Error | undefined;
		try {
			probe().write({ count: "x".repeat(500) as unknown as number });
		} catch (e) {
			thrown = e as Error;
		}
		expect(thrown?.message).toContain(CUT_MARK);
		expect(thrown?.message.length).toBeLessThan(300);
	});

	// Driven through attributeChangedCallback: the reaction the browser invokes on an attribute write. jsdom does not
	// enqueue custom-element reactions for setAttribute, so calling it is what a real attribute change does here.
	it("names the attribute that drove a rejected write, since setState only sees the state it was handed", () => {
		let thrown: Error | undefined;
		try {
			probe().attributeChangedCallback("data-count", null, "seven");
		} catch (e) {
			thrown = e as Error;
		}
		expect(thrown?.message).toContain(attributeWriteLead("shu-report-probe", "count", "data-count", "seven"));
	});

	// A state→attribute write removes the attribute when the value is the initial state, and the browser reports that
	// removal back; it reads back as the state the element holds, so a boot-time attribute write doesn't loop (CA4D7).
	it("reads a removed attribute as the field's initial state", () => {
		const el = probe();
		const initial = el.read().label;
		el.write({ label: "a name" });
		expect(() => el.attributeChangedCallback("data-label", "a name", null)).not.toThrow();
		expect(el.read().label).toBe(initial);
		expect(() => el.attributeChangedCallback("data-label", null, null)).not.toThrow();
		expect(el.read().label).toBe(initial);
	});
});

describe("reading whether the hosting column is collapsed", () => {
	// Ambient, at any depth: this is what the pane→column→scroller threading replaced, which could not reach a view
	// nested inside another view's shadow root at all.
	const EmptySchema = z.object({});

	class Deep extends ShuElement<typeof EmptySchema> {
		summarizeForContext(): TLinkedData | null {
			return null;
		}
		constructor() {
			super(EmptySchema, {});
		}
		get collapsed(): boolean {
			return this.columnCollapsed;
		}
		render() {
			return html``;
		}
	}
	class Wrapper extends ShuElement<typeof EmptySchema> {
		summarizeForContext(): TLinkedData | null {
			return null;
		}
		constructor() {
			super(EmptySchema, {});
		}
		render() {
			return html`<shu-deep-probe></shu-deep-probe>`;
		}
	}

	beforeAll(() => {
		// A pane observes its size, to reserve its strip's height where it is docked.
		if (!customElements.get("shu-deep-probe")) customElements.define("shu-deep-probe", Deep);
		if (!customElements.get("shu-wrapper-probe")) customElements.define("shu-wrapper-probe", Wrapper);
	});

	beforeEach(() => newPage());

	const deepInPane = async (): Promise<{ pane: ShuColumnPane; deep: Deep }> => {
		const pane = new ShuColumnPane();
		pane.setAttribute("label", "A");
		pane.dataset.columnKey = "a";
		const wrapper = document.createElement("shu-wrapper-probe") as Wrapper;
		pane.appendChild(wrapper);
		await mounted(pane);
		await wrapper.updateComplete;
		const deep = wrapper.shadowRoot?.querySelector("shu-deep-probe") as Deep;
		await deep.updateComplete;
		return { pane, deep };
	};

	it("reaches a view nested inside another view's shadow root", async () => {
		const { pane, deep } = await deepInPane();
		expect(deep.collapsed, "open to begin with").toBe(false);
		pane.setMinimized(true);
		await deep.updateComplete;
		expect(deep.collapsed, "and updated when its column becomes a strip, without the wrapper passing it down").toBe(true);
	});

	it("follows the column back open", async () => {
		const { pane, deep } = await deepInPane();
		pane.setMinimized(true);
		await deep.updateComplete;
		pane.setMinimized(false);
		await deep.updateComplete;
		expect(deep.collapsed).toBe(false);
	});

	it("returns open for a view outside a column, rather than throwing", async () => {
		const loose = await mounted(document.createElement("shu-deep-probe") as Deep);
		expect(loose.collapsed).toBe(false);
	});
});

describe("findTapTarget", () => {
	beforeEach(() => {
		getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.CLEAR });
	});

	afterEach(() => {
		getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.CLEAR });
	});

	class SettingsProbe extends ShuElement<typeof ShowControlsSchema> {
		static attributeFields = SHOW_CONTROLS_FIELD;
		summarizeForContext() {
			return null;
		}
		constructor() {
			super(ShowControlsSchema, { showControls: false });
		}
		override copyOf(key: string): string {
			return `value of ${key}`;
		}
		render(): TemplateResult {
			return html``;
		}
	}
	customElements.define("shu-settings-probe", SettingsProbe);
	const copyMark = (key: string): HTMLElement => {
		const span = document.createElement("span");
		span.setAttribute(SHU_ATTR.DATA_COPY, key);
		return span;
	};
	const toolbar = (): HTMLElement => {
		const bar = document.createElement("span");
		bar.setAttribute(SHU_ATTR.TAP_TOOLBAR, "");
		return bar;
	};

	it("returns the finest view that accepts the action, past one that doesn't", () => {
		const [view, plain] = [new SettingsProbe(), new FinalizeProbe()];
		expect(findTapTarget([plain, view, document.body], "settings")).toBe(view);
	});

	it("returns a marked value for a copy, before the view that holds it", () => {
		const [value, view] = [copyMark("title"), new SettingsProbe()];
		expect(findTapTarget([value, view], "copy")).toBe(value);
	});

	it("doesn't return a target for a press on the toolbar", () => {
		expect(findTapTarget([toolbar(), new SettingsProbe()], "settings")).toBeNull();
	});

	it("returns null where each element on the path refuses the action", () => {
		expect(findTapTarget([new FinalizeProbe(), document.body], "pin")).toBeNull();
	});

	it("applies settings to the view, and copies a marked value as its view computes it", async () => {
		const writeText = vi.fn(async () => undefined);
		Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
		const [value, view] = [copyMark("title"), new SettingsProbe()];
		applyTapTarget([value, view], value, "copy");
		applyTapTarget([view], view, "settings");
		expect(view.isTapActionApplied("settings")).toBe(true);
		await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith("value of title"));
	});

	it("explains a view that presents records, opening the axioms pane of those records, and passes over one that presents an empty list", () => {
		const records = [{ label: "Email", id: "m1" }];
		class PresentingProbe extends FinalizeProbe {
			override presents() {
				return records;
			}
		}
		customElements.define("shu-presenting-probe", PresentingProbe);
		const [plain, presenting] = [new FinalizeProbe(), new PresentingProbe()];
		expect(findTapTarget([plain, document.body], "inspect")).toBeNull();
		expect(findTapTarget([plain, presenting], "inspect")).toBe(presenting);
		const opened: TPaneOpen[] = [];
		presenting.addEventListener(SHU_EVENT.PANE_OPEN, (e) => opened.push((e as CustomEvent<TPaneOpen>).detail));
		applyTapTarget([presenting], presenting, "inspect");
		expect(opened).toEqual([
			{ pane: { paneType: "component", tag: SHU_TAG.GRAPH_SOURCE, label: "logic view: explain what the view presents", data: { records } }, addToSelection: false },
		]);
	});

	it("opens the graph a view states, as the page's address holds it, and the marked record of a view that presents one", () => {
		class SceneProbe extends FinalizeProbe {
			override graphShown() {
				return { scene: "proof", layout: VIEW.lr };
			}
		}
		class RecordProbe extends FinalizeProbe {
			override presents() {
				return [{ label: "Email", id: "m1" }];
			}
		}
		customElements.define("shu-scene-probe", SceneProbe);
		customElements.define("shu-record-probe", RecordProbe);
		const handle = setupShuTest();
		const [plain, scene, record] = [new FinalizeProbe(), new SceneProbe(), new RecordProbe()];
		expect(findTapTarget([plain, document.body], "graph"), "a view that states no graph doesn't take the action").toBeNull();
		declareSpec({ types: ["Note"] });
		expect(findTapTarget([record], "graph"), "nor does a view of a record whose type the catalog doesn't declare").toBeNull();
		declareSpec({ types: ["Email"] });
		const opened: TPaneOpen[] = [];
		for (const view of [record, scene]) {
			view.addEventListener(SHU_EVENT.PANE_OPEN, (e) => opened.push((e as CustomEvent<TPaneOpen>).detail));
			applyTapTarget([view], view, "graph");
		}
		expect(opened.map(({ pane }) => pane.paneType === "component" && pane.tag)).toEqual([SHU_TAG.POLYMORPHIC_GRAPH_VIEW, SHU_TAG.POLYMORPHIC_GRAPH_VIEW]);
		expect(
			opened.map(({ route }) => route),
			"each states the whole graph, so nothing an earlier link stated stays",
		).toEqual([graphRoute({ focus: { label: "Email", id: "m1" } }), graphRoute({ scene: "proof", layout: VIEW.lr })]);
		handle.teardown();
	});

	it("makes an accepting view focusable while an action is primed and applies it with Enter", () => {
		const view = document.body.appendChild(new SettingsProbe());
		getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.TOGGLE, action: "settings" });
		expect(view.tabIndex).toBe(0);
		view.focus();
		expect(document.activeElement).toBe(view);
		const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true, cancelable: true });
		view.dispatchEvent(enter);
		expect(enter.defaultPrevented).toBe(true);
		expect(view.isTapActionApplied("settings")).toBe(true);
		expect(getPageTapAction().state.get().primed).toBeNull();
		expect(view.hasAttribute(SHU_ATTR.TAB_INDEX)).toBe(false);
	});

	it("retains explicit tab order and Shift repetition without applying a held Enter twice", () => {
		const view = new SettingsProbe();
		view.tabIndex = -1;
		document.body.appendChild(view);
		getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.TOGGLE, action: "settings" });
		view.focus();
		const press = (repeat: boolean) => view.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, repeat, bubbles: true, cancelable: true }));
		press(false);
		press(true);
		expect(view.isTapActionApplied("settings")).toBe(true);
		expect(getPageTapAction().state.get().primed).toBe("settings");
		press(false);
		expect(view.isTapActionApplied("settings")).toBe(false);
		getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.RELEASE_SHIFT });
		expect(view.getAttribute(SHU_ATTR.TAB_INDEX)).toBe("-1");
	});

	it("preserves nested input keys and shortcuts and removes its temporary tab stop on disconnection", () => {
		const view = document.body.appendChild(new SettingsProbe());
		const input = view.appendChild(document.createElement("input"));
		getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.TOGGLE, action: "settings" });
		const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
		input.dispatchEvent(enter);
		const shortcut = new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true });
		view.dispatchEvent(shortcut);
		expect(enter.defaultPrevented).toBe(false);
		expect(shortcut.defaultPrevented).toBe(false);
		expect(view.isTapActionApplied("settings")).toBe(false);
		expect(getPageTapAction().state.get().primed).toBe("settings");
		view.remove();
		expect(view.hasAttribute(SHU_ATTR.TAB_INDEX)).toBe(false);
		const ordered = document.body.appendChild(new SettingsProbe());
		ordered.tabIndex = -1;
		getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.CLEAR });
		expect(ordered.getAttribute(SHU_ATTR.TAB_INDEX)).toBe("-1");
	});
});

/** A view whose drawing fails once it is broken. */
class UndrawnProbe extends ShuElement<typeof EmptyStateSchema> {
	broken = false;
	constructor() {
		super(EmptyStateSchema);
	}
	summarizeForContext(): null {
		return null;
	}
	render(): TemplateResult {
		if (this.broken) throw new Error("the lamp is out");
		return html`<p>drawn</p>`;
	}
}
customElements.define("shu-undrawn-probe", UndrawnProbe);

describe("a view that fails as it draws", () => {
	it("states why and what to do in place of what it drew before, and still throws", async () => {
		setupShuTest();
		const el = await mounted(new UndrawnProbe());
		el.broken = true;
		el.requestUpdate();
		await expect(el.updateComplete).rejects.toThrow("the lamp is out");
		expect(refusalsIn(el)).toEqual([{ error: undrawnRefusal("shu-undrawn-probe", "the lamp is out"), remedy: RELOAD.client }]);
		expect(el.shadowRoot?.textContent).not.toContain("drawn");
	});
});

describe("a view whose items view's module hasn't loaded", () => {
	class HoldsItemsProbe extends ShuElement<typeof EmptyStateSchema> {
		constructor() {
			super(EmptyStateSchema, {});
		}
		protected override itemsView(): Element {
			return document.createElement("shu-module-not-loaded");
		}
		summarizeForContext(): TLinkedData | null {
			return null;
		}
		render(): TemplateResult {
			return html``;
		}
	}
	customElements.define("shu-holds-items-probe", HoldsItemsProbe);

	it("shows no items and no records until it loads", () => {
		const view = new HoldsItemsProbe();
		expect(view.items()).toEqual([]);
		expect(view.shownRecords().of.total).toBe(0);
	});
});
