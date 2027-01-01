/**
 * The figure of stages, as an SVG in a line of text: each stage a mark, and a line from each to those that waited for it, laid out as the page's layered graphs are. A mark's shape states
 * where its stage is, so colour isn't its only signal: a ring waits, a half-filled ring is under way, a disc is done and a cross failed. Nothing in it moves by itself. It changes as a stage does.
 */
import { html, nothing, svg, type SVGTemplateResult, type TemplateResult } from "lit";
import { itemAt, valueAt } from "@haibun/core/lib/domains/item-at.js";
import { layeredLayout } from "../graph/derivations/layered-layout.js";
import { stageSaid } from "../derivations/stages.js";
import { STAGE_STATUS, type TStage, type TStageStatus } from "../domains/stage.js";
import { roleOf } from "./accessible-attributes.js";

/** The size of a mark and the gaps between marks, in pixels: three stages that wait for one stand within two lines of text. */
const MARK = { r: 4, stroke: 1.5, layerGap: 8, siblingGap: 2 } as const;
const BOX = 2 * MARK.r + MARK.stroke;

/** What the ring of a mark holds, by its stage's status. */
const WITHIN: Readonly<Record<TStageStatus, SVGTemplateResult | typeof nothing>> = {
	[STAGE_STATUS.pending]: nothing,
	[STAGE_STATUS.running]: svg`<path class="fill" d="M0 ${-MARK.r} A${MARK.r} ${MARK.r} 0 0 0 0 ${MARK.r} Z"></path>`,
	[STAGE_STATUS.completed]: svg`<circle class="fill" r=${MARK.r}></circle>`,
	[STAGE_STATUS.failed]: svg`<path d="M-2.5 -2.5 L2.5 2.5 M-2.5 2.5 L2.5 -2.5"></path>`,
};

/** The colour token of a mark, by its stage's status. */
const TOKEN: Readonly<Record<TStageStatus, string>> = {
	[STAGE_STATUS.pending]: "--shu-fg-faded",
	[STAGE_STATUS.running]: "--shu-info",
	[STAGE_STATUS.completed]: "--shu-success",
	[STAGE_STATUS.failed]: "--shu-error",
};

/** The styles of the figure, for the view that draws it. */
export const STAGES_FIGURE_CSS = `
	.stages { display: inline-block; vertical-align: middle; overflow: visible; max-width: 100%; }
	.stages :is(circle, path, line) { fill: none; stroke: currentColor; stroke-width: ${MARK.stroke}; }
	.stages line { stroke: var(--shu-border-strong); }
	.stages .fill { fill: currentColor; }
	${Object.entries(TOKEN)
		.map(([status, token]) => `.stages [data-status="${status}"] { color: var(${token}); }`)
		.join("\n\t")}
`;

/** Returns the figure of `stages`, in the order they started. A stage waited for the latest earlier stage of each name it states, since a step may be called more than once. */
export function stagesFigureTpl(stages: readonly TStage[]): TemplateResult {
	const ids = stages.map((_, at) => String(at));
	const edges = stages.flatMap(({ after }, to) =>
		after.flatMap((awaited) => {
			const from = stages.map(({ what }) => what).lastIndexOf(awaited, to - 1);
			return to === 0 || from === -1 ? [] : [{ from: itemAt(ids, from), to: itemAt(ids, to) }];
		}),
	);
	const laid = layeredLayout({ nodes: ids.map((id) => ({ id, label: "" })), edges }, { node: () => ({ w: BOX, h: BOX }), layerGap: MARK.layerGap, siblingGap: MARK.siblingGap });
	const centre = (id: string) => {
		const { x, y } = valueAt(laid.nodes, id, "the laid out stages");
		return { x: x + BOX / 2, y: y + BOX / 2 };
	};
	const lines = edges.map(({ from, to }) => {
		const [a, b] = [centre(from), centre(to)];
		return svg`<line x1=${a.x + BOX / 2} y1=${a.y} x2=${b.x - BOX / 2} y2=${b.y}></line>`;
	});
	const marks = stages.map((stage, at) => {
		const { x, y } = centre(itemAt(ids, at));
		return svg`<g data-status=${stage.status} transform="translate(${x} ${y})"><title>${stageSaid(stage)}</title><circle r=${MARK.r}></circle>${WITHIN[stage.status]}</g>`;
	});
	return html`<svg class="stages" width=${laid.width} height=${laid.height} viewBox="0 0 ${laid.width} ${laid.height}" ${roleOf("img", stages.map(stageSaid).join(", "))}>${lines}${marks}</svg>`;
}
