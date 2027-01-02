/**
 * Cross-SHU design tokens + shared base styles.
 *
 * Every visible SHU component is required to express colour, spacing, sizing, and font through these CSS custom properties, without hard-coded colours or ad-hoc magic numbers. The tokens cascade from `:root` (the document), so:
 *   - light/dark themes flip with a single attribute / media query, never per-component edits
 *   - user-overridable scale (`--shu-scale`) multiplies all sizing without re-rendering
 *   - portrait/narrow breakpoints adjust spacing tokens, not individual rules
 *
 * Two-layer contract: the part that makes theming work across shadow DOM:
 *   1. TOKENS are declared ONCE, at the document level, via `installShuTokens()` → `<style>` in `document.head`. CSS custom properties inherit through every shadow boundary, so a `data-theme` flip on `<html>` reaches every component for free.
 *   2. Components NEVER re-declare tokens in their own shadow root. A `:host { --shu-bg: <default> }` rule inside a shadow tree overrides the inherited value on the host and dams the cascade: the component is then stranded on the default palette regardless of the document theme. Components consume only: `static styles = [shuBaseStyles, css\`…component layout with var(--shu-…)…\`]`. The shared `shuBaseStyles` CSSResult is one constructable stylesheet lit adopts by reference into every shadow root (parsed once, not per-component).
 *
 * The foreground set. Each token is a rank of emphasis, and each rank is legible: every one of these clears 4.5:1
 * against --shu-bg in BOTH themes, so choosing by MEANING can never choose an unreadable colour. Pick by what the text
 * IS, never by how light you want it to look:
 *   --shu-fg          the content itself
 *   --shu-fg-muted    supporting text read alongside the content (metadata, counts, captions)
 *   --shu-fg-faded    text that is structure rather than content (field names, separators, placeholders)
 * Anything below 4.5:1 is a BORDER token (--shu-border, --shu-border-strong), which draws lines, not text. A
 * divider drawn in a text colour and a label drawn in a border colour are the same mistake. `--shu-invert` is 1 in a dark
 * theme, from which the graph chooses the ramp its glow burns through.
 */

import type { TPageConcern } from "../../domains/concern-targets.js";
import { css, html, nothing, unsafeCSS, type CSSResult, type CSSResultGroup, type TemplateResult } from "lit";
import { ARRIVAL_CSS, GRAPH_MARK_CSS, RELATION_LINE, RELATION_NAME_CSS } from "./graph-marks.js";
import { MARKED_LINK_STYLES, SHU_LINK_CSS } from "./link-styles.js";
import { FONT_PX, FONT_STACK } from "../../domains/typography.js";
import { BADGE_STATE, type TBadgeState } from "@haibun/core/lib/domains/state-badge.js";
import type { TSymbol } from "@haibun/core/lib/domains/symbols.js";
import type { OfferedStep } from "../controllers/pane-access-controller.js";
import { stepControl } from "./step-control.js";
export { SHU_LINK_CSS };

/** The windows in which the columns wrap: a narrow one, and one taller than it is wide. */
export const WRAPPED_COLUMNS_QUERY = "(max-width: 600px), (orientation: portrait)";

/** The light theme's colours, which the page takes by default and where `data-theme="light"` chooses them. */
const LIGHT_PALETTE = `
		color-scheme: light;
		--shu-invert: 0;
		--shu-bg: #ffffff;
		--shu-bg-soft: #f7f2eb;
		--shu-bg-elevated: #e6dccf;
		--shu-bg-input: #efe7dc;
		--shu-bg-hover: rgba(92, 68, 40, 0.09);
		--shu-fg: #1a1510;
		--shu-fg-muted: #43392e;
		--shu-fg-faded: #483e33;
		--shu-border: #cdbfae;
		--shu-border-strong: #6b5e4f;
		--shu-accent: #2b4a1d;
		--shu-accent-fg: #ffffff;
		--shu-accent-soft: #dfe8d2;
		--shu-link: #17456a;
		--shu-pred: #652f0e;
		--shu-error: #a10f0f;
		--shu-bg-error-soft: #fdecec;
		--shu-success: #0a5c2a;
		--shu-bg-success-soft: #d8edd8;
		--shu-warn: #614500;
		--shu-bg-warn-soft: #fdf6e3;
		--shu-border-warn: #f0e0a0;
		--shu-info: #2c4a7c;
		--shu-bg-info-soft: #d8e1f0;
		--shu-border-info: #c8d0e0;
		--shu-confidential: #8f1414;
		--shu-shadow: rgba(72, 52, 28, 0.18);`;

