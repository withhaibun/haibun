/**
 * Real-browser layout of a lane view. A bar is as long as its duration, so a short one is narrower than its name; its label still reads
 * the first words of the name. Each thing the view draws takes room of its own: no bar with its label, chip or group heading lies over
 * another, whatever links the records state, a group's box holds what its members draw, and the axis legend stands clear of the drawing.
 */
import { beforeAll, expect, test } from "vitest";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { LABEL_ELLIPSIS, LABEL_MIN_WORDS } from "../derivations/label-cut.js";
import { VIEW } from "../domains/views.js";
import { mountPolymorphicPage, type TMountedPage, type TQuadFed, type TDrawnCorners } from "../../../test/polymorphic-page.js";

const [TASK, UNTIMED] = ["Email", "Person"];
// A record without a name is labelled by its id.
const [LONG, SHORT, NOBODY] = ["A task that spans the whole chart", "Write the plan row for the labels of short bars", "A record without a time in a group of its own"];
const quad = (subject: string, namedGraph: string, predicate: string, object: string): TQuadFed => ({
	subject,
	namedGraph,
	predicate,
	object,
	timestamp: 0,
	accessLevel: Access.confidential,
});
const task = (id: string, start: string, end: string): TQuadFed[] => [
	quad(id, TASK, LinkRelations.STARTED_AT_TIME.rel, start),
	quad(id, TASK, LinkRelations.ENDED_AT_TIME.rel, end),
];
// Enough records in each of two groups that a link between the first and the last of them pulls hard on both, were a lane not held.
const many = (group: string) => Array.from({ length: 8 }, (_, at) => `${group} task ${at + 1}, named at more length than its bar is wide`);
const [FIRST, SECOND] = [many("First"), many("Second")];
const linked = (subject: string, object: string): TQuadFed => ({ ...quad(subject, TASK, "references", object), objectType: TASK });
const QUADS = [
	...task(LONG, "2026-12-01T00:00:00.000Z", "2026-12-06T00:00:00.000Z"),
	...task(SHORT, "2026-12-01T00:00:00.000Z", "2026-12-01T00:01:00.000Z"),
	...[...FIRST, ...SECOND].flatMap((id, at) => task(id, `2026-12-0${1 + (at % 4)}T00:00:00.000Z`, `2026-12-0${1 + (at % 4)}T00:05:00.000Z`)),
	...[...FIRST, ...SECOND].flatMap((id) => [linked(id, LONG), linked(id, SHORT)]),
	linked(LONG, NOBODY),
	quad(NOBODY, UNTIMED, "name", NOBODY),
];

type TRect = { z: [number, number]; y: [number, number] };
type TNamed = TRect & { name: string };
type TDrawn = { drawn: string; marks: TNamed[]; titles: TNamed[]; groups: (TNamed & { members: string[] })[]; screen: Record<"scene" | "canvas" | "legend" | "compass", TRect> };

