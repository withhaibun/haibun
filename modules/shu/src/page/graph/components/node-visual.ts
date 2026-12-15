/**
 * The visual of a graph node: a mark the node's type presents, painted for the scene. A chip or a square token is an SDF glyph-atlas chip
 * (troika) with dark text on a solid background in the type's colour, whose labels share one atlas texture and one background geometry, so a node
 * doesn't take a canvas raster and a texture upload of its own. The gantt box and the ontology lozenge are painted, the box carrying its
 * troika label as a child. The scene's billboard frame job keeps every label facing the camera.
 */
import type { NodeMark } from "../domains/graph-scene.js";
import type { NodeVisual } from "../domains/graph-types.js";
import { chipTextHeight } from "../derivations/layout-forces.js";
import { typeAvatar } from "../derivations/type-avatar.js";
import { NODE_RENDER_ORDER } from "../controllers/focus-controller.js";
import { paintMarkScene, type ShapeThree } from "./node-shapes.js";
import { highlightRecolor, markColors, type TScenePalette } from "./scene-theme.js";
import { CHIP_ANCHOR, LANE_CHIP_ANCHOR, makeTroikaChip, makeTroikaText, spriteVisual, type ChipThree } from "./troika-label.js";

/** What a node's visual reads of the scene: the palette, the glow's colour before the frame cycle reaches it, whether labels draw, whether a box's label is a header, whether a bar is drawn flat, and the call when a label's text has laid out. */
export type TNodeLook = { palette: TScenePalette; highlightColor: string; showLabel: boolean; headerLabel: boolean; flat: boolean; laidOut: () => void };

/** Builds the visual of `mark`, labelled `chipLabel` where it is a chip. Every visual is built highlight-capable, and the focus pass glows the active node, so the highlight
 *  follows the selection without rebuilding an object. A drag-pin doesn't carry a highlight: a pin is a position the reader chose, and it persists across queries. */
export function nodeVisualOf(mark: NodeMark, chipLabel: string, three: ChipThree & ShapeThree, look: TNodeLook): NodeVisual {
	const { palette, highlightColor, showLabel, headerLabel, flat, laidOut } = look;
	if (mark.kind === "chip" || mark.kind === "square") {
		const colors = markColors(palette, mark.color);
		return makeTroikaChip(chipLabel, colors.fill, three, {
			fontSize: chipTextHeight(mark),
			renderOrder: NODE_RENDER_ORDER,
			textColor: colors.text,
			borderColor: colors.outline,
			badge: palette.badge,
			highlightColor,
			highlighted: palette.highlighted,
			avatar: typeAvatar(mark.type),
			showLabel,
			anchor: flat ? LANE_CHIP_ANCHOR : CHIP_ANCHOR,
			laidOut,
		});
	}
	const painted = paintMarkScene(mark, {
		three,
		makeLabel: (label) =>
			makeTroikaText(label.text, {
				fontSize: label.height,
				color: label.colors.text,
				renderOrder: label.renderOrder,
				anchor: label.anchor,
				emphasis: false,
				laidOut,
				fit: label.fit,
				halo: label.colors.fill,
			}),
		palette,
		renderOrder: NODE_RENDER_ORDER,
		showLabel,
		headerLabel,
		flat,
	});
	const recolor = highlightRecolor(painted.colors, palette.highlighted, painted.recolor);
	return spriteVisual(painted, { three, color: highlightColor, renderOrder: NODE_RENDER_ORDER - 1, recolor });
}
