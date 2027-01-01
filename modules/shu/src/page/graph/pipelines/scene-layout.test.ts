/**
 * Where the graph scene places a small mailbox in each view, through the scene's own layout parts and without a browser:
 * the force view spreads it on the plane and in depth, a stream lands beside what is placed without moving it, group boxes
 * are exclusive and packed in every layout, the lane views put every node on their plane, the layered views read as a ranked
 * flow, and each return to the force view spreads the graph again.
 */
import { describe, expect, it } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { SpineMode } from "../components/scene-mode.js";
import { CLASS_LABEL, PROPERTY_LABEL, Access } from "@haibun/core/lib/domains/resources.js";
import {
	settableVector,
	FORCE_LAYOUT,
	IN_FOLDER,
	MAILBOX,
	MESSAGE,
	PERSON,
	SceneLayout,
	folderQuads,
	mailboxQuads,
	messageQuads,
	type TLayoutOptions,
} from "../../../test/scene-layout.js";
import { PolymorphicCamera, type CameraDeps } from "../machines/camera.js";
import { framesGraph, screenShare, type TProjected } from "../../../test/screen-share.js";
import { FRAME, REFRAME, VIEW } from "../domains/views.js";
import { chipHalfHeight, chipText, collideRadius } from "../derivations/layout-forces.js";
import type { GroupBox } from "../derivations/grouping.js";
import { linkEndId, type XYZ } from "../domains/graph-types.js";

/** The least range, on x and on y, of a layout that spreads its nodes on both axes. */
const SPREAD = 10;
/** The least range of depth across which time spreads the nodes. */
const TIME_DEPTH = 1;
/** The most a grouping's boxes scatter: the area of their bounding box over their summed area. */
const PACKED = 8;
/** How far a placed node may move while a stream lands, on any axis together. */
const HELD = 2;
const MADE = new Date().toISOString();

const range = (values: number[]): number => (values.length ? Math.max(...values) - Math.min(...values) : 0);
/** The lesser of the ranges the nodes span on x and on y. */
const extentOf = (layout: SceneLayout): number => Math.min(range(layout.nodes.map((n) => n.x)), range(layout.nodes.map((n) => n.y)));
/** The range of depth across the nodes with a time. */
const timeDepthOf = (layout: SceneLayout): number => range(layout.nodes.filter((n) => n.__t !== undefined).map((n) => n.z));
const laidOut = async (options: Partial<TLayoutOptions>, { withPeople }: { withPeople: boolean }): Promise<SceneLayout> => {
	const layout = new SceneLayout({ ...FORCE_LAYOUT, ...options });
	await layout.feed(mailboxQuads(MADE, { withPeople }));
	return layout;
};

const overlap1D = (c1: number, s1: number, c2: number, s2: number): number => Math.max(0, Math.min(c1 + s1 / 2, c2 + s2 / 2) - Math.max(c1 - s1 / 2, c2 - s2 / 2));
/** The pairs of group boxes that overlap on the plane, each named by its two keys. */
const overlapping = (boxes: Map<string, GroupBox>): string[] => {
	const all = [...boxes];
	return all.flatMap(([a, p], i) =>
		all.slice(i + 1).flatMap(([b, q]) => (overlap1D(p.cx, p.sx, q.cx, q.sx) > 0 && overlap1D(p.cy, p.sy, q.cy, q.sy) > 0 ? [`${a} and ${b}`] : [])),
	);
};
/** The area of the boxes' bounding box over their summed area: 1 where they tile it, larger as they scatter. */
const packingOf = (boxes: Map<string, GroupBox>): number => {
	const all = [...boxes.values()];
	const width = Math.max(...all.map((b) => b.cx + b.sx / 2)) - Math.min(...all.map((b) => b.cx - b.sx / 2));
	const height = Math.max(...all.map((b) => b.cy + b.sy / 2)) - Math.min(...all.map((b) => b.cy - b.sy / 2));
	return (width * height) / all.reduce((sum, b) => sum + b.sx * b.sy, 0);
};