let mounted: TMountedPage;
let drawn: TDrawn;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.scene((scene, viewType) => scene.setConfig({ viewType, grouped: true, groupBy: "type" }), VIEW.gantt);
	// The records arrive in two reads, as a page of records and the next do: the second states records that start earlier than some of
	// the first, so the rows of those move.
	await mounted.feed(QUADS.filter((q) => !FIRST.includes(q.subject)));
	await mounted.feed(QUADS);
	// The camera holds once the scene has rested, its labels measured.
	await mounted.cameraHeld();
	drawn = await mounted.page.evaluate(
		({ short, view }) => {
			type TBox3 = { min: { y: number; z: number }; max: { y: number; z: number } };
			type TNode = { id: string; type: string; __visual: { object: { children: { text?: string; textRenderInfo?: unknown }[] } } };
			type TEnclosure = { box: unknown; label: { text: string; object: unknown } };
			type TScene = { nodeMap: Map<string, TNode>; enclosureCtl: { enclosures: Map<string, TEnclosure> } };
			const { THREE } = (globalThis as unknown as { AFRAME: { THREE: { Box3: new () => { setFromObject(o: unknown): TBox3 & { expandByPoint(p: unknown): unknown } } } } }).AFRAME;
			const { scene } = document.querySelector(view) as unknown as { scene: TScene };
			// What an object draws, measured by the library from the object and everything it holds.
			const covered = (object: unknown, corners: readonly unknown[] = []): TRect => {
				const box = new THREE.Box3().setFromObject(object);
				for (const corner of corners) box.expandByPoint(corner);
				const { min, max } = box;
				return { z: [min.z, max.z], y: [min.y, max.y] };
			};
			const onScreen = (selector: string): TRect => {
				const found = document.querySelector(`${view} ${selector}`);
				if (found === null) throw new Error(`the view doesn't show ${selector}`);
				const { left, right, top, bottom } = found.getBoundingClientRect();
				return { z: [left, right], y: [top, bottom] };
			};
			const nodes = [...scene.nodeMap.values()];
			const label = scene.nodeMap.get(short)?.__visual.object.children.find((child) => child.textRenderInfo !== undefined);
			const enclosures = [...scene.enclosureCtl.enclosures.entries()];
			return {
				drawn: label?.text ?? "",
				marks: nodes.map((n) => ({ name: n.id, ...covered(n.__visual.object, (globalThis as unknown as TDrawnCorners).drawnCorners(n.__visual)) })),
				titles: enclosures.map(([, { label: heading }]) => ({ name: heading.text, ...covered(heading.object) })),
				groups: enclosures.map(([key, { box }]) => ({ name: key, ...covered(box), members: nodes.filter((n) => n.type === key).map((n) => n.id) })),
				screen: {
					scene: onScreen("shu-graph-scene"),
					canvas: onScreen("#polymorphic-canvas"),
					legend: onScreen("#polymorphic-axis-legend"),
					compass: onScreen("#polymorphic-compass"),
				},
			};
		},
		{ short: SHORT, view: "shu-polymorphic-graph-view" },
	);
	return () => mounted.close();
}, 120_000);

test("a bar shorter than its name reads at least the name's first words", () => {
	const words = drawn.drawn.replace(LABEL_ELLIPSIS, "").split(" ").filter(Boolean);
	expect(SHORT.startsWith(words.join(" ")), `the label reads the name from its start: "${drawn.drawn}"`).toBe(true);
	expect(words.length, `the label "${drawn.drawn}"`).toBeGreaterThanOrEqual(LABEL_MIN_WORDS);
});

const overlaps = (a: TRect, b: TRect) => a.z[0] < b.z[1] && b.z[0] < a.z[1] && a.y[0] < b.y[1] && b.y[0] < a.y[1];
const holds = (outer: TRect, inner: TRect) => outer.z[0] <= inner.z[0] && inner.z[1] <= outer.z[1] && outer.y[0] <= inner.y[0] && inner.y[1] <= outer.y[1];
/** Each pair of `things` that lie over one another. */
const clashes = (things: readonly TNamed[]) => things.flatMap((a, at) => things.slice(at + 1).flatMap((b) => (overlaps(a, b) ? [`${a.name} over ${b.name}`] : [])));

test("no bar with its label, chip or heading lies over another", () => {
	expect(drawn.titles.map((t) => t.name).sort(), "both groups are headed").toEqual([TASK, UNTIMED].sort());
	expect(drawn.marks).toHaveLength(3 + FIRST.length + SECOND.length);
	expect(clashes([...drawn.marks, ...drawn.titles])).toEqual([]);
	expect(mounted.errors(), "page errors").toEqual([]);
});

test("a group's box holds what each of its members draws, its label included", () => {
	const marks = new Map(drawn.marks.map((mark) => [mark.name, mark]));
	const outside = drawn.groups.flatMap((group) => group.members.filter((id) => !holds(group, marks.get(id) as TNamed)).map((id) => `${id} outside ${group.name}`));
	expect(drawn.groups.flatMap((group) => group.members)).toHaveLength(drawn.marks.length);
	expect(outside).toEqual([]);
});

test("the axis legend stands inside the view, clear of the drawing and the compass", () => {
	const { scene, canvas, legend, compass } = drawn.screen;
	expect(holds(scene, legend), JSON.stringify({ scene, legend })).toBe(true);
	expect(overlaps(legend, canvas), JSON.stringify({ canvas, legend })).toBe(false);
	expect(overlaps(legend, compass) || overlaps(compass, canvas), JSON.stringify({ canvas, legend, compass })).toBe(false);
});
