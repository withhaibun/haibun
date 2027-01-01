/** What the pointer states and picks of the graph's edges, in a real browser: what is drawn on top where it is, and nothing the picture doesn't draw there. */
import { beforeAll, beforeEach, expect, test } from "vitest";
import { VIEW } from "../domains/views.js";
import { DEFAULT_GLOBE_RADIUS } from "../derivations/globe-projection.js";
import { GRAPH_SCENE_EVENT } from "../domains/graph-types.js";
import { mountPolymorphicPage, quadsNamed, type TMountedPage, type TQuadFed } from "../../../test/polymorphic-page.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const [SELECTED, LINKED] = ["selected", Array.from({ length: 6 }, (_, i) => `linked-${i}`)] as const;
const QUADS: TQuadFed[] = [
	...quadsNamed([SELECTED, ...LINKED]),
	...LINKED.map(
		(object): TQuadFed => ({ subject: SELECTED, namedGraph: "Email", predicate: "inReplyTo", object, objectType: "Email", timestamp: 0, accessLevel: Access.confidential }),
	),
];
type TAt = { x: number; y: number };
type TIn = {
	scene: {
		pick: { pickAt(e: { clientX: number; clientY: number }): { node?: { id: string }; edge?: { predicate: string } } };
		hoverSubject: string | null;
		offscreenObjects: { pick(at: TAt, reach: string): { id: string } | undefined };
		currentLinks: Array<{ predicate: string; __curve?: { getPoint(u: number): TAt & { z: number } } }>;
		drawnLinks: Array<{ predicate: string }>;
	};
};
let mounted: TMountedPage;
beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	return () => mounted.close();
}, 90_000);
beforeEach(async () => {
	await mounted.page.mouse.move(1100, 5);
	await mounted.scene((scene, viewType) => scene.setConfig({ viewType }), VIEW.force);
	await mounted.scene((scene) => scene.setSelectedSubject(null));
	await mounted.feed(QUADS);
	await mounted.scene((scene) => scene.fitGraph());
	await mounted.atRest();
});
const info = (): Promise<string> =>
	mounted.page.evaluate(() => (document.querySelector("shu-polymorphic-graph-view #polymorphic-info:not([hidden])") as HTMLElement | null)?.textContent ?? "");
/** The pixels of a grid over the canvas where the pointer picks an edge, `over` an edge mark or on none. */
const edgePixels = (over: boolean): Promise<TAt[]> =>
	mounted.page.evaluate((over) => {
		const view = document.querySelector("shu-polymorphic-graph-view") as unknown as Element & TIn;
		const { left, top, width, height } = (view.querySelector("canvas") as HTMLCanvasElement).getBoundingClientRect();
		const found: TAt[] = [];
		for (let x = left + 4; x < left + width; x += 4)
			for (let y = top + 4; y < top + height; y += 4) {
				const { edge } = view.scene.pick.pickAt({ clientX: x, clientY: y });
				if (edge !== undefined && (view.scene.offscreenObjects.pick({ x, y }, "exact") !== undefined) === over) found.push({ x, y });
			}
		return found;
	}, over);

test("an edge under the pointer stays stated for as long as the pointer is on it, after a hover of a node ends", { timeout: 60_000 }, async () => {
	const [node, [edge]] = [await mounted.projection(LINKED[0] as string), await edgePixels(false)];
	await mounted.page.mouse.move(node.x + 3, node.y + 3);
	await expect.poll(info).toContain(LINKED[0]);
	await mounted.page.mouse.move(edge?.x ?? 0, edge?.y ?? 0);
	await expect.poll(info).toContain("inReplyTo");
	await mounted.page.waitForFunction(() => (document.querySelector("shu-polymorphic-graph-view") as unknown as TIn).scene.hoverSubject === null);
	expect(await info()).toContain("inReplyTo");
});

test("a node the pointer returns to from an edge is stated again", { timeout: 60_000 }, async () => {
	const [node, [edge]] = [await mounted.projection(LINKED[0] as string), await edgePixels(false)];
	await mounted.page.mouse.move(node.x + 3, node.y + 3);
	await expect.poll(info).toContain(LINKED[0]);
	await mounted.page.mouse.move(edge?.x ?? 0, edge?.y ?? 0);
	await expect.poll(info).toContain("inReplyTo");
	await mounted.page.mouse.move(node.x + 3, node.y + 3);
	await expect.poll(info).toContain(LINKED[0]);
});