/** A camera that frames the nodes from the front, as the scene's first settle does, and projects a point as it draws it. */
function frontCamera(nodes: () => XYZ[]) {
	const target = settableVector(0, 0, 0);
	const position = settableVector(0, 0, 300);
	const camera = { fov: 80, aspect: 1, position, up: settableVector(0, 1, 0), updateProjectionMatrix: () => undefined };
	const deps = {
		camera: () => camera,
		controls: () => ({ target, object: { position }, update: () => undefined }),
		container: () => undefined,
		renderer: () => undefined,
		canvas: () => undefined,
		drawnPoints: nodes,
		hasNodes: () => nodes().length > 0,
		reframeMode: () => REFRAME.front,
		ganttExtent: () => null,
		sequenceExtent: () => null,
	} as unknown as CameraDeps;
	const tanV = Math.tan((camera.fov * Math.PI) / 360);
	const project = (p: XYZ): TProjected => {
		const depth = position.z - p.z;
		return { x: (p.x - position.x) / (depth * tanV * camera.aspect), y: (p.y - position.y) / (depth * tanV), z: depth > 0 ? 0 : 2 };
	};
	return { camera: new PolymorphicCamera(deps), project };
}

/** The nodes whose boxes are drawn over one another, in pairs. */
function overlappingNodes(layout: SceneLayout): string[] {
	const boxes = layout.nodes.map((n) => ({ n, w: collideRadius(n), h: chipHalfHeight(chipText(n.name, n.note)) }));
	return boxes.flatMap((a, i) =>
		boxes.slice(i + 1).flatMap((b) => (Math.abs(a.n.x - b.n.x) < a.w + b.w && Math.abs(a.n.y - b.n.y) < a.h + b.h ? [`${a.n.id} and ${b.n.id}`] : [])),
	);
}

describe("the force view of the mailbox", () => {
	it("spreads the nodes on x and on y, and places their dates across a range of depth", async () => {
		const layout = await laidOut({}, { withPeople: false });
		expect(extentOf(layout), "the lesser of the ranges on x and y").toBeGreaterThan(SPREAD);
		expect(timeDepthOf(layout), "the range of depth the dates span").toBeGreaterThan(TIME_DEPTH);
	});

	it("brings the most connected node in front of the least connected one under the connections basis, and spreads depth by time again under valid time", async () => {
		const layout = await laidOut({}, { withPeople: false });
		await layout.relayout({ zBasis: "connections" });
		const byDegree = layout.nodes.filter((n) => n.__degree !== undefined).sort((a, b) => (a.__degree as number) - (b.__degree as number));
		const [least, most] = [itemAt(byDegree, 0), itemAt(byDegree, byDegree.length - 1)];
		expect(most.__degree, "the graph holds nodes of more than one degree").toBeGreaterThan(least.__degree as number);
		expect(most.z, `${most.id} (${most.__degree} links) is in front of ${least.id} (${least.__degree})`).toBeLessThan(least.z);
		await layout.relayout({ zBasis: "valid" });
		expect(timeDepthOf(layout)).toBeGreaterThan(TIME_DEPTH);
	});

	it("lands an arriving message in the layout while the placed nodes hold still in depth as on the plane, so a camera that framed the graph still frames it", async () => {
		const layout = await laidOut({}, { withPeople: false });
		const { camera, project } = frontCamera(() => layout.nodes);
		camera.frame(FRAME.front);
		const before = new Map(layout.nodes.map((n) => [n.id, { x: n.x, y: n.y, z: n.z }]));
		const [arriving] = MAILBOX.arriving;
		await layout.feed([...mailboxQuads(MADE, { withPeople: false }), ...messageQuads(arriving, MADE)]);
		const landed = layout.nodes.find((n) => n.id === arriving.id);
		expect(landed, "the arriving message is drawn").toBeDefined();
		expect(Math.hypot(landed?.x ?? 0, landed?.y ?? 0), "placed in the layout, not left at the origin").toBeGreaterThan(1);
		for (const n of layout.nodes) {
			const was = before.get(n.id);
			if (was) expect(Math.hypot(n.x - was.x, n.y - was.y, n.z - was.z), `${n.id} held its place`).toBeLessThanOrEqual(HELD);
		}
		expect(framesGraph(screenShare(layout.nodes.map(project))), "the camera that framed the graph frames it after the arrival").toBe(true);
	});

	it("places its boxes again as a record arrives that comes before them, so it isn't drawn over one", async () => {
		const layout = await laidOut({ viewType: VIEW.treeLr }, { withPeople: false });
		const [first] = MAILBOX.arriving;
		const answers = (id: string) => ({
			accessLevel: Access.confidential,
			subject: id,
			namedGraph: MESSAGE,
			predicate: "inReplyTo",
			object: first.id,
			objectType: MESSAGE,
			timestamp: 0,
		});
		await layout.feed([...mailboxQuads(MADE, { withPeople: false }), ...messageQuads(first, MADE), answers("a@test.com"), answers("e@test.com")]);
		expect(overlappingNodes(layout)).toEqual([]);
	});

	it("places its boxes again once a note makes them larger, so none is drawn over another", async () => {
		const layout = await laidOut({ viewType: VIEW.treeLr }, { withPeople: false });
		const lines = Array.from({ length: 40 }, () => ({ drawn: "a line", whole: "a line" }));
		layout.nodeNotes = new Map(MAILBOX.messages.map(({ id, subject }) => [id, { title: subject, lines }]));
		await layout.feed(mailboxQuads(MADE, { withPeople: false }));
		expect(overlappingNodes(layout)).toEqual([]);
	});

	it("leaves the graph spread after the schema's terms are shown and put away again", async () => {
		const layout = await laidOut({}, { withPeople: false });
		const schema = [
			{ accessLevel: Access.confidential, subject: MESSAGE, namedGraph: CLASS_LABEL, predicate: "name", object: MESSAGE, timestamp: 0 },
			{ accessLevel: Access.confidential, subject: "generatedAtTime", namedGraph: PROPERTY_LABEL, predicate: "name", object: "generatedAtTime", timestamp: 0 },
			...MAILBOX.messages.map((m) => ({
				accessLevel: Access.confidential,
				subject: MESSAGE,
				namedGraph: CLASS_LABEL,
				predicate: "instance",
				object: m.id,
				objectType: MESSAGE,
				timestamp: 0,
			})),
		];
		await layout.feed([...mailboxQuads(MADE, { withPeople: false }), ...schema]);
		expect(
			layout.nodes.some((n) => n.type === CLASS_LABEL),
			"the schema's class is drawn",
		).toBe(true);
		await layout.feed(mailboxQuads(MADE, { withPeople: false }));
		expect(extentOf(layout)).toBeGreaterThan(SPREAD);
	});
});

