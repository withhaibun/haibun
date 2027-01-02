/**
 * The area that holds a view's settings, and the line that stands in its place while it is closed. Every view draws its settings through these two, so settings have one look: an area has one surface and
 * a name, and its fields share lines, each a declaration whose value stands on a tile (`<shu-field>`). The closed line states what narrows the view and opens the settings, so a reader changes a setting where it is read.
 */
import { html, nothing, type TemplateResult } from "lit";
import type { TPageConcern } from "../../domains/concern-targets.js";
import { roleOf } from "./accessible-attributes.js";
import { joined } from "./joined.js";
import { SHU_METADATA_CSS } from "./styles.js";

/** The surface of an area of settings: one tint inside one shape, which no other part of a view has, so a reader sees where the settings begin and where they end. What it holds stands on it in the page's own colour. A component that is itself an area gives it to its host. */
export const SETTINGS_EDGE_CSS =
	"flex: 0 0 auto; box-sizing: border-box; margin: var(--shu-space-2); padding: var(--shu-space-4) var(--shu-space-5); background: var(--shu-bg-elevated); border: var(--shu-border-w) solid transparent; border-radius: var(--shu-radius); --shu-control-fill: var(--shu-bg);";

/** The styles of both, within `scope`, which a view that draws them includes. What an area counts stands at the end of its line. */
export const settingsAreaCss = (scope = ""): string => `
	${scope} .settings-area { ${SETTINGS_EDGE_CSS} display: flex; flex-wrap: wrap; align-items: center; gap: var(--shu-space-3) var(--shu-space-5); font-size: var(--shu-font-sm); }
	${scope} .settings-area > .count { margin-left: auto; color: var(--shu-fg-muted); }
	/* The fields of one type stand among the area's own, and each of several types takes a line that its name begins. */
	${scope} .settings-area .one-type { display: contents; }
	${scope} .settings-area .types { flex: 1 1 100%; gap: var(--shu-space-3) var(--shu-space-5); }
	${scope} .settings-area .type { display: inline-flex; align-items: center; font-weight: 600; }
	${scope} .settings-summary { ${SHU_METADATA_CSS} padding: var(--shu-space-1) var(--shu-space-3); overflow-wrap: anywhere; }
`;

/** Returns the area that holds `fields`, named `name`. */
export const settingsAreaTpl = (name: string, fields: unknown, concern?: TPageConcern): TemplateResult =>
	html`<div class="settings-area" ${roleOf("group", name)} data-concern=${concern?.concern ?? nothing}>${fields}</div>`;

/** Returns the line that states `parts`, or nothing where there is none. */
export const settingsSummaryTpl = (parts: ReadonlyArray<TemplateResult | string>, concern: TPageConcern): TemplateResult | typeof nothing =>
	parts.length === 0 ? nothing : html`<div class="settings-summary" data-concern=${concern.concern}>${joined(parts, " \u00B7 ")}</div>`;

/** Returns a part of that line that states `said`, which opens the settings through `open`. */
export const settingsLinkTpl = (said: string, concern: TPageConcern, open: () => void): TemplateResult =>
	html`<button type="button" class="link" data-concern=${concern.concern} data-concern-key=${concern.key ?? nothing} @click=${open}>${said}</button>`;
