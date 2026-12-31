/** The styles of the graph scene's light DOM: its overlays, the canvas, the reading and the library's buttons. The scene renders in the light DOM, which a shadow root's styles don't reach. The scene is a grid: the axis legend and the compass beside it take a row above the canvas, so the legend doesn't cover the drawing, and the reading, where it is shown, takes a column of its own beside them. */
import { EFFECT_MS } from "../domains/effects.js";
import { html } from "lit";
import { REDUCED_MOTION_QUERY } from "../../components/styles.js";

/** The scene's `<style>` element. */
export const SCENE_STYLES = html`
	<style>
	shu-graph-scene { position: absolute; inset: 0; display: grid; grid-template: auto minmax(0, 1fr) / auto minmax(0, 1fr); }
	shu-graph-scene #polymorphic-info { position: absolute; bottom: var(--shu-space-5); left: var(--shu-space-5); z-index: 12; max-width: 70%; min-height: 20px; background: var(--shu-bg-elevated); padding: var(--shu-space-3) var(--shu-space-4); border-left: 3px solid var(--shu-accent); border-radius: var(--shu-radius); font-family: var(--shu-font-family); font-size: var(--shu-font-sm); color: var(--shu-fg); overflow: hidden; white-space: pre-line; transition: opacity ${EFFECT_MS.light}ms, display ${EFFECT_MS.light}ms allow-discrete; @starting-style { opacity: 0; } }
	shu-graph-scene #polymorphic-info[hidden] { opacity: 0; }
	@media ${REDUCED_MOTION_QUERY} { shu-graph-scene #polymorphic-info { transition: none; } }
	shu-graph-scene #polymorphic-compass { position: absolute; top: var(--shu-space-5); left: var(--shu-space-5); width: 72px; height: 72px; z-index: 9; pointer-events: none; opacity: 0.9; }
	shu-graph-scene #polymorphic-audio { position: absolute; top: var(--shu-space-5); right: var(--shu-space-5); z-index: 9; height: 32px; max-width: 50%; }
	shu-graph-scene:has(#polymorphic-axis-legend) #polymorphic-audio { top: auto; bottom: calc(var(--shu-icon-btn) + var(--shu-space-5) * 2); }
	shu-graph-scene #polymorphic-axis-legend { grid-area: 1 / 2; display: flex; flex-wrap: wrap; align-self: center; justify-content: flex-end; gap: var(--shu-space-1) var(--shu-space-5); min-width: 0; user-select: text; background: var(--shu-bg-elevated); padding: var(--shu-space-2) var(--shu-space-4); border-right: 3px solid var(--shu-accent); font-family: var(--shu-font-family); font-size: var(--shu-font-sm); color: var(--shu-fg); }
	shu-graph-scene:has(#polymorphic-axis-legend) #polymorphic-compass { position: static; grid-area: 1 / 1; margin: var(--shu-space-2) var(--shu-space-3); }
	shu-graph-scene #polymorphic-axis-legend .axis-row { margin: 0; }
	shu-graph-scene #polymorphic-canvas { grid-area: 2 / 1 / -1 / -1; position: relative; min-height: 0; overflow: hidden; }
	shu-graph-scene :is(.a-enter-vr, .a-enter-ar) { width: auto; right: var(--shu-space-3); bottom: var(--shu-space-3); }
	shu-graph-scene :is(.a-enter-vr-button, .a-enter-ar-button) { width: var(--shu-icon-btn); height: var(--shu-icon-btn); min-width: 0; min-height: 0; background-size: 80% 80%; border-radius: var(--shu-radius); }
	shu-graph-scene #polymorphic-canvas > :has(> a-scene) { width: 100% !important; height: 100% !important; }
	shu-graph-scene #polymorphic-canvas a-scene, shu-graph-scene #polymorphic-canvas canvas { position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important; z-index: 0 !important; display: block; }
	shu-graph-scene { --shu-reading-width: min(36%, 34em); }
	shu-graph-scene #polymorphic-a11y { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
	shu-graph-scene #polymorphic-a11y button { user-select: text; background: none; border: 0; padding: 0; margin: 0; font: inherit; text-align: left; color: var(--shu-accent); cursor: pointer; }
	shu-graph-scene #polymorphic-a11y button:hover, shu-graph-scene #polymorphic-a11y button:focus-visible { text-decoration-thickness: 2px; }
	shu-graph-scene #polymorphic-a11y button[aria-current="true"] { font-weight: 600; }
	shu-graph-scene #polymorphic-a11y button[aria-disabled="true"] { color: var(--shu-fg); cursor: default; }
	shu-graph-scene #polymorphic-a11y button[aria-disabled="true"] .reading-label { text-decoration: none; }
	shu-graph-scene #polymorphic-a11y ol { margin: 0; padding-left: 3em; }
	shu-graph-scene #polymorphic-a11y ol > li { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--shu-space-1) var(--shu-space-3); padding: var(--shu-space-1) 0; }
	shu-graph-scene #polymorphic-a11y ol > li > button { display: inline-flex; align-items: baseline; gap: var(--shu-space-2); }
	shu-graph-scene #polymorphic-a11y .reading-label { text-decoration: underline; }
	shu-graph-scene #polymorphic-a11y:focus-within ol > li > button, shu-graph-scene #polymorphic-a11y[data-shown] ol > li > button { max-width: 100%; min-width: 0; }
	shu-graph-scene #polymorphic-a11y:focus-within .reading-label, shu-graph-scene #polymorphic-a11y[data-shown] .reading-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
	shu-graph-scene #polymorphic-a11y .reading-type { color: var(--shu-fg-muted); font-size: var(--shu-font-xs); text-decoration: none; white-space: nowrap; }
	shu-graph-scene #polymorphic-a11y .reading-effort { color: var(--shu-fg-muted); font-size: var(--shu-font-xs); text-decoration: none; white-space: nowrap; }
	shu-graph-scene #polymorphic-a11y .reading-states { display: inline-flex; flex-wrap: wrap; gap: var(--shu-space-1); flex: none; }
	shu-graph-scene #polymorphic-a11y .reading-state { display: inline-block; padding: 0 var(--shu-space-2); border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); color: var(--shu-fg-muted); font-size: var(--shu-font-xs); text-decoration: none; white-space: nowrap; }
	shu-graph-scene #polymorphic-a11y .reading-controls { display: inline-flex; flex-wrap: wrap; gap: var(--shu-space-2); }
	shu-graph-scene #polymorphic-a11y .reading-controls button { padding: var(--shu-space-1) var(--shu-space-2); border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); background: var(--shu-bg); color: var(--shu-fg); font-size: var(--shu-font-xs); }
	shu-graph-scene #polymorphic-a11y ul { margin: 0 0 var(--shu-space-1); padding-left: var(--shu-space-4); list-style: none; opacity: 0.85; flex-basis: 100%; min-width: 0; overflow-wrap: anywhere; }
	shu-graph-scene #polymorphic-a11y > div > ul { padding-left: 0; opacity: 1; }
	shu-graph-scene #polymorphic-a11y[data-shown] { user-select: text; }
	shu-graph-scene #polymorphic-a11y:focus-within:not([data-shown]) { width: auto; height: auto; clip-path: none; top: var(--shu-space-5); left: var(--shu-space-5); max-width: 70%; max-height: 80%; overflow: auto; z-index: 13; background: color-mix(in srgb, var(--shu-bg-elevated) 82%, transparent); backdrop-filter: blur(6px); padding: var(--shu-space-3) var(--shu-space-4); user-select: text; border-left: 3px solid var(--shu-accent); border-radius: var(--shu-radius); font-size: var(--shu-font-sm); color: var(--shu-fg); }
	shu-graph-scene #polymorphic-a11y[data-shown] { width: var(--shu-reading-width); height: auto; clip-path: none; top: 0; right: 0; bottom: 0; overflow: auto; z-index: 13; background: var(--shu-bg-elevated); padding: var(--shu-space-3) var(--shu-space-4); border-left: var(--shu-border-w) solid var(--shu-border); font-size: var(--shu-font-sm); color: var(--shu-fg); }
	shu-graph-scene:has(#polymorphic-a11y[data-shown]) { padding-right: var(--shu-reading-width); }
	</style>
`;
