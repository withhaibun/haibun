/**
 * A change of the graph's view in a real browser, with the layout's worker held for some frames: until each record has its place, the page shows the view before the change whole, and then the
 * records, the world of a map and the camera set out in one frame. A placement takes as long as the graph is large and the host is busy, so nothing of the picture may take it to be quick.
 */
import { beforeAll, beforeEach, expect, test } from "vitest";
import { EQUAL_EARTH, EQUIRECTANGULAR } from "../domains/projections.js";
import type { GraphSceneConfig } from "../domains/scene-model.js";
import { VIEW } from "../domains/views.js";
import { LOCATION_QUADS, mountPolymorphicPage, type TMountedPage } from "../../../test/polymorphic-page.js";

/** How many frames a placement waits for. A glide takes more, so a second change is chosen while the first glides or is placed. */
const HELD_FRAMES = 20;
/** The first steps of a glide move a part by less than a picture states, and the library moves a mark in the frame after its record. */
const FIRST_STEPS = 3;
/** Frames of more than the 500 ms that data waits for the next before it is drawn. */
const DATA_WAIT_FRAMES = 60;
const VIEW_TAG = "shu-polymorphic-graph-view";
/** The parts of the picture, each as a text that differs where it is drawn another way. */
type TPicture = { records: string; world: string; camera: string };
/** What the page drew: a picture for each frame, those of them drawn while a placement waited, and the frames in which a placement ended its wait. */
type TWatched = { frames: { picture: TPicture; waits: boolean }[]; watching: boolean };
type TWatchingPage = { watched: TWatched };

let mounted: TMountedPage;

/** In the page: holds each placement for `held` frames, and keeps the picture of each frame while it is watched. */
const watchesPictures = ({ held, view }: { held: number; view: string }): void => {
	type TObject = {
		type: string;
		matrixWorld: { elements: number[] };
		geometry?: { attributes?: { position?: { array: ArrayLike<number>; count: number } } };
		isInstancedMesh?: boolean;
		visible: boolean;
	};
	type TScene = Element & { object3D: { traverseVisible(each: (o: TObject) => void): void }; camera: { matrixWorld: { elements: number[] } } };
	const { scene } = document.querySelector(view) as unknown as { scene: { nodeMap: Map<string, { __visual?: { object: { position: { x: number; y: number; z: number } } } }> } };
	const aframe = document.querySelector(`${view} a-scene`) as TScene;
	const watched: TWatched = Object.assign(globalThis as unknown as TWatchingPage, { watched: { frames: [], watching: false } }).watched;
	const rounded = (numbers: ArrayLike<number>): string =>
		Array.from(numbers, (n) => n.toFixed(3))
			.join(" ")
			.replaceAll("-0.000", "0.000");
	/** The least number of points of a sheet that holds the whole world: the ground, the water, the coasts and the borders. */
	const WORLD_POINTS = 500;
	const picture = (): TPicture => {
		const world: string[] = [];
		aframe.object3D.traverseVisible((o) => {
			const position = o.geometry?.attributes?.position;
			if (position === undefined || o.isInstancedMesh || position.count < WORLD_POINTS) return;
			world.push(rounded(Array.from({ length: 60 }, (_, i) => position.array[Math.floor((i * position.array.length) / 60)] ?? 0)), rounded(o.matrixWorld.elements));
		});
		const records = [...scene.nodeMap.values()].map(({ __visual }) =>
			__visual === undefined ? "" : rounded(Object.values(__visual.object.position).filter((n) => typeof n === "number")),
		);
		return { records: records.join("; "), world: world.join("; "), camera: rounded(aframe.camera.matrixWorld.elements) };
	};
	let waiting = 0;
	const post = Worker.prototype.postMessage;
	Worker.prototype.postMessage = function (this: Worker, data: { input?: { at?: unknown } }, ...rest: unknown[]) {
		if (!ArrayBuffer.isView(data.input?.at)) return void Reflect.apply(post, this, [data, ...rest]);
		waiting++;
		const after = (frames: number): void => {
			if (frames > 0) return void requestAnimationFrame(() => after(frames - 1));
			waiting--;
			Reflect.apply(post, this, [data, ...rest]);
		};
		after(held);
	};
	const frame = (): void => {
		if (watched.watching) watched.frames.push({ picture: picture(), waits: waiting > 0 });
		requestAnimationFrame(frame);
	};
	requestAnimationFrame(frame);
};