/** The dark theme's colours, which the page takes where the OS prefers dark and where `data-theme="dark"` chooses them. */
const DARK_PALETTE = `
		color-scheme: dark;
		--shu-invert: 1;
		--shu-bg: #14110e;
		--shu-bg-soft: #1c1814;
		--shu-bg-elevated: #2b251e;
		--shu-bg-input: #312a23;
		--shu-bg-hover: rgba(255, 232, 200, 0.09);
		--shu-fg: #f5efe6;
		--shu-fg-muted: #d3c8b9;
		--shu-fg-faded: #cabfb0;
		--shu-border: #4b4237;
		--shu-border-strong: #a89a88;
		--shu-accent: #b4d197;
		--shu-accent-fg: #151b0f;
		--shu-accent-soft: #2c3823;
		--shu-link: #a9cdea;
		--shu-pred: #e9b98f;
		--shu-error: #ff9a92;
		--shu-bg-error-soft: #3a1f1f;
		--shu-success: #74dca0;
		--shu-bg-success-soft: #1f3a28;
		--shu-warn: #f0c25a;
		--shu-bg-warn-soft: #3a2f1a;
		--shu-border-warn: #6a521a;
		--shu-info: #9cc6ee;
		--shu-bg-info-soft: #1f2a3a;
		--shu-border-info: #3a4a6a;
		--shu-confidential: #ff9a92;
		--shu-shadow: rgba(0, 0, 0, 0.5);`;

/** Design tokens. Apply at `:host` on every shu component (and at `:root` on the page for context). Override via:
 *  - `<html data-theme="dark">` / `<shu-app data-theme="dark">` for explicit choice
 *  - `prefers-color-scheme: dark` for OS preference (falls through when the page doesn't make an explicit choice)
 *  - `<html style="--shu-scale: 1.25">` for a user-set zoom multiplier (every size derives from `--shu-scale`).
 *
 *  A collapsed column that shows a spine view takes `--shu-spine-w`, more than the rotated label's sliver. A scroll rail's
 *  track is drawn `--shu-rail-track-w` wide, narrower than the control's own press target. `--shu-fg-on-swatch` is the text
 *  drawn on a type-colour swatch or chip: the palette is light pastels, so it stays dark in both themes, the dark palette
 *  doesn't set it, and it is only for text whose own background is a swatch. The palettes state the colour scheme the browser
 *  paints its own parts in, a scrollbar, a number field's arrows, a date picker and a control's focus ring, so those follow the theme.
 */
const TAP_ACTIVE_CSS = "outline: 2px solid var(--shu-accent); outline-offset: -2px; background-color: color-mix(in oklch, var(--shu-accent) 10%, transparent); cursor: crosshair;";
/** The outline of each element the primed tap action takes, and of the one under the pointer. A shadow root adds the selectors of
 *  its host, `target` and `copy`. */
const tapCss = (target: string, copy: string): string =>
	`${target} [data-tap-target], ${copy} [data-tap-action="copy"] [data-copy]:not([data-copy=""]) { outline: 1px dashed var(--shu-accent); outline-offset: -2px; cursor: crosshair; } [data-tap-active] { ${TAP_ACTIVE_CSS} }`;