test("a node under the pointer marks each link of the page to its record, and the marks go with the hover", { timeout: 60_000 }, async () => {
	const marked = (): Promise<string[]> =>
		mounted.page.evaluate(() =>
			[...document.querySelectorAll("shu-ref")].filter((ref) => getComputedStyle(ref.shadowRoot?.querySelector("a") as Element).outlineStyle === "solid").map(({ id }) => id),
		);
	await mounted.page.evaluate(
		(ids) => {
			for (const [i, id] of [...ids, ...ids].entries()) {
				const ref = Object.assign(document.createElement("shu-ref"), { id: `${id} ${i}`, kind: "entity", linkTarget: JSON.stringify({ persistedAs: "Email", id }), text: id });
				document.body.append(ref);
			}
		},
		LINKED.slice(0, 2),
	);
	await mounted.atRest();
	const node = await mounted.projection(LINKED[0] as string);
	await mounted.page.mouse.move(node.x + 3, node.y + 3);
	await expect.poll(marked).toEqual([`${LINKED[0]} 0`, `${LINKED[0]} 2`]);
	await mounted.page.mouse.move(1100, 5);
	await expect.poll(marked).toEqual([]);
});

test("a mark at the picture's edge is what the pointer states, over an edge's line drawn beneath it", { timeout: 90_000 }, async () => {
	await mounted.select(SELECTED);
	await mounted.page.evaluate(
		(id) => (document.querySelector("shu-polymorphic-graph-view") as unknown as { scene: { cameraCtl: { follow(id: string): void } } }).scene.cameraCtl.follow(id),
		SELECTED,
	);
	await mounted.atRest();
	await mounted.wheel(-4000);
	await mounted.atRest();
	const over = await edgePixels(true);
	expect(over.length, "a mark stands over the line that leads to its record").toBeGreaterThan(0);
	const at = over[Math.floor(over.length / 2)] as TAt;
	const chip = await mounted.page.evaluate(
		({ x, y }) => (document.querySelector("shu-polymorphic-graph-view") as unknown as TIn).scene.offscreenObjects.pick({ x, y }, "exact")?.id,
		at,
	);
	for (let visit = 0; visit < 2; visit++) {
		await mounted.page.mouse.move(at.x, at.y);
		await expect.poll(info).toContain(chip);
		expect(await info()).not.toContain("inReplyTo");
		await mounted.page.mouse.move(at.x + 300, at.y + 200);
	}
});

test("an edge the picture no longer draws isn't picked", { timeout: 60_000 }, async () => {
	const edge = (subject: string, predicate: string, object: string): TQuadFed => ({
		subject,
		namedGraph: "Email",
		predicate,
		object,
		objectType: "Agent",
		timestamp: 0,
		accessLevel: Access.confidential,
	});
	const named = quadsNamed(["mail", "ann", "bob"]);
	await mounted.feed([...named, edge("mail", "attributedTo", "ann"), edge("mail", "audience", "bob")]);
	await mounted.scene((scene, viewType) => scene.setConfig({ viewType }), VIEW.sequence);
	await mounted.atRest();
	const drawn = () =>
		mounted.page.evaluate(() => {
			type TV = TAt & { z: number };
			const view = document.querySelector("shu-polymorphic-graph-view") as unknown as Element & TIn;
			const { scene } = view;
			const { camera } = view.querySelector("a-scene") as Element & { camera: unknown };
			const THREE = (globalThis as unknown as { AFRAME: { THREE: { Vector3: new (x: number, y: number, z: number) => TV & { project(c: unknown): TV } } } }).AFRAME.THREE;
			const { left, top, width, height } = (view.querySelector("canvas") as HTMLCanvasElement).getBoundingClientRect();
			const picked = scene.currentLinks.flatMap(({ __curve }) =>
				__curve === undefined
					? []
					: [0.2, 0.35, 0.5, 0.65, 0.8].flatMap((u) => {
							const { x, y, z } = __curve.getPoint(u);
							const ndc = new THREE.Vector3(x, y, z).project(camera);
							return scene.pick.pickAt({ clientX: left + ((ndc.x + 1) / 2) * width, clientY: top + ((1 - ndc.y) / 2) * height }).edge?.predicate ?? [];
						}),
			);
			return { drawn: scene.drawnLinks.map((l) => l.predicate), picked: [...new Set(picked)] };
		});
	expect(await drawn(), "the message is drawn").toEqual({ drawn: ["audience"], picked: ["audience"] });
	await mounted.feed([...named, edge("mail", "attributedTo", "bob"), edge("mail", "attributedTo", "ann"), edge("mail", "audience", "bob")]);
	await mounted.atRest();
	expect(await drawn()).toEqual({ drawn: [], picked: [] });
});

