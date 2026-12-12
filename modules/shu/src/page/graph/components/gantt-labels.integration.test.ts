/**
 * Real-browser labels of a lane view. A bar is as long as its duration, so a short one is narrower than its name; its label still reads
 * the first words of the name. A group's heading stands on a line of its own, whether its members have times or not.
 */
import { afterAll, beforeAll, expect, test } from "vitest";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { GANTT_BAR_H } from "../derivations/gantt-layout.js";
import { LABEL_ELLIPSIS, LABEL_MIN_WORDS } from "./troika-label.js";
import { VIEW } from "../domains/views.js";
import { mountPolymorphicPage, type TMountedPage, type TQuadFed } from "../../../test/polymorphic-page.js";

const [TASK, UNTIMED] = ["Email", "Person"];
// A record without a name is labelled by its id.
const [LONG, SHORT, NOBODY] = ["A task that spans the whole chart", "Write the plan row for the labels of short bars", "A record without a time in a group of its own"];
const quad = (subject: string, namedGraph: string, predicate: string, object: string): TQuadFed => ({
	subject,
	namedGraph,
	predicate,
	object,
	timestamp: 0,
	accessLevel: Access.private,
});
const task = (id: string, start: string, end: string): TQuadFed[] => [
	quad(id, TASK, LinkRelations.STARTED_AT_TIME.rel, start),
	quad(id, TASK, LinkRelations.ENDED_AT_TIME.rel, end),
];
const QUADS = [
	...task(LONG, "2026-12-01T00:00:00.000Z", "2026-12-06T00:00:00.000Z"),
	...task(SHORT, "2026-12-01T00:00:00.000Z", "2026-12-01T00:01:00.000Z"),
	quad(NOBODY, UNTIMED, "name", NOBODY),
];

type TRect = { z: [number, number]; y: [number, number] };
type TDrawn = { drawn: string; bars: (TRect & { id: string })[]; titles: (TRect & { title: string })[] };

let mounted: TMountedPage;
let drawn: TDrawn;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.scene((scene, viewType) => scene.setConfig({ viewType, grouped: true, groupBy: "type" }), VIEW.gantt);
	await mounted.feed(QUADS);
	// The camera holds once the scene has rested, its labels measured.
	await mounted.cameraHeld();
	drawn = await mounted.page.evaluate(
		({ short, barH }) => {
			type TText = { text: string; position: { z: number; y: number }; textRenderInfo?: { blockBounds: number[] } };
			type TNode = { id: string; y: number; z: number; __visual: { object: { children: TText[]; geometry?: { parameters?: { width: number } } } } };
			type TScene = { nodeMap: Map<string, TNode>; enclosureCtl: { enclosures: Map<string, { label: { text: string; object: TText } }> } };
			const { scene } = document.querySelector("shu-polymorphic-graph-view") as unknown as { scene: TScene };
			const rect = (z: number, y: number, [x0, y0, x1, y1]: number[]): TRect => ({ z: [z + (x0 ?? 0), z + (x1 ?? 0)], y: [y + (y0 ?? 0), y + (y1 ?? 0)] });
			const nodes = [...scene.nodeMap.values()];
			// A bar covers its length on the time axis and its height on its lane. A record without a time is a chip, which hangs from its point.
			const bars = nodes.map((n) => {
				const length = n.__visual.object.geometry?.parameters?.width;
				return { id: n.id, ...(length === undefined ? rect(n.z, n.y, [0, -barH / 2, 1, barH / 2]) : rect(n.z, n.y, [-length / 2, -barH / 2, length / 2, barH / 2])) };
			});
			const label = scene.nodeMap.get(short)?.__visual.object.children.find((child) => child.textRenderInfo !== undefined);
			const titles = [...scene.enclosureCtl.enclosures.values()].map(({ label: { text, object } }) => ({
				title: text,
				...rect(object.position.z, object.position.y, object.textRenderInfo?.blockBounds ?? []),
			}));
			return { drawn: label?.text ?? "", bars, titles };
		},
		{ short: SHORT, barH: GANTT_BAR_H },
	);
}, 120_000);

afterAll(() => mounted?.close());

test("a bar shorter than its name reads at least the name's first words", () => {
	const words = drawn.drawn.replace(LABEL_ELLIPSIS, "").split(" ").filter(Boolean);
	expect(SHORT.startsWith(words.join(" ")), `the label reads the name from its start: "${drawn.drawn}"`).toBe(true);
	expect(words.length, `the label "${drawn.drawn}"`).toBeGreaterThanOrEqual(LABEL_MIN_WORDS);
});

test("no heading lies over a node, of a group whose members have times or of one whose members don't", () => {
	const overlaps = (a: [number, number], b: [number, number]) => a[0] < b[1] && b[0] < a[1];
	const over = drawn.titles.flatMap((t) => drawn.bars.filter((bar) => overlaps(t.z, bar.z) && overlaps(t.y, bar.y)).map((bar) => `${t.title} over ${bar.id}`));
	expect(drawn.titles.map((t) => t.title).sort(), "both groups are headed").toEqual([TASK, UNTIMED].sort());
	expect(over).toEqual([]);
	expect(mounted.errors(), "page errors").toEqual([]);
});