export const SHU_TOKENS = `
	:host, :root {
		--shu-scale: 1;
		--shu-space-1: calc(2px * var(--shu-scale));
		--shu-space-2: calc(4px * var(--shu-scale));
		--shu-space-3: calc(6px * var(--shu-scale));
		--shu-space-4: calc(8px * var(--shu-scale));
		--shu-space-5: calc(12px * var(--shu-scale));
		--shu-space-6: calc(16px * var(--shu-scale));
		--shu-font-xs: calc(${FONT_PX.xs}px * var(--shu-scale));
		--shu-font-sm: calc(${FONT_PX.sm}px * var(--shu-scale));
		--shu-font-md: calc(${FONT_PX.md}px * var(--shu-scale));
		--shu-font-lg: calc(${FONT_PX.lg}px * var(--shu-scale));
		--shu-radius: 3px;
		--shu-lift: 0 1px 2px var(--shu-shadow);
		--shu-lift-over: 0 8px 28px var(--shu-shadow);
		--shu-border-w: 1px;
		--shu-control-target: max(24px, calc(24px * var(--shu-scale)));
		--shu-icon-btn: var(--shu-control-target);
		--shu-row-h: calc(24px * var(--shu-scale));
		--shu-input-h: var(--shu-control-target);
		--shu-chip-name-width: 12em;
		--shu-chip-gap: var(--shu-space-2);
		--shu-chip-count-width: 6ch;
		--shu-list-max-h: calc(240px * var(--shu-scale));
		--shu-choices-max-w: 28ch;
		--shu-resize-w: 10px;
		--shu-scrollbar-w: 32px;
		--shu-spine-w: calc(44px * var(--shu-scale));
		--shu-rail-track-w: calc(14px * var(--shu-scale));
		--shu-reading-w: calc(760px * var(--shu-scale));
		--shu-reading-min-h: calc(240px * var(--shu-scale));
		--shu-body-min-h: calc(200px * var(--shu-scale));
		--shu-document-bg: #ffffff;
		--shu-fg-on-swatch: #1a1a1a;
		--shu-font-family: ${FONT_STACK.identifier};
		--shu-font-reading: ${FONT_STACK.reading};
${LIGHT_PALETTE}
	}

	@media (prefers-color-scheme: dark) {
		:host, :root {${DARK_PALETTE}
		}
	}

	:host([data-theme="dark"]), :root[data-theme="dark"] {${DARK_PALETTE}
	}

	:host([data-theme="light"]), :root[data-theme="light"] {${LIGHT_PALETTE}
	}

	@media ${WRAPPED_COLUMNS_QUERY} {
		:host, :root {
			--shu-space-1: calc(3px * var(--shu-scale));
			--shu-space-2: calc(5px * var(--shu-scale));
			--shu-space-3: calc(8px * var(--shu-scale));
			--shu-space-4: calc(10px * var(--shu-scale));
			--shu-icon-btn: calc(28px * var(--shu-scale));
			--shu-row-h: calc(32px * var(--shu-scale));
			--shu-input-h: calc(28px * var(--shu-scale));
			--shu-font-xs: calc(11px * var(--shu-scale));
			--shu-font-sm: calc(12px * var(--shu-scale));
			--shu-font-md: calc(14px * var(--shu-scale));
		}
	}

	@media (pointer: coarse) {
		:host, :root {
			--shu-control-target: max(44px, calc(44px * var(--shu-scale)));
			--shu-icon-btn: var(--shu-control-target);
			--shu-row-h: var(--shu-control-target);
			--shu-input-h: var(--shu-control-target);
		}
	}

	/* A word wider than its box breaks, so a long identifier doesn't make a pane or the page scroll sideways. */
	:root { overflow-wrap: break-word; }

	${tapCss("", "")}
`;

/** A JSON value as disclosures: what holds parts indents under its container, and a name reads before its value. The
 *  disclosure itself is the browser's, styled only with the indent that shows what contains what. A view that renders
 *  in light DOM, outside the base sheet, includes these rules itself. */
