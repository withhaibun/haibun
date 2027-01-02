/**
 * The shared view head both graph hosts render: one pattern, one look: ONE row of icons above the graph, in three
 * kinds. Actions act at once (fit, copy). State toggles hold a state and show it pressed (follow, prune, the 🧭
 * guide). Settings groups are exclusive disclosure: pressing one opens its row of controls under the head, pressing
 * another moves the row there, pressing the open one closes it, so the head stays one row and every option is one
 * press away. The glyphs are monochrome technical characters, never coloured emoji, so the row reads as instrument
 * controls rather than decoration.
 *
 * The hosts are light-DOM (their A-Frame scene resolves the camera through document), so the CSS is emitted per
 * host tag rather than shadow-scoped. The flex column rides an inner .view-root wrapper, not the host tag itself:
 * a mount may set the host's display inline (e.g. display:block), which would disable a tag-level flex.
 */
import { type TPageConcern } from "../../../domains/concern-targets.js";
import { html, type TemplateResult } from "lit";
import { iconToggle, shuButtonCss, shuRowSeparated } from "../../components/styles.js";
import { SETTINGS_GROUP, type TSettingsGroup } from "../../../domains/elements.js";
import { SHU_SYMBOLS } from "../../../domains/symbols.js";
import type { TSymbol } from "@haibun/core/lib/domains/symbols.js";
import type { OfferedStep } from "../../controllers/pane-access-controller.js";

/** The settings groups in row order. Each is a disclosure: its icon opens its controls row. */
export const SETTINGS_GROUPS: ReadonlyArray<{ group: TSettingsGroup; symbol: TSymbol }> = [
	// How the graph is laid out is one choice made of several: which way it is faced, what it reads as, how it gathers,
	// and what places depth. Split across three icons a reader set one and went looking for the next.
	{ group: SETTINGS_GROUP.layout, symbol: SHU_SYMBOLS.layout },
	{ group: SETTINGS_GROUP.filters, symbol: SHU_SYMBOLS.filters },
	{ group: SETTINGS_GROUP.scenes, symbol: SHU_SYMBOLS.scenes },
];
/** The group names alone, so a schema (or any other consumer) derives its values from this catalog rather than
 *  restating them. */
export const SETTINGS_GROUP_NAMES = SETTINGS_GROUPS.map((g) => g.group) as [TSettingsGroup, ...TSettingsGroup[]];

/** The head's rules for a host. A control that carries a word keeps the row's own button face, and its pressed state is the
 *  shared accent fill. A control whose face is a glyph is the shu icon button: the same square, hover and pressed fill as the
 *  pane's own minimize, maximize and settings controls, so an active control looks the same wherever it is. Every control on a
 *  settings row shares one centre line whatever its intrinsic height, and <shu-field> names them. The open group's controls
 *  take a row of their own under the head. */
export function viewHeadCss(host: string): string {
	return `
	${host} .view-root { display: flex; flex-flow: column; height: 100%; overflow: hidden; }
	${host} .view-head { flex: 0 0 auto; display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: var(--shu-space-2); font-size: var(--shu-font-sm); padding: var(--shu-space-2) var(--shu-space-3) 0; border-bottom: var(--shu-border-w) solid var(--shu-border); }
	${host} .view-controls { display: flex; flex-wrap: wrap; align-items: center; gap: var(--shu-space-2); color: var(--shu-fg); padding-bottom: var(--shu-space-1); }
	${host} :is(.view-controls, .settings-row) select { background: var(--shu-bg-soft); color: var(--shu-fg); border: var(--shu-border-w) solid var(--shu-border); border-radius: var(--shu-radius); font: inherit; font-size: var(--shu-font-sm); padding: var(--shu-space-1) var(--shu-space-3); cursor: pointer; }
	${shuButtonCss(`${host} :is(.view-controls, .settings-row) button`)}
	${host} :is(.view-controls, .settings-row) label { display: inline-flex; align-items: center; gap: var(--shu-space-1); }
	${host} .settings-row :is(input, shu-field) { vertical-align: middle; }
	${shuRowSeparated(`${host} .settings-row`)}
	${host} .settings-row { flex: 0 0 auto; display: flex; align-items: center; flex-wrap: wrap; gap: var(--shu-space-3); font-size: var(--shu-font-sm); color: var(--shu-fg); padding: var(--shu-space-2) var(--shu-space-3); border-bottom: var(--shu-border-w) solid var(--shu-border); background: var(--shu-bg-soft); }
	${host} .graph-area { position: relative; flex: 1 1 auto; min-height: 0; }
	${host} .graph-wait { position: absolute; inset: 0; z-index: 1; display: grid; place-items: center; container-type: size; }
`;
}

