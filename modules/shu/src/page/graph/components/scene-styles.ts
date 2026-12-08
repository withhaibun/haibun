/** The styles of the graph scene's light DOM: its overlays, the canvas, the reading and the library's buttons. The scene renders in the light DOM, which a shadow root's styles don't reach. */
import { html } from "lit";

/** The scene's `<style>` element. */
export const SCENE_STYLES = html`
	<style>
	shu-graph-scene { display: contents; }
	shu-graph-scene #polymorphic-info { position: absolute; bottom: var(--shu-space-5); left: var(--shu-space-5); z-index: 12; max-width: 70%; min-height: 20px; background: var(--shu-bg-elevated); padding: var(--shu-space-3) var(--shu-space-4); border-left: 3px solid var(--shu-accent); border-radius: var(--shu-radius); font-family: var(--shu-font-family); font-size: var(--shu-font-sm); color: var(--shu-fg); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	shu-graph-scene #polymorphic-info[hidden] { display: none; }
	shu-graph-scene #polymorphic-selection { position: absolute; bottom: var(--shu-space-5); right: calc(var(--shu-icon-btn) + 2 * var(--shu-space-3)); z-index: 12; max-width: 50%; background: var(--shu-bg-elevated); padding: var(--shu-space-2) var(--shu-space-3); border-right: 3px solid var(--shu-accent); border-radius: var(--shu-radius); font-family: var(--shu-font-family); font-size: var(--shu-font-sm); color: var(--shu-fg); }
	shu-graph-scene #polymorphic-selection[hidden] { display: none; }
	shu-graph-scene #polymorphic-compass { position: absolute; top: var(--shu-space-5); left: var(--shu-space-5); width: 72px; height: 72px; z-index: 9; pointer-events: none; opacity: 0.9; }
	shu-graph-scene #polymorphic-axis-legend { position: absolute; top: var(--shu-space-5); right: var(--shu-space-5); z-index: 10; pointer-events: none; background: var(--shu-bg-elevated); padding: var(--shu-space-2) var(--shu-space-4); border-right: 3px solid var(--shu-accent); border-radius: var(--shu-radius); font-family: var(--shu-font-family); font-size: var(--shu-font-sm); color: var(--shu-fg); }
	shu-graph-scene #polymorphic-axis-legend .axis-row { display: flex; gap: var(--shu-space-2); align-items: baseline; }
	shu-graph-scene #polymorphic-axis-legend .axis-key { color: var(--shu-fg-muted); min-width: 3.5em; }
	shu-graph-scene #polymorphic-canvas { position: absolute; inset: 0; overflow: hidden; }
	shu-graph-scene :is(.a-enter-vr, .a-enter-ar) { width: auto; right: var(--shu-space-3); bottom: var(--shu-space-3); }
	shu-graph-scene :is(.a-enter-vr-button, .a-enter-ar-button) { width: var(--shu-icon-btn); height: var(--shu-icon-btn); min-width: 0; min-height: 0; background-size: 80% 80%; border-radius: var(--shu-radius); }
	shu-graph-scene #polymorphic-canvas a-scene, shu-graph-scene #polymorphic-canvas canvas { position: absolute !important; inset: 0 !important; width: 100% !important; height: 100% !important; z-index: 0 !important; display: block; }
	shu-graph-scene #polymorphic-a11y { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
	shu-graph-scene #polymorphic-a11y button { user-select: text; background: none; border: 0; padding: 0; margin: 0; font: inherit; text-align: left; color: var(--shu-accent); text-decoration: underline; cursor: pointer; }
	shu-graph-scene #polymorphic-a11y button:hover, shu-graph-scene #polymorphic-a11y button:focus-visible { text-decoration-thickness: 2px; }
	shu-graph-scene #polymorphic-a11y button[aria-current="true"] { font-weight: 600; }
	shu-graph-scene #polymorphic-a11y:focus-within ol > li > button, shu-graph-scene #polymorphic-a11y[data-shown] ol > li > button { display: inline-block; max-width: 100%; vertical-align: bottom; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	shu-graph-scene #polymorphic-a11y ol { margin: 0; padding-left: 3em; }
	shu-graph-scene #polymorphic-a11y ul { margin: 0 0 var(--shu-space-1); padding-left: var(--shu-space-4); list-style: none; opacity: 0.85; }
	shu-graph-scene #polymorphic-a11y > div > ul { padding-left: 0; opacity: 1; }
	shu-graph-scene #polymorphic-a11y[data-shown] { user-select: text; }
	shu-graph-scene #polymorphic-a11y:focus-within, shu-graph-scene #polymorphic-a11y[data-shown] { width: auto; height: auto; clip-path: none; top: var(--shu-space-5); left: var(--shu-space-5); max-width: 70%; max-height: 80%; overflow: auto; z-index: 13; background: color-mix(in srgb, var(--shu-bg-elevated) 82%, transparent); backdrop-filter: blur(6px); padding: var(--shu-space-3) var(--shu-space-4); user-select: text; border-left: 3px solid var(--shu-accent); border-radius: var(--shu-radius); font-size: var(--shu-font-sm); color: var(--shu-fg); }
	</style>
`;
