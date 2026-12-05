// @vitest-environment jsdom
import { describe, expect, test, vi } from "vitest";
import { html, render } from "lit";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { iconToggle, shuBaseStyles, SHU_BASE, SHU_TOKENS, installShuTokens } from "./styles.js";

describe("shared icon controls", () => {
	test("names glyphs and distinguishes actions, pressed toggles and expanded sections", () => {
		const press = vi.fn();
		const shown = document.createElement("div");
		render(
			html`
			${iconToggle({ id: "fit", glyph: "+", label: "fit", title: "Fit the graph", press })}
			${iconToggle({ id: "follow", glyph: ">", title: "Follow selection", on: false, press })}
			${iconToggle({ id: "settings", glyph: "*", title: "Layout settings", expanded: true, press })}
		`,
			shown,
		);
		const [action, toggle, section] = shown.querySelectorAll("button");
		expect(action?.getAttribute("aria-label")).toBe("fit: Fit the graph");
		expect(action?.hasAttribute("aria-pressed")).toBe(false);
		expect(action?.hasAttribute("aria-expanded")).toBe(false);
		expect(toggle?.getAttribute("aria-label")).toBe("Follow selection");
		expect(toggle?.getAttribute("aria-pressed")).toBe("false");
		expect(toggle?.hasAttribute("aria-expanded")).toBe(false);
		expect(section?.getAttribute("aria-expanded")).toBe("true");
		expect(section?.hasAttribute("aria-pressed")).toBe(false);
		for (const control of shown.querySelectorAll("button")) control.click();
		expect(press).toHaveBeenCalledTimes(3);
	});
});

describe("the theme palettes", () => {
	/** Each palette's value of `token`, in the order the tokens state the palettes: light, then dark. */
	const HEX = "#[0-9a-f]{6}";
	const valuesOf = (token: string, value: string): string[] => [...SHU_TOKENS.matchAll(new RegExp(`${token}: (${value});`, "g"))].map((match) => itemAt(match, 1));
	/** The colour a colour-inverting filter paints `hex` as. */
	const inverted = (hex: string): string => `#${(0xffffff - Number.parseInt(hex.slice(1), 16)).toString(16).padStart(6, "0")}`;

	test("give an inverted document the surface whose inversion is the theme's own, so a dark theme shows it on its background", () => {
		const surfaces = valuesOf("--shu-inverted-document-bg", HEX);
		const backgrounds = valuesOf("--shu-bg", HEX);
		const inverts = valuesOf("--shu-invert", "[01]");
		expect(surfaces.length, "each palette states the surface").toBe(backgrounds.length);
		expect(surfaces.map((surface, at) => (itemAt(inverts, at) === "1" ? inverted(surface) : surface))).toEqual(backgrounds);
	});
});

describe("the base sheet", () => {
	test("keeps the browser's control presentation while sharing typography and minimum targets (CA4D14)", () => {
		expect(SHU_BASE).not.toMatch(/appearance/);
		const controls = SHU_BASE.match(/button, input, select, textarea\s*\{([^}]+)\}/)?.[1];
		expect(controls).toBeDefined();
		expect(controls).not.toMatch(/(?:background|border|color|padding|radius)\s*:/);
	});

	const paletteOf = (theme: string): Map<string, string> => {
		const selector = theme === "light" ? /:host, :root\s*\{([^}]+)\}/ : /:root\[data-theme="dark"\]\s*\{([^}]+)\}/;
		const block = SHU_TOKENS.match(selector)?.[1];
		if (block === undefined) throw new Error(`The token sheet doesn't declare the ${theme} palette`);
		const palette = new Map([...block.matchAll(/--shu-([\w-]+):\s*(#[\da-f]{6});/gi)].map(([, name, value]) => [String(name), String(value)]));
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

	const luminance = (hex: string): number =>
		[0.2126, 0.7152, 0.0722].reduce((total, weight, index) => {
			const channel = Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255;
			return total + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
		}, 0);

	describe.each(["light", "dark"])("%s token contrast", (theme) => {
		test("keeps text legible on reading surfaces and essential boundaries visible", () => {
			const palette = paletteOf(theme);
			const colour = (name: string): number => {
				const value = palette.get(name);
				if (value === undefined) throw new Error(`The ${theme} palette doesn't declare --shu-${name}`);
				return luminance(value);
			};
			const contrast = (foreground: string, background: string, minimum: number): void => {
				const a = colour(foreground);
				const b = colour(background);
				expect((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), `${theme}: ${foreground} on ${background}`).toBeGreaterThanOrEqual(minimum);
			};
			const backgrounds = [
				"bg",
				"bg-soft",
				"bg-elevated",
				"bg-input",
				"bg-input-focus",
				"bg-info-card",
				"accent-soft",
				"pred-soft",
				"bg-error-soft",
				"bg-success-soft",
				"bg-warn-soft",
				"bg-info-soft",
				"bg-hover-bg",
				"bg-hover-bg-soft",
				"bg-hover-bg-elevated",
			];
			for (const background of backgrounds) {
				for (const foreground of ["fg", "fg-muted", "fg-faded", "link", "pred", "accent", "error", "success", "warn", "info", "private"]) contrast(foreground, background, 4.5);
				contrast("border-strong", background, 3);
			}
			for (const status of ["error", "success", "warn", "info"]) contrast(status, `bg-${status}-soft`, 4.5);
			contrast("pred", "pred-soft", 4.5);
			contrast("accent-fg", "accent", 4.5);
			contrast("accent-fg", "private", 4.5);
			contrast("info-fg", "info", 4.5);
		});
	});
});

describe("design-token cascade", () => {
	test("SHU_TOKENS owns the token declarations", () => {
		expect(SHU_TOKENS).toMatch(/--shu-bg:\s*#ffffff/);
		expect(SHU_TOKENS).toMatch(/--shu-bg:\s*#161616/);
		expect(SHU_TOKENS).toMatch(/:root\[data-theme="dark"\]/);
	});

	test("SHU_BASE is consumers only: it doesn't declare `--shu-…:`, which would block inheritance from a shadow root", () => {
		expect(SHU_BASE).not.toMatch(/--shu-[a-z0-9-]+:\s*#/);
		expect(SHU_BASE).toMatch(/var\(--shu-bg-/);
		expect(SHU_BASE).toMatch(/var\(--shu-fg/);
	});

	test("shuBaseStyles, the CSSResult components adopt into their shadow root, must NOT re-declare tokens. A `:host { --shu-bg: <default> }` rule inside a shadow tree dams the document-level theme cascade.", () => {
		const cssText = shuBaseStyles.cssText;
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
