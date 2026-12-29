/**
 * Global and per-layout-type configuration constants for the polymorphic graph view.
 * Kept import-free so both the browser scene and the layout worker can reference them.
 */

/** How edges are routed between nodes across non-lane views. */
export const EDGE_STYLE = { auto: "auto", elbow: "elbow", curve: "curve", straight: "straight" } as const;
export const EDGE_STYLES = [EDGE_STYLE.auto, EDGE_STYLE.elbow, EDGE_STYLE.curve, EDGE_STYLE.straight] as const;
export type TEdgeStyle = (typeof EDGE_STYLES)[number];
export const EDGE_STYLE_LABELS: Record<TEdgeStyle, string> = {
	[EDGE_STYLE.auto]: "auto",
	[EDGE_STYLE.elbow]: "elbow",
	[EDGE_STYLE.curve]: "curve",
	[EDGE_STYLE.straight]: "straight",
};

/** Relative spacing density applied across force and ELK layouts. */
export const LAYOUT_SPACING = { compact: "compact", normal: "normal", spacious: "spacious" } as const;
export const LAYOUT_SPACINGS = [LAYOUT_SPACING.compact, LAYOUT_SPACING.normal, LAYOUT_SPACING.spacious] as const;
export type TLayoutSpacing = (typeof LAYOUT_SPACINGS)[number];
export const LAYOUT_SPACING_LABELS: Record<TLayoutSpacing, string> = {
	[LAYOUT_SPACING.compact]: "compact",
	[LAYOUT_SPACING.normal]: "normal",
	[LAYOUT_SPACING.spacious]: "spacious",
};
export const SPACING_SCALE: Record<TLayoutSpacing, number> = { [LAYOUT_SPACING.compact]: 0.65, [LAYOUT_SPACING.normal]: 1, [LAYOUT_SPACING.spacious]: 1.5 };

/** Which nodes move together when dragging a node (Shift toggles between individual and connected). */
export const DRAG_SCOPE = { component: "component", one: "one", hops1: "hops1", hops2: "hops2", group: "group" } as const;
export const DRAG_SCOPES = [DRAG_SCOPE.component, DRAG_SCOPE.one, DRAG_SCOPE.hops1, DRAG_SCOPE.hops2, DRAG_SCOPE.group] as const;
export type TDragScope = (typeof DRAG_SCOPES)[number];
export const DRAG_SCOPE_LABELS: Record<TDragScope, string> = {
	[DRAG_SCOPE.component]: "connected",
	[DRAG_SCOPE.one]: "individual",
	[DRAG_SCOPE.hops1]: "1 hop",
	[DRAG_SCOPE.hops2]: "2 hops",
	[DRAG_SCOPE.group]: "group",
};

/** Node alignment strategy for ELK layered (`td`, `lr`) layouts. */
export const LAYERED_PLACEMENT = { balanced: "balanced", compact: "compact", linear: "linear" } as const;
export const LAYERED_PLACEMENTS = [LAYERED_PLACEMENT.balanced, LAYERED_PLACEMENT.compact, LAYERED_PLACEMENT.linear] as const;
export type TLayeredPlacement = (typeof LAYERED_PLACEMENTS)[number];
export const LAYERED_PLACEMENT_LABELS: Record<TLayeredPlacement, string> = {
	[LAYERED_PLACEMENT.balanced]: "balanced",
	[LAYERED_PLACEMENT.compact]: "compact",
	[LAYERED_PLACEMENT.linear]: "linear",
};
export const ELK_NODE_PLACEMENT: Record<TLayeredPlacement, "BRANDES_KOEPF" | "NETWORK_SIMPLEX" | "LINEAR_SEGMENTS"> = {
	[LAYERED_PLACEMENT.balanced]: "BRANDES_KOEPF",
	[LAYERED_PLACEMENT.compact]: "NETWORK_SIMPLEX",
	[LAYERED_PLACEMENT.linear]: "LINEAR_SEGMENTS",
};

/** Flow direction for the ELK tree layout. */
export const TREE_DIRECTION = { DOWN: "DOWN", RIGHT: "RIGHT" } as const;
export const TREE_DIRECTIONS = [TREE_DIRECTION.DOWN, TREE_DIRECTION.RIGHT] as const;
export type TTreeDirection = (typeof TREE_DIRECTIONS)[number];
export const TREE_DIRECTION_LABELS: Record<TTreeDirection, string> = { [TREE_DIRECTION.DOWN]: "top-down", [TREE_DIRECTION.RIGHT]: "left-right" };

/** Ring compaction strategy for the ELK radial layout. */
export const RADIAL_COMPACTION = { wedge: "wedge", radial: "radial", none: "none" } as const;
export const RADIAL_COMPACTIONS = [RADIAL_COMPACTION.wedge, RADIAL_COMPACTION.radial, RADIAL_COMPACTION.none] as const;
export type TRadialCompaction = (typeof RADIAL_COMPACTIONS)[number];
export const RADIAL_COMPACTION_LABELS: Record<TRadialCompaction, string> = {
	[RADIAL_COMPACTION.wedge]: "wedge",
	[RADIAL_COMPACTION.radial]: "radial",
	[RADIAL_COMPACTION.none]: "none",
};
export const ELK_RADIAL_COMPACTION: Record<TRadialCompaction, "WEDGE_COMPACTION" | "RADIAL_COMPACTION" | "NONE"> = {
	[RADIAL_COMPACTION.wedge]: "WEDGE_COMPACTION",
	[RADIAL_COMPACTION.radial]: "RADIAL_COMPACTION",
	[RADIAL_COMPACTION.none]: "NONE",
};
