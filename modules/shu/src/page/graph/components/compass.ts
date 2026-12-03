/** The scene's orbit compass, drawn on its small canvas from the camera's orientation. */
import { cameraBasis } from "../derivations/project.js";

/** The compass's colours: its axes, its time axis and its negative halves. */
export type TCompassColors = { fg: string; accent: string; dim: string };

/** The compass's world axes, each with its label, and whether it is drawn in the accent colour: time lies along z. */
const COMPASS_AXES = [
	{ axis: "x", label: "x", accent: false },
	{ axis: "y", label: "y", accent: false },
	{ axis: "z", label: "t", accent: true },
] as const;

/**
 * Wire orbit compass: projects the three world axes (x, y, t=time/z) through the live camera orientation
 * and draws them on the small upper-left canvas. Back-facing axes render as faint dashes; front-facing as
 * solid lines with dots. matrixWorld columns (col-major): right=[0,1,2], up=[4,5,6], back=[8,9,10].
 * Screen: sx = dot(axis, right), sy = -dot(axis, up) [Y flipped]; depth = -dot(axis, back).
 */
export function drawCompass(canvas: HTMLCanvasElement | null, m: Parameters<typeof cameraBasis>[0] | undefined, colors: TCompassColors): void {
	if (!canvas || !m || canvas.width === 0) return;
	const ctx = canvas.getContext("2d");
	if (!ctx) return;
	const dpr = window.devicePixelRatio;
	const W = canvas.width / dpr;
	const H = canvas.height / dpr;
	ctx.save();
	ctx.scale(dpr, dpr);
	ctx.clearRect(0, 0, W, H);
	const cx = W / 2;
	const cy = H / 2;
	const R = W * 0.28; // shorter axis length: room for labels within the canvas without a backdrop disc
	const { fg: fgColor, accent: accentColor, dim: dimColor } = colors;
	// Drop shadow makes lines and labels read on any scene colour without a filled background
	ctx.shadowColor = "rgba(0,0,0,0.75)";
	ctx.shadowBlur = 3;
	// Each world axis points on screen along its component on the camera's right and up, and toward the camera along its
	// component on the camera's back. The axes further back paint first, so the front ones read on top.
	const { right, up, back } = cameraBasis(m);
	const axes = COMPASS_AXES.map(({ axis, label, accent }) => ({ sx: right[axis], sy: -up[axis], depth: back[axis], label, color: accent ? accentColor : fgColor })).sort(
		(a, b) => a.depth - b.depth,
	);
	for (const ax of axes) {
		const toward = ax.depth > 0;
		// Negative half: short dashed tick in the dim colour
		ctx.globalAlpha = toward ? 0.3 : 0.6;
		ctx.beginPath();
		ctx.moveTo(cx, cy);
		ctx.lineTo(cx - ax.sx * R * 0.55, cy - ax.sy * R * 0.55);
		ctx.strokeStyle = dimColor;
		ctx.lineWidth = 0.75;
		ctx.setLineDash([2, 3]);
		ctx.stroke();
		ctx.setLineDash([]);
		// Positive direction
		ctx.globalAlpha = toward ? 1 : 0.4;
		ctx.beginPath();
		ctx.moveTo(cx, cy);
		ctx.lineTo(cx + ax.sx * R, cy + ax.sy * R);
		ctx.strokeStyle = ax.color;
		ctx.lineWidth = toward ? 1.5 : 0.75;
		ctx.stroke();
		// Tip dot
		ctx.beginPath();
		ctx.arc(cx + ax.sx * R, cy + ax.sy * R, toward ? 2.5 : 1.5, 0, Math.PI * 2);
		ctx.fillStyle = ax.color;
		ctx.fill();
		// Label just beyond the tip
		ctx.globalAlpha = toward ? 1 : 0.3;
		ctx.fillStyle = ax.color;
		ctx.font = "bold 11px monospace";
		ctx.textAlign = "center";
		ctx.textBaseline = "middle";
		ctx.fillText(ax.label, cx + ax.sx * (R + 11), cy + ax.sy * (R + 11));
	}
	ctx.restore();
}
