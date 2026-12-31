/**
 * Real-browser scene start and end. A scene removed from the page ends, and its own frames stop with it, so they don't read
 * what the end released. A frame in progress as the scene ends finishes, and the scene doesn't draw after it: the scene's timers and frames are
 * cancelled, its gate stops A-Frame's loop, and its renderer's context is released. A scene that ends before it loads
 * doesn't draw a frame: the scene doesn't show A-Frame's loading screen, which draws on a loop of its own. A model set
 * as a scene is made is fed once the library laid out its first data, so the library's engine doesn't tick before it holds
 * a layout. A scene scoped to the schema emits the request that its host reveal the schema as soon as its model holds the
 * schema's clusters, though that model hides every type it holds, so it doesn't change what the scene draws. A painted picture
 * that scenes share, a globe's water, holds nothing of a scene that ended, and a scene still open draws it as before.
 */
import { beforeAll, expect, test } from "vitest";
import { SCHEMA_TYPES } from "../../../domains/ontology.js";
import { GRAPH_SCENE_EVENT } from "../domains/graph-types.js";
import type { GraphSceneModel } from "../domains/scene-model.js";
import { VIEW } from "../domains/views.js";
import { modelIn, mountPolymorphicPage, quadsNamed, type TMountedPage, type TQuadFed, type TViewElement } from "../../../test/polymorphic-page.js";

/** Animation frames the page runs after a scene's end, over which the ended scene mustn't draw. */
const FRAMES_AFTER_END = 60;

/** The text size a test's theme states, which differs from each size the app's themes state. */
const THEMED_TEXT_PX = 21;

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.feed(quadsNamed(Array.from({ length: 24 }, (_, i) => `n-${i}`)));
	return () => mounted.close();
}, 90_000);

test("a scene that ends mid-frame finishes that frame and doesn't draw after it", { timeout: 60_000 }, async () => {
	await mounted.atRest();
	const drawn = await mounted.page.evaluate(
		(frames) =>
			new Promise<{ atEnd: number; after: number }>((done) => {
				const view = document.querySelector("shu-polymorphic-graph-view") as HTMLElement & { scene: { setSelectedSubject(id: string): void } };
				const scene = view.querySelector("a-scene") as HTMLElement & { tick(time: number, delta: number): void; renderer: { info: { render: { frame: number } } } };
				const tick = scene.tick.bind(scene);
				const frameOf = () => scene.renderer.info.render.frame;
				// The scene ends inside A-Frame's frame: its components tick and its renderer draws after the end.
				scene.tick = (time, delta) => {
					scene.tick = tick;
					const atEnd = frameOf();
					view.remove();
					tick(time, delta);
					let left = frames;
					const wait = () => (--left > 0 ? requestAnimationFrame(wait) : done({ atEnd, after: frameOf() }));
					requestAnimationFrame(wait);
				};
				view.scene.setSelectedSubject("n-3");
			}),
		FRAMES_AFTER_END,
	);
	expect(drawn.after - drawn.atEnd, `frames the ended scene drew over ${FRAMES_AFTER_END} frames, the one in progress included`).toBeLessThanOrEqual(1);
	expect(mounted.errors(), "page errors").toEqual([]);
});

test("a scene that ends before it loads doesn't draw a frame", { timeout: 60_000 }, async () => {
	const drawn = await mounted.page.evaluate(
		(frames) =>
			new Promise<number>((done) => {
				const box = document.querySelector("#box") as HTMLElement;
				const view = document.createElement("shu-polymorphic-graph-view");
				view.setAttribute("style", "display:block;width:100%;height:100%");
				box.appendChild(view);
				const scene = () => view.querySelector("a-scene") as (HTMLElement & { renderer?: { info: { render: { frame: number } } } }) | null;
				// The view builds its scene after its first update; it ends as soon as the scene exists.
				const endOnceBuilt = () => {
					if (!scene()) return requestAnimationFrame(endOnceBuilt);
					view.remove();
					let left = frames;
					const wait = () => (--left > 0 ? requestAnimationFrame(wait) : done(scene()?.renderer?.info.render.frame ?? 0));
					requestAnimationFrame(wait);
				};
				requestAnimationFrame(endOnceBuilt);
			}),
		FRAMES_AFTER_END,
	);
	expect(drawn, "frames drawn by a scene that ended before it loaded").toBe(0);
	expect(mounted.errors(), "page errors").toEqual([]);
});

