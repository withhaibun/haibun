// @vitest-environment jsdom
import { describe, expect, test, vi } from "vitest";
import { html, render } from "lit";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { iconToggle, shuBaseStyles, shuButtonCss, SHU_BASE, SHU_TOKENS, installShuTokens } from "./styles.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";
import { THEMES, contrastRatio, hexTokens, themeBlock, type TTheme } from "./theme-tokens.test-fake.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

describe("shared icon controls", () => {
	test("names glyphs and distinguishes actions, pressed toggles and expanded sections", () => {
		const press = vi.fn();
		const shown = document.createElement("div");
		render(
			html`
			${iconToggle({ symbol: SHU_SYMBOLS.fit, label: SHU_SYMBOLS.fit.label, press })}
			${iconToggle({ symbol: SHU_SYMBOLS.follow, title: "Follow selection", on: false, press })}
			${iconToggle({ symbol: SHU_SYMBOLS.layout, expanded: true, press })}
			${iconToggle({ label: "xy", title: "Face the plane", press })}
		`,
			shown,
		);
		const [action, toggle, section, word] = shown.querySelectorAll("button");
		expect(action?.getAttribute("aria-label")).toBe(`${SHU_SYMBOLS.fit.label}: ${SHU_SYMBOLS.fit.title}`);
		expect(action?.textContent.trim()).toBe(`${SHU_SYMBOLS.fit.glyph} ${SHU_SYMBOLS.fit.label}`);
		expect(action?.hasAttribute("aria-pressed")).toBe(false);
		expect(action?.hasAttribute("aria-expanded")).toBe(false);
		expect(toggle?.getAttribute("aria-label")).toBe("Follow selection");
		expect(toggle?.title, "a title that states more than the symbol's takes its place").toBe("Follow selection");
		expect(toggle?.getAttribute("aria-pressed")).toBe("false");
		expect(toggle?.hasAttribute("aria-expanded")).toBe(false);
		expect([section?.title, section?.getAttribute("aria-label")], "a symbol alone names its control by its meaning").toEqual([SHU_SYMBOLS.layout.title, SHU_SYMBOLS.layout.title]);
		expect(section?.getAttribute("aria-expanded")).toBe("true");
		expect(section?.hasAttribute("aria-pressed")).toBe(false);
		expect([word?.textContent.trim(), word?.title], "a word alone states what its press does").toEqual(["xy", "Face the plane"]);
		for (const control of shown.querySelectorAll("button")) control.click();
		expect(press).toHaveBeenCalledTimes(4);
	});
});