export const JSON_DISCLOSURE_CSS = `
	.json-disclosure { margin: 0 0 0 var(--shu-space-2); }
	.json-line { margin: 0 0 0 var(--shu-space-3); }
	.json-name { color: var(--shu-fg-faded); }
	.json-holds { color: var(--shu-fg-faded); font-size: 0.85em; }
	.json-value { white-space: pre-wrap; overflow-wrap: anywhere; }
	.json-said { margin-bottom: var(--shu-space-1); }
`;

export const SHU_DISCLOSURE_CSS = `
	.shu-disclosure { margin-block: var(--shu-space-2); }
	.shu-disclosure > summary { font-family: var(--shu-font-reading); font-size: var(--shu-font-sm); font-weight: 600; color: var(--shu-fg-muted); cursor: pointer; min-height: var(--shu-control-target); }
	.shu-disclosure > summary:has(.shu-disclosure-latest) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
	.shu-disclosure-latest { font-weight: normal; color: var(--shu-fg-faded); }
	.shu-disclosure-marker { display: list-item; list-style: disclosure-closed inside; }
	.shu-disclosure-marker[aria-expanded="true"] { list-style-type: disclosure-open; }
`;

/** A section a reader opens and closes: its name, the count of what it holds, a tally of their states, such as `3 proved, 1 unknown`, and
 *  the latest of what it holds in a few words, which its line cuts where it lacks the room. Sections of one `group` open one at a time. */
export const disclosure = (
	name: string | TemplateResult,
	inner: TemplateResult,
	open: boolean,
	options?: { count?: number; tally?: string; latest?: string; onToggle?: (open: boolean) => void; concern?: TPageConcern; group?: string },
): TemplateResult =>
	html`<details class="shu-disclosure" name=${options?.group ?? nothing} ?open=${open} data-concern=${options?.concern?.concern ?? nothing} data-concern-key=${options?.concern?.key ?? nothing} @toggle=${(
		event: Event,
	) => {
		const next = (event.currentTarget as HTMLDetailsElement).open;
		if (next !== open) options?.onToggle?.(next);
	}}>
		<summary>${name}${options?.count === undefined ? nothing : ` (${options.count})`}${options?.tally ? `: ${options.tally}` : nothing}${options?.latest === undefined ? nothing : html` <span class="shu-disclosure-latest" title=${options.latest}>${options.latest}</span>`}</summary>${inner}
	</details>`;

/** `list` holding `member` where `holds`, else without it, as a disclosure's owner keeps the keys of its open disclosures. */
export const listWith = <T>(list: readonly T[], member: T, holds: boolean): T[] => [...list.filter((held) => held !== member), ...(holds ? [member] : [])];

/** The width of a disclosure's marker, under whose middle the line of what stands beneath it runs. */
export const MARKER_W = "calc(var(--shu-font-md) * 1.5)";
/** The line that states that what is beside it stands beneath another thing, which is a relation of the two. A vertical line of a view states depth alone: a state has its mark and its word. */
export const DEPTH_LINE = RELATION_LINE;
/** The styles of what stands beneath another thing, where `selector` selects it: its line runs under the middle of that thing's marker, and each line over what is pointed at takes the accent, so they
 *  state the way there. */
export const depthCss = (selector: string): string => `
	${selector} { margin-left: calc(${MARKER_W} / 2 - var(--shu-border-w)); padding-left: calc(${MARKER_W} / 2); border-left: ${DEPTH_LINE}; }
	${selector}:is(:hover, :focus-within) { border-left-color: var(--shu-accent); }
`;
const BENEATH = "beneath";
export const DEPTH_CSS = depthCss(`.${BENEATH}`);
/** Returns `inner` as what stands beneath what precedes it, in a view that includes `DEPTH_CSS`. */
export const beneathTpl = (inner: TemplateResult): TemplateResult => html`<div class=${BENEATH}>${inner}</div>`;

