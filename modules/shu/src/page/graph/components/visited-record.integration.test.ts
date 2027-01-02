/**
 * Real-browser globe over places that have a picture and audio. A picture is drawn as its bytes arrive, without another change of the graph, and stays drawn as
 * the globe turns to the next place. A visit to a place plays its audio to the end in the scene's one control, and a place without audio puts the control away.
 */
import { beforeAll, expect, test } from "vitest";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { SHU_ATTR } from "../../../domains/elements.js";
import { mountPolymorphicPage, PLACES, type TMountedPage, type TQuadFed } from "../../../test/polymorphic-page.js";
import { SERVED_FILE } from "../../../test/polymorphic-routes.js";
import { PLAYBACK } from "../controllers/visited-audio.js";
import { VIEW } from "../domains/views.js";

const quad = (subject: string, namedGraph: string, predicate: string, object: unknown, objectType?: string): TQuadFed =>
	({ subject, namedGraph, predicate, object, ...(objectType && { objectType }), timestamp: 0, accessLevel: Access.unrestricted }) as TQuadFed;
const place = (id: "toronto" | "paris"): TQuadFed[] => [
	...Object.entries({ name: id, latitude: PLACES[id]?.[0], longitude: PLACES[id]?.[1] }).map(([predicate, object]) => quad(id, "Place", predicate, object)),
	quad(id, "Place", LinkRelations.IMAGE.rel, SERVED_FILE.picture, "File"),
];
const QUADS: TQuadFed[] = [
	...place("toronto"),
	quad("toronto", "Place", LinkRelations.AUDIO.rel, SERVED_FILE.sound, "File"),
	...place("paris"),
	quad(SERVED_FILE.picture, "File", LinkRelations.MEDIA_TYPE.rel, MEDIA_TYPE.png),
	quad(SERVED_FILE.sound, "File", LinkRelations.MEDIA_TYPE.rel, MEDIA_TYPE.pcm),
];
let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.page.mouse.click(2, 2); // a browser starts a sound only after the reader has pressed something on the page
	await mounted.scene((scene, viewType) => scene.setConfig({ viewType }), VIEW.globe);
	await mounted.feed(QUADS);
	return () => mounted.close();
}, 120_000);

/** Waits until the scene draws `count` pictures: the planes among the globe's labels whose texture is of a decoded picture. */
const drawsPictures = (count: number) =>
	mounted.page.waitForFunction(
		(wanted) => {
			type TDrawn = { material?: { map?: { image?: unknown } }; visible: boolean };
			const drawn: TDrawn[] = [];
			(document.querySelector("a-scene") as unknown as { object3D: { traverseVisible(each: (o: TDrawn) => void): void } }).object3D.traverseVisible((o) => drawn.push(o));
			return drawn.filter((o) => o.material?.map?.image instanceof ImageBitmap).length === wanted;
		},
		count,
		{ timeout: 10_000 },
	);
const control = () => mounted.page.locator(concernSelector({ concern: SHU_CONCERNS["polymorphic-audio"] }));

test("a place's picture is drawn as its bytes arrive, and as the globe turns to each place", { timeout: 60_000 }, async () => {
	await drawsPictures(2);
	for (const id of ["toronto", "paris"]) {
		await mounted.select(id);
		await mounted.atRest();
		await drawsPictures(2);
	}
	expect(mounted.errors(), "page errors").toEqual([]);
});

test.each([true, false])(
	"the globe turns to each place a reader points at elsewhere, from wherever they turned the view, and back as they leave it (following: %s)",
	{ timeout: 60_000 },
	async (follow) => {
		await mounted.scene((scene, follow) => scene.setConfig({ follow }), follow);
		await mounted.select("toronto");
		await mounted.atRest();
		await mounted.scene((scene) => scene.rotateTo("z")); // the reader takes the view to the side of the globe
		await mounted.atRest();
		const placeOf = (id: string) =>
			mounted.scene((scene, id) => {
				const { x = 0, y = 0, z = 0 } = scene.nodeMap.get(id) ?? {};
				return { x, y, z };
			}, id);
		/** How squarely the place `id` faces the camera: 1 where it is at the middle of the globe as the camera draws it. */
		const faces = async (id: string): Promise<number> => {
			const [at, { p, t }] = [await placeOf(id), await mounted.cameraHeld()];
			const toCamera = { x: p.x - t.x, y: p.y - t.y, z: p.z - t.z };
			return (at.x * toCamera.x + at.y * toCamera.y + at.z * toCamera.z) / (Math.hypot(at.x, at.y, at.z) * Math.hypot(toCamera.x, toCamera.y, toCamera.z));
		};
		const before = { place: await placeOf("toronto"), camera: await mounted.cameraHeld() };
		const point = (id: string | null) => mounted.scene((scene, id) => scene.pointRecord(id === null ? null : { id, type: "Place" }), id);
		for (const id of ["paris", "toronto", "paris"]) {
			await point(id);
			await mounted.atRest();
			expect(await faces(id), id).toBeGreaterThan(0.99);
		}
		await point(null);
		await mounted.atRest();
		const after = { place: await placeOf("toronto"), camera: await mounted.cameraHeld() };
		for (const axis of ["x", "y", "z"] as const) {
			expect(after.place[axis], axis).toBeCloseTo(before.place[axis], 3);
			expect(after.camera.p[axis], axis).toBeCloseTo(before.camera.p[axis], 1);
		}
		expect(mounted.errors(), "page errors").toEqual([]);
	},
);

test("a visit plays the place's audio to its end, and a place without audio shows no control", { timeout: 60_000 }, async () => {
	await mounted.select("paris");
	expect(await control().isVisible()).toBe(false);
	await mounted.select("toronto");
	await mounted.page.waitForFunction(({ of, playback, ended }) => document.querySelector(of)?.getAttribute(playback) === ended, {
		of: concernSelector({ concern: SHU_CONCERNS["polymorphic-audio"] }),
		playback: SHU_ATTR.PLAYBACK,
		ended: PLAYBACK.ended,
	});
	expect({ visible: await control().isVisible(), label: await control().getAttribute(SHU_ATTR.ARIA_LABEL) }).toEqual({ visible: true, label: "Audio of toronto" });
	await mounted.select("paris");
	expect(await control().isVisible()).toBe(false);
	expect(mounted.errors(), "page errors").toEqual([]);
});