describe("grouping the mailbox", () => {
	for (const viewType of [VIEW.force, VIEW.td, VIEW.lr, VIEW.spine]) {
		it(`draws an exclusive, packed box around each kind of node in the ${viewType} view`, async () => {
			const layout = await laidOut({}, { withPeople: true });
			await layout.relayout({ grouped: true, viewType });
			const boxes = layout.boxes();
			expect([...boxes.keys()].length, "a box for each kind").toBeGreaterThan(1);
			expect(overlapping(boxes), "the pairs of boxes that overlap").toEqual([]);
			expect(packingOf(boxes), "how far the boxes scatter").toBeLessThan(PACKED);
		});
	}

	it("lays a graph grouped before its first feed out on the plane, with its boxes, rather than at a point", async () => {
		const layout = await laidOut({ grouped: true }, { withPeople: true });
		expect(extentOf(layout)).toBeGreaterThan(SPREAD);
		expect(layout.boxes().size).toBeGreaterThan(0);
	});

	it("redraws distinct positions when switching among force, td, lr, stress, radial, both trees, and box while grouped", async () => {
		const layout = await laidOut({ grouped: true }, { withPeople: true });
		const snapshot = () =>
			layout.nodes
				.map((n) => `${n.id}:${Math.round(n.x)},${Math.round(n.y)}`)
				.sort()
				.join("|");
		const seen = new Map<string, string>();
		for (const viewType of [VIEW.force, VIEW.td, VIEW.lr, VIEW.stress, VIEW.radial, VIEW.tree, VIEW.treeLr, VIEW.box]) {
			await layout.relayout({ grouped: true, viewType });
			seen.set(viewType, snapshot());
		}
		expect(seen.get(VIEW.td)).not.toBe(seen.get(VIEW.lr));
		expect(seen.get(VIEW.td)).not.toBe(seen.get(VIEW.force));
		expect(seen.get(VIEW.lr)).not.toBe(seen.get(VIEW.force));
		expect(new Set(seen.values()).size, "distinct layouts across grouped view switches").toBeGreaterThanOrEqual(5);
	});
});