/** A line of a record's parts, such as its task states or its links to the graph, each spaced from the next and on one baseline. */
export const SHU_ROW_LINE_CSS = ".row-line { display: flex; flex-wrap: wrap; gap: var(--shu-space-2); align-items: baseline; }";
export const SHU_ACCENT_CSS = "background: var(--shu-accent); color: var(--shu-accent-fg);";
export const SHU_SOFT_SELECTION_CSS = "background: var(--shu-accent-soft); border-color: var(--shu-accent);";
/** A row of named fields: each field has an edge of its own, which tells it from the next.
 *  A component that draws fields of its own, or of its host's, includes these styles and gives the row this class. */
export const FIELD_ROW_CLASS = "field-row";
export const shuFieldRowStyles: CSSResult = css`.field-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--shu-space-3) var(--shu-space-5); }`;
/** The condition of a container too narrow for a name column beside its content, under which a named row states its name above its content. */
export const SHU_NARROW_CONTAINER = "(max-width: 32em)";
/** The surface of a list that opens over the page, at the control that opens it (`placeAt`). */
export const SHU_POPOVER_CSS =
	"position: fixed; inset: auto; margin: 0; max-height: var(--shu-list-max-h); overflow: auto; background: var(--shu-bg); color: var(--shu-fg); border: none; border-radius: var(--shu-radius); box-shadow: var(--shu-lift-over);";
/** Text that stands on one line and ends with an ellipsis where it is wider than its element. */
export const SHU_TRUNCATE_CSS = "overflow: hidden; text-overflow: ellipsis; white-space: nowrap;";
export const SHU_METADATA_CSS = "font-size: var(--shu-font-sm); color: var(--shu-fg-muted);";
export const SHU_PANEL_HEADING_CSS = "margin: 0; font-size: var(--shu-font-md); color: var(--shu-fg-muted);";
export const SHU_SLOTTED_VIEW_CSS = "::slotted([data-external]) { display: block; height: 100%; }";
/** A column view as high as its pane, whose content beyond that height the pane scrolls. */
export const SHU_PANE_HEIGHT_CSS = "display: flex; flex-direction: column; height: 100%;";
export const SHU_VIEWPORT_CSS = `${SHU_PANE_HEIGHT_CSS} min-height: 0; overflow: hidden;`;
/** The parts of a view whose host is a viewport: a head at its own height, a body that fills the box, and details that take at most half of it.
 *  The body and the details scroll, so a view shorter than its content keeps each part inside its box. */
export const SHU_BOUNDED_PARTS_CSS = `.bounded-head { flex: 0 0 auto; }
.bounded-body { flex: 1 1 0; min-height: 0; overflow: auto; }
.bounded-details { flex: 0 1 auto; min-height: 0; max-height: 50%; overflow: auto; }`;
/** The custom property that holds the height of a graph's content in px, which the view that holds the graph sets. */
export const GRAPH_CONTENT_H = "--shu-graph-content-h";
/** The parts of a view as high as its pane that states text around a graph: each part of text at its own height, and the graph as high as its content and its
 *  controls, up to the room that is left and never lower than it can be read in. The pane scrolls a view whose parts are higher together, as on a phone. */
export const SHU_GRAPH_AMONG_TEXT_CSS = `.text-part { flex: 0 0 auto; }
.graph-part { --high: calc(12rem + var(${GRAPH_CONTENT_H}, 0) * 1px); flex: 0 1 var(--high); min-height: min(var(--high), 24rem); }`;
export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
export const SHU_REDUCED_MOTION_CSS = `@media ${REDUCED_MOTION_QUERY} {
	:host, *, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}`;

/** The colour token of each state a badge's pill and an entry's edge show. */
export const STATE_TOKEN: Record<TBadgeState, string> = {
	[BADGE_STATE.proved]: "--shu-success",
	[BADGE_STATE.refuted]: "--shu-error",
	[BADGE_STATE.unknown]: "--shu-info",
	[BADGE_STATE.contradiction]: "--shu-error",
	[BADGE_STATE.assumed]: "--shu-warn",
	[BADGE_STATE.stale]: "--shu-warn",
	[BADGE_STATE.revoked]: "--shu-error",
	[BADGE_STATE.modelDerived]: "--shu-info",
};