/** Draws `patches` one after another, the second while the first waits for its places, and returns what each frame drew until the graph rests. */
async function pictures(...patches: Partial<GraphSceneConfig>[]): Promise<TWatched["frames"]> {
	await mounted.page.evaluate(() => Object.assign((globalThis as unknown as TWatchingPage).watched, { frames: [], watching: true }));
	for (const [i, patch] of patches.entries()) {
		if (i > 0) await mounted.page.waitForFunction(() => (globalThis as unknown as TWatchingPage).watched.frames.at(-1)?.waits);
		await mounted.scene((scene, chosen) => scene.setConfig(chosen), patch);
	}
	await mounted.page.waitForFunction(() => (globalThis as unknown as TWatchingPage).watched.frames.some(({ waits }) => waits));
	await mounted.atRest();
	return mounted.page.evaluate(() => {
		const { watched } = globalThis as unknown as TWatchingPage;
		watched.watching = false;
		return watched.frames;
	});
}

/** The first frame that draws `part` another way than the first. */
const setsOut = (frames: TWatched["frames"], part: keyof TPicture): number => frames.findIndex(({ picture }) => picture[part] !== frames[0]?.picture[part]);

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.feed(LOCATION_QUADS);
	await mounted.atRest();
	await mounted.page.evaluate(watchesPictures, { held: HELD_FRAMES, view: VIEW_TAG });
	// The code of both surfaces is loaded once, so a change waits for its placement alone.
	for (const viewType of [VIEW.globe, VIEW.map]) {
		await mounted.scene((scene, viewType) => scene.setConfig({ viewType }), viewType);
		await mounted.atRest();
	}
	return () => mounted.close();
}, 120_000);

const map = { viewType: VIEW.map, projection: EQUIRECTANGULAR };
type TChange = { change: string; from: Partial<GraphSceneConfig>; to: Partial<GraphSceneConfig>[]; selected?: string; goesOut?: true };
const CHANGES: TChange[] = [
	{ change: "another projection", from: map, to: [{ projection: EQUAL_EARTH }] },
	{ change: "a map to a globe", from: map, to: [{ viewType: VIEW.globe }], selected: "toronto" },
	{ change: "a globe to a map", from: { ...map, viewType: VIEW.globe }, to: [{ viewType: VIEW.map }], selected: "toronto" },
	{ change: "the force layout to a map", from: { viewType: VIEW.force }, to: [map], selected: "toronto" },
	{ change: "a map to a calendar", from: map, to: [{ viewType: VIEW.calendar }], selected: "toronto", goesOut: true },
	{ change: "a second change while the first is placed", from: map, to: [{ viewType: VIEW.globe }, { viewType: VIEW.map, projection: EQUAL_EARTH }], selected: "toronto" },
];

beforeEach(() => mounted.scene((scene) => scene.setSelectedSubject(null)));

for (const { change, from, to, selected = null, goesOut } of CHANGES)
	test(`${change}: the view before it stays whole until each record has its place, and then the records, the world and the camera set out together`, {
		timeout: 110_000,
	}, async () => {
		await mounted.scene((scene, patch) => scene.setConfig(patch), from);
		await mounted.atRest();
		await mounted.scene((scene, id) => scene.setSelectedSubject(id), selected);
		await mounted.atRest();
		const frames = await pictures(...to);
		const placed = frames.findLastIndex(({ waits }) => waits);
		expect(placed, "the placement is held").toBeGreaterThanOrEqual(HELD_FRAMES);
		const [records, world, camera] = (["records", "world", "camera"] as const).map((part) => setsOut(frames, part)) as [number, number, number];
		const said = `the placement ended after frame ${placed}, and the records set out in ${records}, the world in ${world} and the camera in ${camera}`;
		expect(records, said).toBeGreaterThan(placed);
		if (camera >= 0) expect(camera, said).toBeGreaterThan(placed);
		// A world that the new view doesn't have goes out where it is, and is gone some frames later.
		if (goesOut) expect(world, said).toBeGreaterThan(placed);
		else expect(Math.abs(world - records), said).toBeLessThanOrEqual(FIRST_STEPS);
		expect(mounted.errors()).toEqual([]);
	});