describe("the calendar's lanes", () => {
	/** The records the pipeline doesn't fix at the place their lane states, on the plane, as it feeds them to the graph library. */
	const unfixed = (layout: SceneLayout): string[] =>
		layout.pipeline.toGraphData(false).nodes.flatMap((n) => {
			const lane = layout.mode.placeOf(n.id);
			return lane === undefined || (n.fx === 0 && n.fy === lane.y) ? [] : [`${n.id} fixed at ${n.fx},${n.fy}, its lane ${lane.y}`];
		});

	it("fixes every record on its own lane, so a hold of the places through a change of the rows doesn't keep an old row", async () => {
		const layout = await laidOut({ viewType: VIEW.gantt }, { withPeople: true });
		await layout.feed([...mailboxQuads(MADE, { withPeople: true }), ...MAILBOX.arriving.flatMap((m) => messageQuads(m, MADE))]);
		expect(unfixed(layout)).toEqual([]);
	});

	it("places a record by the calendar, and not where a reader dropped it in another view", async () => {
		const layout = await laidOut({}, { withPeople: true });
		layout.userPins.set(itemAt(MAILBOX.messages, 0).id, { x: 500, y: 500 });
		await layout.relayout({ viewType: VIEW.gantt });
		expect(unfixed(layout)).toEqual([]);
	});
});

describe("the edges a grouping by folder draws as its boxes", () => {
	const filed = Object.values(MAILBOX.folders).flat().length;
	const filedIn = async (options: Partial<TLayoutOptions>): Promise<SceneLayout> => {
		const layout = new SceneLayout({ ...FORCE_LAYOUT, containerRels: [IN_FOLDER], groupBy: IN_FOLDER, ...options });
		await layout.feed([...mailboxQuads(MADE, { withPeople: false }), ...folderQuads(MADE)]);
		return layout;
	};
	const predicatesOf = (layout: SceneLayout): string[] => [...layout.pipeline.asGroups].map((l) => l.predicate);

	it("draws each message's edge to its folder as the folder's box in the grouped force view, and keeps it among the edges", async () => {
		const layout = await filedIn({ grouped: true });
		expect(predicatesOf(layout), "the edges the boxes draw").toEqual(Array(filed).fill(IN_FOLDER));
		expect(layout.links.filter((l) => l.predicate === IN_FOLDER).length, "the edges the graph holds").toBe(filed);
	});

	it("draws the same edges as the sections of the gantt view", async () => {
		const layout = await filedIn({ grouped: true, viewType: VIEW.gantt });
		expect(layout.ruler?.sections.length, "a section for each folder, and one for the folders, which are in none").toBe(Object.keys(MAILBOX.folders).length + 1);
		expect(predicatesOf(layout)).toEqual(Array(filed).fill(IN_FOLDER));
	});

	it("draws a box around each folder's bars in the gantt view, under the folder's heading, apart from the other folder's box", async () => {
		const layout = await filedIn({ grouped: true, viewType: VIEW.gantt });
		const boxes = layout.boxes();
		const folders = Object.keys(MAILBOX.folders);
		const folderBoxes = new Map([...boxes].filter(([key]) => folders.includes(key)));
		expect([...folderBoxes.keys()].sort(), "a box for each folder").toEqual([...folders].sort());
		expect(overlapping(folderBoxes), "the folder boxes that overlap").toEqual([]);
		for (const [folder, ids] of Object.entries(MAILBOX.folders)) {
			const box = boxes.get(folder);
			if (box === undefined) throw new Error(`the gantt view drew no box for ${folder}`);
			for (const n of layout.nodes.filter((m) => (ids as readonly string[]).includes(m.id))) {
				const half = (layout.mode.markOf(n).zExtent ?? 0) / 2;
				expect(Math.abs(n.y - box.cy) <= box.sy / 2 && n.z - half >= box.cz - box.sz / 2 && n.z + half <= box.cz + box.sz / 2, `${n.id}'s bar is inside ${folder}'s box`).toBe(
					true,
				);
			}
			const heading = layout.ruler?.sections.find((section) => section.title === folder);
			expect(heading?.y, `${folder}'s heading stands above its box`).toBeGreaterThanOrEqual(box.cy + box.sy / 2);
		}
	});

	it("draws every edge as a line where the view doesn't group by the folder", async () => {
		expect(predicatesOf(await filedIn({ grouped: false })), "ungrouped").toEqual([]);
		expect(predicatesOf(await filedIn({ grouped: true, groupBy: "type" })), "grouped by type").toEqual([]);
	});
});