/** The soft background token of the colour token `token`, such as `--shu-bg-success-soft` of `--shu-success`. */
const softOf = (token: string): string => token.replace(/^--shu-/, "--shu-bg-") + "-soft";

/** A compact pill: a control that reads as a mark and a word beside the text it qualifies, such as a badge or a graph control. Its
 *  text stays selectable, so a reader copies the mark with its words. */
const CHIP_CSS =
	"min-height: auto; min-width: auto; padding: 0 var(--shu-space-2); border-radius: 999px; font-size: var(--shu-font-sm); line-height: 1.6; user-select: text; -webkit-user-select: text;";

/** The styles of a state badge: a pill tinted by its state's colour, and the control beside it a pill in the muted colours. */
export const STATE_BADGE_CSS = `
	.state-badge { display: inline-flex; align-items: baseline; gap: var(--shu-space-1); }
	.state-badge button.badge, .state-badge button.badge-discuss { ${CHIP_CSS} }
	.state-badge button.badge { font-weight: 600; }
	.state-badge button.badge-discuss { color: var(--shu-fg-muted); background: var(--shu-bg-elevated); border-color: var(--shu-border); }
	${Object.entries(STATE_TOKEN)
		.map(
			([state, token]) => `.state-badge button.badge[data-state="${state}"] { color: var(${token}); background: var(${softOf(token)}); border-color: var(${token}); }
	.state-badge button.text[data-state="${state}"] { color: var(${token}); }`,
		)
		.join("\n\t")}
`;

/** The size of a native control: the text of its surroundings, and the least width and height a pointer can press. */
const CONTROL_SIZE_CSS = "font: inherit; min-width: var(--shu-control-target); min-height: var(--shu-control-target);";

/** The fill of a control that is pressed or open, or that does what its form is for. */
const FILLED_CSS = `${SHU_ACCENT_CSS} border-color: var(--shu-accent);`;

/** The looks of a native button that `button` selects, which are all the looks a button of the page has. Without a class it is a tinted fill, whose edge shows only in the colours a reader's system forces. Its
 *  class names another look: `primary` is filled, for the action a form is for; `link` reads as a link, in the link colour its surroundings state; `text` reads as the text it
 *  holds, such as the title that opens and closes its pane; `pane-icon` is a square that holds a symbol; `pill` is a pill beside the text it qualifies. A button that is pressed, or that has open what it opens, is filled, apart from a link, which is bold where it is pressed or current, and a text. A shadow root's
 *  base sheet states them for every button, and a page rendered in the document states them for its own. A component places a button and states no look of its own. */
export const shuButtonCss = (button: string): string =>
	`${button} { ${CONTROL_SIZE_CSS} padding: 0 var(--shu-space-3); color: var(--shu-fg); background: var(--shu-control-fill, var(--shu-bg-elevated)); border: var(--shu-border-w) solid transparent; border-radius: var(--shu-radius); box-shadow: var(--shu-control-line, none); cursor: pointer; }
	${button}.pane-icon {
		width: var(--shu-icon-btn); height: var(--shu-icon-btn); padding: 0; margin: 0; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; vertical-align: middle;
		${SHU_METADATA_CSS} line-height: 1; background: transparent;
	}
	${button}.pill { ${CHIP_CSS} color: var(--shu-fg-muted); }
	${button}:hover:not(:disabled) { color: var(--shu-fg); background: var(--shu-bg-hover); }
	${button}:disabled { color: var(--shu-fg-faded); cursor: default; }
	${button}:is(.primary, [aria-pressed="true"], [aria-expanded="true"]):not(:disabled, .link, .text) { ${FILLED_CSS} }
	${button}:is(.primary, [aria-pressed="true"], [aria-expanded="true"]):hover:not(:disabled, .link, .text) { filter: brightness(1.1); }
	${button}:is(.link, .text) { padding: 0; text-align: start; user-select: text; background: none; border: none; }
	${button}.link:not(:disabled) { color: var(--shu-link); }
	${button}.text:not(:disabled) { color: inherit; }
	${button}:is(.link, .text):hover:not(:disabled) { background: none; text-decoration: underline; }
	${button}.link[aria-disabled="true"] { color: var(--shu-fg); cursor: default; text-decoration: none; }
	${button}.link:is([aria-pressed="true"], [aria-current="true"]) { font-weight: 600; }`;