test("a model set as a scene is made is drawn once the library laid out its first data", { timeout: 60_000 }, async () => {
	const fed = quadsNamed(["early-1", "early-2", "early-3"]);
	const madeAndFed = (quads: TQuadFed[], model: typeof modelIn) => {
		const box = document.querySelector("#box") as HTMLElement;
		box.replaceChildren();
		const view: TViewElement = document.createElement("shu-polymorphic-graph-view");
		view.setAttribute("style", "display:block;width:100%;height:100%");
		box.appendChild(view);
		// The model is set on the first frame the view holds its scene element, before the scene loads.
		const feedOnceMade = () => {
			if (!view.scene) return requestAnimationFrame(feedOnceMade);
			view.scene.setModel(model(quads));
		};
		feedOnceMade();
	};
	await mounted.page.evaluate(`(${String(madeAndFed)})(${JSON.stringify(fed)}, ${String(modelIn)})`);
	await mounted.draws(fed.length);
	await mounted.atRest();
	expect(mounted.errors(), "page errors").toEqual([]);
});

test("a scene scoped to the schema reveals it as its model arrives, though the model hides every type", { timeout: 60_000 }, async () => {
	const schema = [...SCHEMA_TYPES];
	const revealed = await mounted.scene(
		(scene, { event, types }) => {
			const scoped = scene as unknown as HTMLElement & { scopeToType(focusType: string | undefined): void; setModel(model: GraphSceneModel): void };
			const asked: string[][] = [];
			scoped.addEventListener(event, (e) => asked.push((e as CustomEvent<{ types: string[] }>).detail.types));
			const empty = {
				quads: [],
				visibleQuads: [],
				clusters: [],
				taskStates: new Map(),
				references: [],
				edgeNotes: new Map(),
				nodeNotes: new Map(),
				hiddenGraphs: types,
				hiddenPredicates: [],
				perTypeLimit: 1000,
				timeCursor: null,
			};
			const hidingAll = (clusterTypes: string[]) => ({ ...empty, knownClusters: new Map(clusterTypes.map((type) => [type, { type }])) }) as unknown as GraphSceneModel;
			scoped.setModel(hidingAll([]));
			scoped.scopeToType(undefined);
			const beforeSchema = asked.length;
			scoped.setModel(hidingAll(types));
			return { beforeSchema, asked };
		},
		{ event: GRAPH_SCENE_EVENT.SCOPE_REVEALED, types: schema },
	);
	expect(revealed, "the reveals the scene requested, before and after its model held the schema").toEqual({ beforeSchema: 0, asked: [schema] });
	expect(mounted.errors(), "page errors").toEqual([]);
});

/** The moments a view leaves the page before its scene loads: as it connects, before its first update builds the scene, and once
 *  the scene is built. */
const DETACHED = { connecting: "connecting", built: "built" } as const;

test.each(Object.values(DETACHED))(
	"a scene detached while %s and attached again applies the theme once it loads in the page, without a page error",
	{ timeout: 60_000 },
	async (moment) => {
		const themed = await mounted.page.evaluate(
			({ textSize, moment, connecting }) =>
				new Promise<{ textPx: number; scenes: number }>((done) => {
					document.documentElement.style.setProperty("--shu-font-md", textSize);
					const box = document.querySelector("#box") as HTMLElement;
					box.replaceChildren();
					const view: TViewElement = document.createElement("shu-polymorphic-graph-view");
					view.setAttribute("style", "display:block;width:100%;height:100%");
					box.appendChild(view);
					const loaded = () => (view.querySelector("a-scene") as (HTMLElement & { hasLoaded?: boolean }) | null)?.hasLoaded === true;
					// The view leaves the page as it connects or as soon as its scene exists, before the scene loads, and returns on the next frame.
					const detachOnceBuilt = () => {
						if (moment !== connecting && !view.querySelector("a-scene")) return requestAnimationFrame(detachOnceBuilt);
						view.remove();
						requestAnimationFrame(() => {
							box.appendChild(view);
							const themedOnceLoaded = () =>
								loaded()
									? done({ textPx: (view.scene as unknown as { palette: { focusTextPx: number } }).palette.focusTextPx, scenes: view.querySelectorAll("a-scene").length })
									: requestAnimationFrame(themedOnceLoaded);
							themedOnceLoaded();
						});
					};
					detachOnceBuilt();
				}),
			{ textSize: `${THEMED_TEXT_PX}px`, moment, connecting: DETACHED.connecting },
		);
		expect(themed, "the label size the theme states, in the one scene the view holds").toEqual({ textPx: THEMED_TEXT_PX, scenes: 1 });
		expect(mounted.errors(), "page errors").toEqual([]);
	},
);