test("an edge isn't picked where the globe is drawn over it", { timeout: 90_000 }, async () => {
	await mounted.scene((scene, viewType) => scene.setConfig({ viewType }), VIEW.globe);
	await mounted.atRest();
	const read = await mounted.page.evaluate((radius) => {
		type TV = { x: number; y: number; z: number };
		const view = document.querySelector("shu-polymorphic-graph-view") as unknown as Element & TIn & { scene: { placeEdge(l: unknown, start: TV, end: TV): void } };
		const { camera } = view.querySelector("a-scene") as Element & { camera: { matrixWorld: { elements: number[] }; updateMatrixWorld(force: boolean): void } };
		const THREE = (globalThis as unknown as { AFRAME: { THREE: { Vector3: new (x: number, y: number, z: number) => TV & { project(c: unknown): TV } } } }).AFRAME.THREE;
		const { left, top, width, height } = (view.querySelector("canvas") as HTMLCanvasElement).getBoundingClientRect();
		// Two places on the side of the globe that faces the camera, 90 degrees apart: the straight line between them runs through the globe.
		const [far, l] = [radius * Math.SQRT1_2, view.scene.currentLinks[0]];
		view.scene.placeEdge(l, { x: -far, y: 0, z: far }, { x: far, y: 0, z: far });
		camera.updateMatrixWorld(true);
		const from = camera.matrixWorld.elements.slice(12, 15) as [number, number, number];
		const [mid, ground] = [l?.__curve?.getPoint(0.4) ?? { x: Number.NaN, y: 0, z: 0 }, radius * 0.992];
		const to = [mid.x - from[0], mid.y - from[1], mid.z - from[2]] as const;
		const [a, b, c] = [to[0] ** 2 + to[1] ** 2 + to[2] ** 2, 2 * (from[0] * to[0] + from[1] * to[1] + from[2] * to[2]), from[0] ** 2 + from[1] ** 2 + from[2] ** 2 - ground ** 2];
		const groundAt = (-b - Math.sqrt(b * b - 4 * a * c)) / (2 * a); // the share of the way to the edge at which the ray meets the ground
		const ndc = new THREE.Vector3(mid.x, mid.y, mid.z).project(camera);
		const { edge } = view.scene.pick.pickAt({ clientX: left + ((ndc.x + 1) / 2) * width, clientY: top + ((1 - ndc.y) / 2) * height });
		return { groundAt, picked: edge !== undefined };
	}, DEFAULT_GLOBE_RADIUS);
	expect(read.groundAt, "the globe is nearer than the edge").toBeLessThan(1);
	expect(read.picked).toBe(false);
});