/** The look of a control that takes a value, within `scope`: one line around one fill, which what holds the control states (`--shu-control-edge`, `--shu-control-fill`, `--shu-control-line`). */
export const shuEntryCss = (scope: string): string =>
	`${scope} :is(select, textarea, input:not([type="checkbox"], [type="radio"], [type="range"], [type="file"], [type="color"])) { padding: 0 var(--shu-space-2); color: var(--shu-fg); background-color: var(--shu-control-fill, var(--shu-bg)); border: var(--shu-border-w) solid var(--shu-control-edge, var(--shu-border-strong)); border-radius: var(--shu-radius); box-shadow: var(--shu-control-line, none); }`;

/** A choice of one value among a few (`segmentedGroup`): a row of joined buttons, of which that of the chosen value is filled. */
// C-DECISION: the base sheet states it, since any component can draw the group, and one that left the styles out drew each choice alike.
const SHU_SEGMENTED_CSS = `
	.segmented {
		display: inline-flex;
		background: var(--shu-control-fill, var(--shu-bg-elevated));
		border-radius: var(--shu-radius);
		overflow: hidden;
		box-shadow: var(--shu-control-line, none);
	}
	.segmented > button { color: var(--shu-fg-muted); background: transparent; border-radius: 0; box-shadow: none; font-size: var(--shu-font-sm); }
`;

/** Base reset + element defaults reused by every shu component. Tokens must be in scope (i.e. `${SHU_TOKENS}` precedes this in the template). */
export const SHU_BASE = `
	* { box-sizing: border-box; }
	[hidden], :host([hidden]) { display: none !important; }
	:host {
		display: block;
		font-family: var(--shu-font-reading);
		font-size: var(--shu-font-md);
		color: var(--shu-fg);
		line-height: 1.5;
	}
	input, select, textarea { ${CONTROL_SIZE_CSS} }
	${shuEntryCss("")}
	${shuButtonCss("button")}
	${SHU_SEGMENTED_CSS}
	input[type="checkbox"], input[type="radio"], ::slotted(input[type="checkbox"]), ::slotted(input[type="radio"]) {
		width: 1em; height: 1em; min-width: 1em; min-height: 1em;
	}
	label:has(> input[type="checkbox"]), label:has(> input[type="radio"]) {
		display: inline-flex; align-items: center; min-height: var(--shu-control-target);
	}
	${SHU_LINK_CSS}
	${GRAPH_MARK_CSS}
	${RELATION_NAME_CSS}
	${ARRIVAL_CSS}
	.col-link { color: var(--shu-link); cursor: pointer; }
	.col-link:hover, .pred-link:hover { text-decoration: underline; }
	.error { color: var(--shu-error); }
	.pred-link { font-size: var(--shu-font-sm); color: var(--shu-pred); font-family: var(--shu-font-reading); cursor: pointer; }
	${tapCss(":host([data-tap-target]),", ':host([data-tap-action="copy"]) [data-copy]:not([data-copy=""]),')}
	:host([data-tap-active]) { ${TAP_ACTIVE_CSS} }
	pre, code, kbd, samp { font-family: var(--shu-font-family); }
	code { background: var(--shu-bg-elevated); padding: 0 var(--shu-space-2); border-radius: var(--shu-radius); font-size: var(--shu-font-sm); color: var(--shu-fg); }
	/* A grid's track is as wide as its longest word, so a value breaks anywhere, which counts each letter as a word. */
	dl { display: grid; grid-template-columns: max-content 1fr; gap: var(--shu-space-1) var(--shu-space-3); margin: 0; }
	dt { color: var(--shu-pred); }
	dd { margin: 0; overflow-wrap: anywhere; }
	.empty { color: var(--shu-fg-faded); font-style: italic; font-size: var(--shu-font-sm); padding: var(--shu-space-3) 0; }
	.banner { padding: var(--shu-space-3) var(--shu-space-4); border-radius: var(--shu-radius); margin: var(--shu-space-2) 0; font-size: var(--shu-font-sm); display: flex; align-items: center; gap: var(--shu-space-4); }
	.banner.warn { background: var(--shu-bg-warn-soft); color: var(--shu-warn); border: var(--shu-border-w) solid var(--shu-border-warn); }
	.future-event { opacity: 0.4; }
	${JSON_DISCLOSURE_CSS}
	${SHU_DISCLOSURE_CSS}
	${STATE_BADGE_CSS}
	.time-current { background: var(--shu-accent-soft); border-left: calc(var(--shu-border-w) * 3) solid var(--shu-accent); }
	.tap-undo-group { display: inline-flex; align-items: center; gap: var(--shu-space-1); margin-left: auto; flex-shrink: 0; }
	${SHU_REDUCED_MOTION_CSS}
`;