/** In the page: a view is opened as a globe with `selected` glowing, and the painted textures that it draws, once its renderer has drawn each. */
const openGlobe = (quads: TQuadFed[], model: typeof modelIn, viewType: string, selected: string) => {
	type TTexture = { image?: { width: number }; _listeners?: { dispose?: unknown[] } };
	type TPart = { visible: boolean; material?: { map?: TTexture | null }; traverseVisible(visit: (part: TPart) => void): void };
	type TScene = HTMLElement & { object3D: TPart; camera: unknown; canvas: HTMLCanvasElement; renderer: { render(scene: TPart, camera: unknown): void } };
	const view: TViewElement = document.createElement("shu-polymorphic-graph-view");
	view.setAttribute("style", "display:block;position:absolute;inset:0");
	document.querySelector("#box")?.append(view);
	const scene = () => view.querySelector("a-scene") as TScene | null;
	const painted = () => {
		const maps = new Set<TTexture>();
		scene()?.object3D.traverseVisible(({ material }) => material?.map?.image && maps.add(material.map));
		return [...maps];
	};
	const held = {
		view,
		/** How many renderers each painted texture holds. */
		renderers: () => painted().map((map) => map._listeners?.dispose?.length ?? 0),
		/** The picture that the scene draws now. */
		picture: () => {
			const drawn = scene();
			if (drawn === null) throw new Error("the view hasn't made its scene");
			const { renderer, object3D, camera, canvas } = drawn;
			renderer.render(object3D, camera);
			return canvas.toDataURL();
		},
	};
	return new Promise<typeof held>((done) => {
		const start = () => {
			if (!view.scene) return requestAnimationFrame(start);
			view.scene.setModel(model(quads));
			(view.scene as unknown as { setConfig(patch: object): void }).setConfig({ viewType });
			view.scene.setSelectedSubject(selected);
			const drawn = () => (painted().length === 1 && held.renderers().every((count) => count > 0) ? done(held) : requestAnimationFrame(drawn));
			drawn();
		};
		start();
	});
};

test("a painted texture holds the renderer of an open scene alone, and that scene draws the same picture after another ends", { timeout: 120_000 }, async () => {
	await mounted.page.emulateMedia({ reducedMotion: "reduce" });
	await mounted.page.evaluate(() => document.querySelector("#box")?.replaceChildren());
	const open = `(${String(openGlobe)})(${JSON.stringify(quadsNamed(["left", "right"]))}, ${String(modelIn)}, ${JSON.stringify(VIEW.globe)}, "left")`;
	await mounted.page.evaluate(`(async () => { globalThis.ended = await ${open}; globalThis.stays = await ${open}; })()`);
	const pictureAtRest = async (): Promise<string> => {
		let last = "";
		await expect
			.poll(
				async () => {
					const [before, now] = [last, (await mounted.page.evaluate("globalThis.stays.picture()")) as string];
					last = now;
					return now === before;
				},
				{ timeout: 45_000, interval: 500 },
			)
			.toBe(true);
		return last;
	};
	const before = await pictureAtRest();
	await mounted.page.evaluate("globalThis.ended.view.remove()");
	expect(await pictureAtRest(), "the picture of the scene that stays").toBe(before);
	expect(await mounted.page.evaluate("globalThis.stays.renderers()"), "the renderers that the water holds").toEqual([1]);
	expect(mounted.errors(), "page errors").toEqual([]);
});