describe("the spine view of the mailbox", () => {
	it("places every node on a balanced spine, keeps zBasis depth until flatten, preserves userPins, and switches back to force", async () => {
		const layout = await laidOut({}, { withPeople: false });
		await layout.relayout({ viewType: VIEW.spine });
		const spine = layout.mode instanceof SpineMode ? layout.mode.spineModel() : undefined;
		expect(spine, "spine view produces a spine model").toBeDefined();
		expect(spine?.trunkIds.length, "extracts a central spine").toBeGreaterThanOrEqual(2);
		expect(Math.max(...layout.nodes.map((n) => Math.abs(n.z))), "keeps compressed z depth when unflattened").toBeGreaterThan(0);

		await layout.relayout({ flatten: true });
		expect(
			layout.nodes.every((n) => n.z === 0),
			"flatten collapses z to 0",
		).toBe(true);

		const pinned = itemAt(MAILBOX.messages, 1).id;
		layout.userPins.set(pinned, { x: 180, y: -40 });
		await layout.relayout({ flatten: false });
		const moved = layout.nodes.find((n) => n.id === pinned);
		expect([moved?.x, moved?.y], "userPin outranks spine placement").toEqual([180, -40]);

		layout.userPins.clear();
		await layout.relayout({ viewType: VIEW.force });
		expect(extentOf(layout)).toBeGreaterThan(SPREAD);
	});
});

describe("the lane views of the mailbox", () => {
	it("draws every node of the sequence on its plane, where the sequence placed it, and spreads the graph again on the force view", async () => {
		const layout = await laidOut({}, { withPeople: true });
		await layout.relayout({ viewType: VIEW.sequence });
		const placement = layout.pipeline.intervals?.places;
		expect(placement, "the sequence places its nodes").toBeDefined();
		const offPlane = layout.nodes.filter((n) => {
			const p = placement?.get(n.id);
			return Math.abs(n.x) > 1 || (p !== undefined && (Math.abs(n.y - p.y) > 1 || Math.abs(n.z - p.z) > 1));
		});
		expect(offPlane.map((n) => n.id)).toEqual([]);
		await layout.relayout({ viewType: VIEW.force });
		expect(extentOf(layout)).toBeGreaterThan(SPREAD);
	});

	it("places each message on the gantt calendar, and spreads the graph again on the force view", async () => {
		const layout = await laidOut({}, { withPeople: true });
		await layout.relayout({ viewType: VIEW.gantt });
		expect(layout.mode.axisLegend(), "each message, its body and each person drawn is counted").toHaveProperty(
			"records.length",
			MAILBOX.messages.length * 2 + MAILBOX.people.length,
		);
		await layout.relayout({ viewType: VIEW.force });
		expect(extentOf(layout)).toBeGreaterThan(SPREAD);
	});
});

describe("the layered views of the mailbox", () => {
	for (const viewType of [VIEW.td, VIEW.lr]) {
		it(`reads the ${viewType} view as a ranked flow: each rank past the one before along the flow, spanning more than the depth time adds`, async () => {
			const layout = await laidOut({}, { withPeople: false });
			await layout.relayout({ viewType });
			const along = (p: { x: number; y: number }): number => (viewType === VIEW.td ? -p.y : p.x);
			const ranks = new Map<number, number[]>();
			for (const n of layout.nodes) {
				const target = layout.mode.placeOf(n.id);
				if (target === undefined) continue;
				const rank = Math.round(along({ x: target.x, y: target.y }));
				ranks.set(rank, [...(ranks.get(rank) ?? []), along(n)]);
			}
			const bands = [...ranks].sort(([a], [b]) => a - b).map(([, at]) => ({ mean: at.reduce((sum, v) => sum + v, 0) / at.length, least: Math.min(...at), most: Math.max(...at) }));
			expect(bands.length, "two or more ranks").toBeGreaterThanOrEqual(2);
			for (const [j, band] of bands.entries()) {
				if (j === 0) continue;
				const before = itemAt(bands, j - 1);
				expect(band.mean, `rank ${j} advances past rank ${j - 1}`).toBeGreaterThan(before.mean);
				expect(band.least, `rank ${j} starts past where rank ${j - 1} ends`).toBeGreaterThan(before.most);
			}
			expect(range(layout.nodes.map(along)), "the flow spans more than the depth time adds").toBeGreaterThanOrEqual(range(layout.nodes.map((n) => n.z)));
		});
	}
});

