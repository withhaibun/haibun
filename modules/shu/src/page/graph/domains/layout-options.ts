/**
 * The options a reader chooses of how the graph is laid out and drawn, each stated once: its label, its values with what a reader reads of each,
 * its initial value, the page target of its control, whether a change lays the graph out again, and the ELK layout option it states. The view's
 * state schema, the settings, the scene's changes and the layout's input are read from the table, and its keys name the options everywhere. A mode
 * states which options it offers by their keys.
 */
import * as z from "zod";
import { SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { BORDER_LABELS, ISO_BORDERS } from "./borders.js";
import { EQUIRECTANGULAR, PROJECTION_LABELS } from "./projections.js";

/** How edges are routed between nodes across non-lane views. */
export const EDGE_STYLE = { auto: "auto", elbow: "elbow", curve: "curve", straight: "straight" } as const;
/** Relative spacing density applied across force and ELK layouts. */
export const LAYOUT_SPACING = { compact: "compact", normal: "normal", spacious: "spacious" } as const;
/** Which nodes move together when dragging a node (Shift toggles between individual and connected). */
export const DRAG_SCOPE = { component: "component", one: "one", hops1: "hops1", hops2: "hops2", group: "group" } as const;
/** Node alignment strategy for ELK layered (`td`, `lr`) layouts. */
export const LAYERED_PLACEMENT = { balanced: "balanced", compact: "compact", linear: "linear" } as const;
/** Flow direction for the ELK tree layout. */
export const TREE_DIRECTION = { DOWN: "DOWN", RIGHT: "RIGHT" } as const;
/** Ring compaction strategy for the ELK radial layout. */
export const RADIAL_COMPACTION = { wedge: "wedge", radial: "radial", none: "none" } as const;

/** What a layout multiplies its gaps by at each spacing. */
export const SPACING_SCALE = { [LAYOUT_SPACING.compact]: 0.65, [LAYOUT_SPACING.normal]: 1, [LAYOUT_SPACING.spacious]: 1.5 } as const;

type TOption<V extends string> = {
	readonly label: string;
	readonly values: Readonly<Record<V, string>>;
	readonly initial: NoInfer<V>;
	readonly concern: (typeof SHU_CONCERNS)[keyof typeof SHU_CONCERNS];
	/** Whether a change of the value lays the graph out again. */
	readonly relayout: boolean;
	/** The ELK layout option the value states, and what ELK calls each value. */
	readonly elk?: { readonly option: string; readonly values: Readonly<Record<NoInfer<V>, string>> };
};
const option = <V extends string>(spec: TOption<V>): TOption<V> => spec;

export const LAYOUT_OPTIONS = {
	borders: option({ label: "borders", values: BORDER_LABELS, initial: ISO_BORDERS, concern: SHU_CONCERNS["polymorphic-borders"], relayout: false }),
	projection: option({ label: "projection", values: PROJECTION_LABELS, initial: EQUIRECTANGULAR, concern: SHU_CONCERNS["polymorphic-projection"], relayout: true }),
	layeredPlacement: option({
		label: "placement",
		values: { [LAYERED_PLACEMENT.balanced]: "balanced", [LAYERED_PLACEMENT.compact]: "compact", [LAYERED_PLACEMENT.linear]: "linear" },
		initial: LAYERED_PLACEMENT.balanced,
		concern: SHU_CONCERNS["polymorphic-layered-placement"],
		relayout: true,
		elk: {
			option: "elk.layered.nodePlacement.strategy",
			values: { [LAYERED_PLACEMENT.balanced]: "BRANDES_KOEPF", [LAYERED_PLACEMENT.compact]: "NETWORK_SIMPLEX", [LAYERED_PLACEMENT.linear]: "LINEAR_SEGMENTS" },
		},
	}),
	treeDirection: option({
		label: "direction",
		values: { [TREE_DIRECTION.DOWN]: "top-down", [TREE_DIRECTION.RIGHT]: "left-right" },
		initial: TREE_DIRECTION.DOWN,
		concern: SHU_CONCERNS["polymorphic-tree-direction"],
		relayout: true,
		elk: { option: "elk.direction", values: TREE_DIRECTION },
	}),
	radialCompaction: option({
		label: "compaction",
		values: { [RADIAL_COMPACTION.wedge]: "wedge", [RADIAL_COMPACTION.radial]: "radial", [RADIAL_COMPACTION.none]: "none" },
		initial: RADIAL_COMPACTION.wedge,
		concern: SHU_CONCERNS["polymorphic-radial-compaction"],
		relayout: true,
		elk: {
			option: "elk.radial.compactionStrategy",
			values: { [RADIAL_COMPACTION.wedge]: "WEDGE_COMPACTION", [RADIAL_COMPACTION.radial]: "RADIAL_COMPACTION", [RADIAL_COMPACTION.none]: "NONE" },
		},
	}),
	edgeStyle: option({
		label: "edges",
		values: { [EDGE_STYLE.auto]: "auto", [EDGE_STYLE.elbow]: "elbow", [EDGE_STYLE.curve]: "curve", [EDGE_STYLE.straight]: "straight" },
		initial: EDGE_STYLE.auto,
		concern: SHU_CONCERNS["polymorphic-edge-style"],
		relayout: false,
	}),
	spacing: option({
		label: "spacing",
		values: { [LAYOUT_SPACING.compact]: "compact", [LAYOUT_SPACING.normal]: "normal", [LAYOUT_SPACING.spacious]: "spacious" },
		initial: LAYOUT_SPACING.normal,
		concern: SHU_CONCERNS["polymorphic-spacing"],
		relayout: true,
	}),
	dragScope: option({
		label: "drag",
		values: { [DRAG_SCOPE.component]: "connected", [DRAG_SCOPE.one]: "individual", [DRAG_SCOPE.hops1]: "1 hop", [DRAG_SCOPE.hops2]: "2 hops", [DRAG_SCOPE.group]: "group" },
		initial: DRAG_SCOPE.component,
		concern: SHU_CONCERNS["polymorphic-drag-scope"],
		relayout: false,
	}),
};

export type TLayoutOptionKey = keyof typeof LAYOUT_OPTIONS;
export const LAYOUT_OPTION_KEYS = Object.keys(LAYOUT_OPTIONS) as TLayoutOptionKey[];
/** The value of each option. */
export type TLayoutChoice = { [K in TLayoutOptionKey]: keyof (typeof LAYOUT_OPTIONS)[K]["values"] & string };
export type TEdgeStyle = TLayoutChoice["edgeStyle"];
export type TDragScope = TLayoutChoice["dragScope"];

/** The initial value of each option. */
export const initialLayoutChoice = (): TLayoutChoice => Object.fromEntries(LAYOUT_OPTION_KEYS.map((key) => [key, LAYOUT_OPTIONS[key].initial])) as TLayoutChoice;
/** The values `choice` states, without its other fields. */
export const layoutChoiceOf = (choice: TLayoutChoice): TLayoutChoice => Object.fromEntries(LAYOUT_OPTION_KEYS.map((key) => [key, choice[key]])) as TLayoutChoice;
/** The values a choice of `key` offers. */
export const choicesOf = <K extends TLayoutOptionKey>(key: K): [TLayoutChoice[K], ...TLayoutChoice[K][]] =>
	Object.keys(LAYOUT_OPTIONS[key].values) as [TLayoutChoice[K], ...TLayoutChoice[K][]];

/** The schema of each option's value, which a view's state holds. */
export const LAYOUT_CHOICE_SHAPE = Object.fromEntries(LAYOUT_OPTION_KEYS.map((key) => [key, z.enum(choicesOf(key))])) as unknown as {
	[K in TLayoutOptionKey]: z.ZodType<TLayoutChoice[K], TLayoutChoice[K]>;
};

/** The ELK layout options that the values of `choice` state, of the options `offered`. */
export function elkOptionsOf(offered: readonly TLayoutOptionKey[], choice: TLayoutChoice): Record<string, string> {
	return Object.fromEntries(
		offered.flatMap((key) => {
			const { elk } = LAYOUT_OPTIONS[key] as TOption<string>;
			const value = elk?.values[choice[key]];
			return elk === undefined || value === undefined ? [] : [[elk.option, value] as const];
		}),
	);
}