/** The shared base sheet, with the sheet of the links a graph marks, as lit `CSSResult`s, for `static styles = [shuBaseStyles, css\`…\`]`. One object of each across all components → lit builds the constructable `CSSStyleSheet` once and adopts it by reference into every shadow root (one parse, N light adoptions). It only consumes tokens and doesn't declare them, so it never blocks the document-level theme cascade. String-injecting shadow roots (manual `innerHTML`, template `<style>`) use the `SHU_BASE` string form instead. */
export const shuBaseStyles: CSSResultGroup = [css`${unsafeCSS(SHU_BASE)}`, MARKED_LINK_STYLES];

/** What a control shows: its symbol, whose title states what a press does where `title` doesn't state more, with a word beside it where
 *  `label` states one, or a word alone, which its title describes. */
type TControlFace = { symbol: TSymbol; label?: string; title?: string } | { symbol?: undefined; label: string; title: string };

export function iconToggle(
	b: TControlFace & {
		concern?: TPageConcern;
		/** What names the control, where its title states more than its name. */
		name?: string;
		on?: boolean;
		expanded?: boolean;
		disabled?: boolean;
		pill?: boolean;
		/** The step a press calls. Where the page lacks its action, the control shows the lock and the action, and a press opens the pane's access. */
		offered?: OfferedStep;
		press: (event: MouseEvent) => void;
	},
): TemplateResult {
	const said = b.symbol === undefined ? b.title : (b.title ?? b.symbol.title);
	const name = b.name ?? said;
	// The lock takes the place of the symbol, so a row of toggles keeps its width.
	const face = [b.offered?.lacks === undefined ? b.symbol?.glyph : undefined, b.label].filter((part) => part !== undefined).join(" ");
	return html`<button type="button" class=${b.label === undefined ? "pane-icon" : b.pill === true ? "pill" : ""} data-concern=${b.concern?.concern ?? nothing} data-concern-key=${b.concern?.key ?? nothing} ?disabled=${b.disabled === true}
		${stepControl(b.offered, { title: said, name: b.label === undefined ? name : `${b.label}: ${name}` }, (event) => b.press(event as MouseEvent))}
		aria-pressed=${b.on === undefined ? nothing : b.on} aria-expanded=${b.expanded === undefined ? nothing : b.expanded}>
		${face}
	</button>`;
}

/** Inject the token sheet into `document.head` so detached overlays (combobox dropdowns, tooltips, modals rendered into document.body) and any plain page chrome can read the same `--shu-…` variables that shadow-DOM components inherit via :host. Idempotent, repeat calls are no-ops. The SPA boot calls this once before any component mounts. */
export function installShuTokens(): void {
	const ID = "shu-tokens-root";
	if (document.getElementById(ID)) return;
	const sheet = document.createElement("style");
	sheet.id = ID;
	sheet.textContent = SHU_TOKENS;
	document.head.appendChild(sheet);
}
