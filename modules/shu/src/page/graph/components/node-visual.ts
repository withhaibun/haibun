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
import type { TScenePalette } from "./scene-theme.js";
import { makeTroikaChip, makeTroikaText, spriteVisual, type ChipThree } from "./troika-label.js";

/** What a node's visual reads of the scene: the palette, the glow's colour before the frame cycle reaches it, whether labels draw, whether a box's label is a header, and the call when a label's text has laid out. */
export type TNodeLook = { palette: TScenePalette; highlightColor: string; showLabel: boolean; headerLabel: boolean; laidOut: () => void };

/** Builds the visual of `mark`, labelled `chipLabel` where it is a chip. Every visual is built highlight-capable, and the focus pass glows the active node, so the highlight
 *  follows the selection without rebuilding an object. A drag-pin doesn't carry a highlight: a pin is a position the reader chose, and it persists across queries. */
export function nodeVisualOf(mark: NodeMark, chipLabel: string, three: ChipThree & ShapeThree, look: TNodeLook): NodeVisual {
	const { palette, highlightColor, showLabel, headerLabel, laidOut } = look;
	if (mark.kind === "chip" || mark.kind === "square")
		return makeTroikaChip(chipLabel, palette.surfaceOf(mark.color), three, {
			fontSize: chipTextHeight(mark),
			renderOrder: NODE_RENDER_ORDER,
			textColor: palette.chipText,
			borderColor: palette.nodeBorder,
			badge: palette.badge,
			highlightColor,
			avatar: typeAvatar(mark.type),
			showLabel,
			laidOut,
		});
	return spriteVisual(
		paintMarkScene(mark, {
			three,
			makeLabel: (text, h, color, anchor) => makeTroikaText(text, { fontSize: h, color, renderOrder: NODE_RENDER_ORDER, anchor, emphasis: false, laidOut }),
			textColor: palette.chipText, // on a chip: dark on a light type colour, or the foreground in monochrome
			sceneTextColor: palette.sceneText, // off a chip (box label): foreground on the scene background
			borderColor: palette.nodeBorder,
			surfaceOf: palette.surfaceOf,
			fontFamily: palette.fontFamily,
			renderOrder: NODE_RENDER_ORDER,
			showLabel,
			headerLabel,
		}),
		{ three, color: highlightColor, renderOrder: NODE_RENDER_ORDER - 1 },
	);
}