test("draws edges and places edge labels across force and all ELK views, and updates edge routes immediately when edgeStyle changes", { timeout: 90_000 }, async () => {
	await mounted.feed(QUADS);
	await mounted.scene((scene) => scene.setConfig({ edgeLabels: true, nodeLabels: true, edgeStyle: "auto" }));
	await mounted.atRest();
	for (const viewType of [VIEW.force, VIEW.td, VIEW.lr, VIEW.stress, VIEW.radial, VIEW.tree, VIEW.box]) {
		await mounted.scene((scene, view) => scene.setConfig({ viewType: view }), viewType);
		await mounted.atRest();
		const drawn = await mounted.page.evaluate(() => {
			type TL = { __edge?: { parts: unknown[] }; __curve?: { getLength(): number }; __label?: { opacity: number } };
			const { scene } = document.querySelector("shu-polymorphic-graph-view") as unknown as { scene: { drawnLinks: TL[] } };
			return scene.drawnLinks.map((l) => ({ parts: l.__edge?.parts.length ?? 0, len: l.__curve?.getLength() ?? 0, labelOpacity: l.__label?.opacity ?? 0 }));
		});
		expect(drawn.length, viewType).toBe(LINKED.length);
		for (const item of drawn) {
			expect(item.parts, `${viewType} edge parts`).toBeGreaterThanOrEqual(2);
			expect(item.len, `${viewType} curve length`).toBeGreaterThan(0);
			expect(item.labelOpacity, `${viewType} label opacity`).toBeGreaterThan(0);
		}
	}
	await mounted.scene((scene, view) => scene.setConfig({ viewType: view, edgeStyle: "elbow" }), VIEW.lr);
	await mounted.atRest();
	const partCounts = async () =>
		mounted.page.evaluate(() => {
			type TL = { __edge?: { parts: unknown[] } };
			const { scene } = document.querySelector("shu-polymorphic-graph-view") as unknown as { scene: { drawnLinks: TL[] } };
			return scene.drawnLinks.map((l) => l.__edge?.parts.length ?? 0);
		});
	const elbow = await partCounts();
	await mounted.scene((scene) => scene.setConfig({ edgeStyle: "straight" }));
	const straight = await partCounts();
	expect(elbow.every((n) => n >= 2)).toBe(true);
	expect(straight.every((n) => n === 2)).toBe(true);
});

test("a headset's laser states the edge it is on, and opens it with its trigger", { timeout: 60_000 }, async () => {
	await mounted.feed([...quadsNamed(["a", "b"]), { ...(QUADS.at(-1) as TQuadFed), subject: "a", object: "b" }]); // names so short that the middle of their edge lies clear of both
	await mounted.scene((scene) => scene.fitGraph());
	await mounted.atRest();
	// A-Frame hears a controller while the scene draws, and a scene at rest is paused.
	await mounted.page.evaluate(() =>
		(document.querySelector("shu-polymorphic-graph-view") as unknown as { scene: { markDirty(cause: string, frames: number): void } }).scene.markDirty("pointer", 100_000),
	);
	await mounted.page.waitForFunction(() => (document.querySelector("shu-polymorphic-graph-view a-scene") as Element & { isPlaying: boolean }).isPlaying);
	const chosen = await mounted.page.evaluate((event) => {
		type TV = TAt & { z: number };
		type TEntity = Element & {
			emit(name: string, detail?: unknown): void;
			object3D: { parent: { worldToLocal(at: TV): TV }; position: { copy(at: TV): void }; lookAt(at: TV): void; rotateY(by: number): void };
		};
		const view = document.querySelector("shu-polymorphic-graph-view") as unknown as Element & TIn;
		const { camera } = view.querySelector("a-scene") as Element & { camera: { getWorldPosition(into: TV): TV } };
		const THREE = (globalThis as unknown as { AFRAME: { THREE: { Vector3: new (x?: number, y?: number, z?: number) => TV } } }).AFRAME.THREE;
		const laser = view.querySelector("[laser-controls]") as TEntity;
		const heard: unknown[] = [];
		view.addEventListener(event, (e) => heard.push((e as CustomEvent<{ predicate: string }>).detail.predicate));
		laser.emit("controllerconnected", { name: "meta-touch-controls" });
		const { x, y, z } = view.scene.currentLinks[0]?.__curve?.getPoint(0.5) ?? { x: Number.NaN, y: 0, z: 0 };
		laser.object3D.position.copy(laser.object3D.parent.worldToLocal(camera.getWorldPosition(new THREE.Vector3())));
		laser.object3D.lookAt(new THREE.Vector3(x, y, z));
		laser.object3D.rotateY(Math.PI); // an object looks along +z, and a laser points along -z
		laser.emit("triggerdown");
		laser.emit("triggerup");
		return heard;
	}, GRAPH_SCENE_EVENT.EDGE_CHOSEN);
	expect(chosen).toEqual(["inReplyTo"]);
	const words = () => mounted.page.evaluate(() => document.querySelector("shu-polymorphic-graph-view [camera] a-text")?.getAttribute("value"));
	await expect.poll(words).toContain("inReplyTo");
});