/** One head toggle: what it is called, how it shows, what pressing it means, and the step that turning it on calls, where it calls one. */
type TViewToggle = { concern: TPageConcern; symbol: TSymbol; label?: string; on: boolean; offered?: OfferedStep; onToggle: (on: boolean) => void };

/** The page target of each head-on aim's control. */
type TRotateIds = { xyConcern: TPageConcern; zConcern: TPageConcern; onRotate: (aim: "xy" | "z") => void };

/** The two head-on aims, wherever they are offered: on a host's head (the class browser) or inside the polymorphic view's
 *  orientation settings row. One definition, so the wording and the behaviour cannot drift between them. */
export function rotateControls(o: TRotateIds): TemplateResult {
	return html`${iconToggle({ concern: o.xyConcern, label: "xy", title: "rotate to face the layout plane", press: () => o.onRotate("xy") })}
		${iconToggle({ concern: o.zConcern, label: "z", title: "rotate to face the depth axis (time reads left to right)", press: () => o.onRotate("z") })}`;
}

/**
 * The one icon row. Every host gets the actions (⛶ fit, ⧉ copy: a graph never frames itself, and the copy source is
 * provided lazily so the graph serializes only when the person copies). A host with persisted layout choices
 * (the polymorphic view) also passes its state toggles and its settings groups; the class browser's layout is fixed, so it
 * passes `rotate` instead: its two head-on aims stay on its head, since it doesn't have an orientation row to hold them.
 *
 * Each host passes its own page targets: both hosts can be on the page at once, and one shared target would make a query ambiguous.
 */
export function viewActions(o: {
	fitConcern: TPageConcern;
	onFit: () => void;
	/** The head-on rotations on the head itself, for a host without an orientation settings group. */
	rotate?: TRotateIds;
	/** The stateful view toggles, in row order: each holds a state and shows it pressed. A glyph-only face reads as an
	 *  icon button; a face with a word keeps the row's button look. */
	toggles?: ReadonlyArray<TViewToggle>;
	/** The exclusive settings groups: at most one open; its controls row renders under the head (host-owned). */
	settings?: { openGroup: TSettingsGroup | null; concernFor: (group: TSettingsGroup) => TPageConcern; onGroup: (group: TSettingsGroup | null) => void };
}): TemplateResult {
	const s = o.settings;
	return html`${iconToggle({ concern: o.fitConcern, symbol: SHU_SYMBOLS.fit, label: SHU_SYMBOLS.fit.label, press: o.onFit })}
		${o.toggles === undefined ? "" : o.toggles.map((t) => iconToggle({ concern: t.concern, symbol: t.symbol, label: t.label, on: t.on, offered: t.on ? undefined : t.offered, press: () => t.onToggle(!t.on) }))}
		${
			s
				? SETTINGS_GROUPS.map(({ group, symbol }) =>
						iconToggle({ concern: s.concernFor(group), symbol, expanded: s.openGroup === group, press: () => s.onGroup(s.openGroup === group ? null : group) }),
					)
				: ""
		}
		${o.rotate ? rotateControls(o.rotate) : ""}`;
}