describe("the direction of a layout that states one", () => {
	it.each([
		[VIEW.td, ({ y }: { x: number; y: number }) => -y],
		[VIEW.lr, ({ x }: { x: number; y: number }) => x],
		[VIEW.tree, ({ y }: { x: number; y: number }) => -y],
		[VIEW.treeLr, ({ x }: { x: number; y: number }) => x],
	] as const)("%s reads from what came first: a message after the one it replies to, and its body after it", async (viewType, along) => {
		const layout = await laidOut({}, { withPeople: false });
		await layout.relayout({ viewType });
		const at = new Map(layout.nodes.map((n) => [n.id, along(n)]));
		const ends = (predicate: string) =>
			layout.links.filter((l) => l.predicate === predicate).map((l) => [at.get(linkEndId(l.source)) ?? Number.NaN, at.get(linkEndId(l.target)) ?? Number.NaN] as const);
		const [replies, bodies] = [ends("inReplyTo"), ends("hasBody")];
		expect(Math.min(replies.length, bodies.length)).toBeGreaterThan(0);
		expect(replies.filter(([reply, question]) => !(reply > question))).toEqual([]);
		expect(bodies.filter(([message, body]) => !(body > message))).toEqual([]);
	});
});

describe("what the mailbox's filters leave drawn", () => {
	it("drops the reference edges while a reader hides that property, keeping the replies, and draws them again when shown", async () => {
		const layout = await laidOut({}, { withPeople: false });
		const predicates = (): string[] => [...new Set(layout.links.map((l) => l.predicate))];
		expect(predicates()).toContain("references");
		await layout.relayout({ hiddenPredicates: ["references"] });
		expect(predicates()).not.toContain("references");
		expect(predicates()).toContain("inReplyTo");
		await layout.relayout({ hiddenPredicates: [] });
		expect(predicates()).toContain("references");
	});

	it("draws the people an edge doesn't touch until the prune is on, and draws them again when it is off", async () => {
		const layout = await laidOut({}, { withPeople: true });
		expect(layout.isolated(), "the people stand alone").toEqual(expect.arrayContaining(MAILBOX.people.map((p) => p.id)));
		await layout.feed(mailboxQuads(MADE, { withPeople: true }));
		layout.options = { ...layout.options, prune: true };
		await layout.feed(mailboxQuads(MADE, { withPeople: true }));
		expect(layout.isolated()).toEqual([]);
		expect(layout.nodes.some((n) => n.type === PERSON)).toBe(false);
		layout.options = { ...layout.options, prune: false };
		await layout.feed(mailboxQuads(MADE, { withPeople: true }));
		expect(layout.isolated().length).toBeGreaterThan(0);
	});
});

describe("a slice of the mailbox the time cursor leaves", () => {
	it("draws fewer nodes while the cursor hides the later records, and every node again, placed, once the cursor is cleared", async () => {
		const layout = await laidOut({}, { withPeople: false });
		const whole = mailboxQuads(MADE, { withPeople: false });
		const drawn = layout.nodes.length;
		const [kept] = MAILBOX.messages;
		await layout.feed(whole.filter((q) => q.subject === kept.id || q.subject === `body:${kept.id}`));
		expect(layout.nodes.length, "the cursor's slice").toBeLessThan(drawn);
		await layout.feed(whole);
		expect(layout.nodes.length, "every record again").toBe(drawn);
		expect(extentOf(layout)).toBeGreaterThan(SPREAD);
	});
});

describe("a node the reader dropped", () => {
	it("keeps the place it was dropped at through a repaint that brings an arriving message", async () => {
		const layout = await laidOut({}, { withPeople: false });
		const dropped = { id: itemAt(MAILBOX.messages, 2).id, x: 140, y: -60 };
		layout.userPins.set(dropped.id, { x: dropped.x, y: dropped.y });
		await layout.feed([...mailboxQuads(MADE, { withPeople: false }), ...messageQuads(itemAt(MAILBOX.arriving, 1), MADE)]);
		const node = layout.nodes.find((n) => n.id === dropped.id);
		expect(node?.fx, "still pinned").toBe(dropped.x);
		expect([node?.x, node?.y]).toEqual([dropped.x, dropped.y]);
	});

	it("comes back pinned where it was dropped in a layout that starts from the pins a reload restores", async () => {
		const dropped = { id: itemAt(MAILBOX.messages, 0).id, x: -90, y: 75 };
		const layout = new SceneLayout(FORCE_LAYOUT);
		layout.userPins.set(dropped.id, { x: dropped.x, y: dropped.y });
		await layout.feed(mailboxQuads(MADE, { withPeople: false }));
		const node = layout.nodes.find((n) => n.id === dropped.id);
		expect([node?.fx, node?.x, node?.y]).toEqual([dropped.x, dropped.x, dropped.y]);
	});
});