describe("the base sheet", () => {
	test("keeps the browser's field presentation while sharing typography and minimum targets (CA4D14)", () => {
		expect(SHU_BASE).not.toMatch(/appearance/);
		const fields = SHU_BASE.match(/input, select, textarea\s*\{([^}]+)\}/)?.[1];
		expect(fields).toMatch(/min-height: var\(--shu-control-target\)/);
		expect(fields).not.toMatch(/(?:background|border|color|padding|radius)\s*:/);
	});

	test("sizes a button that takes the shared look as a field, so a page's own button is as tall as a view's", () => {
		const [own, field] = [shuButtonCss(".page button").match(/\.page button \{([^}]+)\}/)?.[1], SHU_BASE.match(/input, select, textarea\s*\{([^}]+)\}/)?.[1]];
		expect(own).toContain(field?.trim());
	});

	const paletteOf = (theme: TTheme): Map<string, string> => {
		const block = themeBlock(theme);
		const palette = hexTokens(block);
		const hover = block
			.match(/--shu-bg-hover:\s*rgba\(([\d.,\s]+)\)/)?.[1]
			?.split(",")
			.map(Number);
		if (hover?.length !== 4 || hover.some((channel) => !Number.isFinite(channel))) throw new Error(`The ${theme} palette doesn't declare its hover overlay`);
		for (const surface of ["bg", "bg-soft", "bg-elevated"]) {
			const background = palette.get(surface);
			if (background === undefined) throw new Error(`The ${theme} palette doesn't declare --shu-${surface}`);
			const alpha = itemAt(hover, 3);
			const channels = Array.from({ length: 3 }, (_, index) =>
				Math.round(itemAt(hover, index) * alpha + Number.parseInt(background.slice(1 + index * 2, 3 + index * 2), 16) * (1 - alpha))
					.toString(16)
					.padStart(2, "0"),
			);
			palette.set(`bg-hover-${surface}`, `#${channels.join("")}`);
		}
		return palette;
	};

	describe.each(THEMES)("%s token contrast", (theme) => {
		test("keeps text legible on reading surfaces and essential boundaries visible", () => {
			const palette = paletteOf(theme);
			const colour = (name: string): string => {
				const value = palette.get(name);
				if (value === undefined) throw new Error(`The ${theme} palette doesn't declare --shu-${name}`);
				return value;
			};
			const contrast = (foreground: string, background: string, minimum: number): void => {
				expect(contrastRatio(colour(foreground), colour(background)), `${theme}: ${foreground} on ${background}`).toBeGreaterThanOrEqual(minimum);
			};
			const backgrounds = [
				"bg",
				"bg-soft",
				"bg-elevated",
				"bg-input",
				"accent-soft",
				"bg-error-soft",
				"bg-success-soft",
				"bg-warn-soft",
				"bg-info-soft",
				"bg-hover-bg",
				"bg-hover-bg-soft",
				"bg-hover-bg-elevated",
			];
			for (const background of backgrounds) {
				for (const foreground of ["fg", "fg-muted", "fg-faded", "link", "pred", "accent", "error", "success", "warn", "info", Access.confidential])
					contrast(foreground, background, 4.5);
				contrast("border-strong", background, 3);
			}
			// A reader reads names, values, relations, links and controls for long, on each surface that holds them, so these meet the enhanced contrast (WCAG 1.4.6).
			for (const background of ["bg", "bg-soft", "bg-elevated"])
				for (const foreground of ["fg", "fg-muted", "fg-faded", "link", "pred", "accent"]) contrast(foreground, background, 7);
			for (const status of ["error", "success", "warn", "info"]) contrast(status, `bg-${status}-soft`, 4.5);
			contrast("accent-fg", "accent", 4.5);
			contrast("accent-fg", Access.confidential, 4.5);
		});
	});
});

describe("design-token cascade", () => {
	test("SHU_TOKENS owns the token declarations", () => {
		expect(SHU_TOKENS).toMatch(/--shu-bg:\s*#ffffff/);
		expect(SHU_TOKENS).toMatch(/--shu-bg:\s*#14110e/);
		expect(SHU_TOKENS).toMatch(/:root\[data-theme="dark"\]/);
	});

	test("SHU_BASE is consumers only: it doesn't declare `--shu-…:`, which would block inheritance from a shadow root", () => {
		expect(SHU_BASE).not.toMatch(/--shu-[a-z0-9-]+:\s*#/);
		expect(SHU_BASE).toMatch(/var\(--shu-bg-/);
		expect(SHU_BASE).toMatch(/var\(--shu-fg/);
	});

	test("shuBaseStyles, the CSSResult components adopt into their shadow root, must NOT re-declare tokens. A `:host { --shu-bg: <default> }` rule inside a shadow tree dams the document-level theme cascade.", () => {
		const cssText = [shuBaseStyles].flat(2).map(String).join("\n");
		expect(cssText).not.toMatch(/--shu-bg:\s*#/);
		expect(cssText).not.toMatch(/:root\[data-theme=/);
		expect(cssText).toContain("var(--shu-bg");
	});

	test("installShuTokens publishes SHU_TOKENS to document.head exactly once", () => {
		document.getElementById("shu-tokens-root")?.remove();
		installShuTokens();
		installShuTokens();
		const styles = document.querySelectorAll("#shu-tokens-root");
		expect(styles).toHaveLength(1);
		expect(itemAt(styles, 0).textContent).toBe(SHU_TOKENS);
	});
});