test("a change chosen while the one before it glides leaves that glide whole, its world with its records, until the later places are there", { timeout: 110_000 }, async () => {
	await mounted.scene((scene, patch) => scene.setConfig(patch), map);
	await mounted.atRest();
	await mounted.page.evaluate(() => Object.assign((globalThis as unknown as TWatchingPage).watched, { frames: [], watching: true }));
	await mounted.scene((scene, viewType) => scene.setConfig({ viewType }), VIEW.globe);
	await mounted.page.waitForFunction(() => {
		const { frames } = (globalThis as unknown as TWatchingPage).watched;
		return frames.at(-1)?.picture.records !== frames[0]?.picture.records;
	});
	await mounted.scene((scene, viewType) => scene.setConfig({ viewType }), VIEW.map);
	await mounted.atRest();
	const frames = await mounted.page.evaluate(() => (globalThis as unknown as TWatchingPage).watched.frames);
	/** The frames in which `part` moves on from the frame before. */
	const moves = (part: keyof TPicture): number[] => frames.flatMap(({ picture }, i) => (i > 0 && picture[part] !== frames[i - 1]?.picture[part] ? [i] : []));
	const [records, world] = [moves("records"), moves("world")];
	// The first and the last steps of a glide round to nothing for the one or the other, so a frame in which one moves alone is beside one in which neither does.
	const [moving, still] = [records.filter((i) => world.includes(i)), frames.flatMap((_, i) => (records.includes(i) || world.includes(i) ? [] : [i]))];
	const apart = [...world.filter((i) => !records.includes(i)), ...records.filter((i) => !world.includes(i))].filter((i) => !still.some((at) => Math.abs(at - i) <= FIRST_STEPS));
	expect(moving.length).toBeGreaterThan(2);
	expect(apart, "frames of a glide in which one moves without the other").toEqual([]);
	expect(mounted.errors()).toEqual([]);
});

test("data that arrives while the code of a chosen view is on its way is drawn with that view, and the picture stays as it is until then", { timeout: 110_000 }, async () => {
	const fresh = await mountPolymorphicPage();
	try {
		await fresh.feed(LOCATION_QUADS);
		await fresh.activate("toronto"); // a record opened ends the fitting of the picture
		await fresh.select("toronto");
		/** Where the record draws, from the middle of the canvas, which the globe's own lines above it make smaller. */
		const drawn = async () => {
			const [{ x, y }, box] = [await fresh.projection("toronto"), await fresh.canvasBox()];
			return { x: x - box.x - box.w / 2, y: y - box.y - box.h / 2 };
		};
		const [before, read] = [await drawn(), await fresh.reading()];
		const [asked, sent] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		await fresh.page.route("**/*.js", (route) => {
			asked.resolve();
			return sent.promise.then(() => route.continue());
		});
		await fresh.scene((scene, viewType) => scene.setConfig({ viewType }), VIEW.globe);
		await asked.promise;
		const late = LOCATION_QUADS.filter(({ subject }) => subject === "uncharted").map((quad) => ({ ...quad, subject: "late" }));
		const fed = fresh.feed([...LOCATION_QUADS, ...late]);
		await fresh.framesOver(DATA_WAIT_FRAMES);
		expect((await fresh.reading()).map(({ id }) => id)).toEqual(read.map(({ id }) => id));
		sent.resolve();
		await fed;
		const after = await drawn();
		expect(Math.hypot(after.x - before.x, after.y - before.y), "the selected record keeps its place in the picture").toBeLessThan(1);
		expect(fresh.errors()).toEqual([]);
	} finally {
		await fresh.close();
	}
});
