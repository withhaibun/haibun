/** What a scene's labels hold of troika: a text for each that is drawn, and none for the others. */
import * as THREE from "three";
import { beforeEach, expect, it, vi } from "vitest";

const { made, landings } = vi.hoisted(() => ({ made: { count: 0, disposed: 0 }, landings: [] as (() => void)[] }));
vi.mock("troika-three-text", async () => {
	const { Object3D } = await import("three");
	return {
		configureTextBuilder: () => undefined,
		Text: class extends Object3D {
			material = {};
			constructor() {
				super();
				made.count++;
			}
			sync(landed: () => void) {
				landings.push(landed);
			}
			dispose() {
				made.disposed++;
			}
		},
	};
});

import type { Obj3D } from "../domains/graph-types.js";
import { SceneLabels, type TSceneLabelLook } from "./scene-labels.js";

const measure = (text: string) => ({ w: text.length, h: 1 });
const scene = Object.assign(new THREE.Group(), { isScene: true }) as unknown as Required<Pick<Obj3D, "add" | "remove">>;
/** What holds a label in the scene. */
const holder = () => {
	const held = new THREE.Group();
	scene.add(held);
	return held;
};
const lookOn = (parent: THREE.Object3D, over: Partial<TSceneLabelLook> = {}): TSceneLabelLook => ({
	parent: parent as unknown as Obj3D,
	fontSize: 2,
	color: "#111",
	renderOrder: 20,
	anchor: { x: "left", y: "top" },
	emphasis: false,
	turns: false,
	...over,
});
type TText = { text: string; color: string; fillOpacity: number; position: { x: number } };
const textsOn = (parent: THREE.Object3D) => parent.children as unknown as TText[];

beforeEach(() => {
	Object.assign(made, { count: 0, disposed: 0 });
	landings.length = 0;
});

it("a label knows its size as it is built, by its anchor, and holds no text until the picture draws it", () => {
	const [labels, parent] = [new SceneLabels(measure, () => undefined), holder()];
	expect(labels.label("Alice", lookOn(parent)).bounds).toEqual([0, -2, 10, 0]);
	expect(labels.label("Alice", lookOn(parent, { anchor: { x: "center", y: "middle" } })).bounds).toEqual([-5, -1, 5, 1]);
	expect(made.count).toBe(0);
	expect(parent.children).toEqual([]);
});

it("a label changed while it isn't drawn is drawn as it is then, and one that is drawn changes with it", () => {
	const [labels, parent] = [new SceneLabels(measure, () => undefined), holder()];
	const label = labels.label("Alice", lookOn(parent));
	Object.assign(label, { text: "Bob", color: "#fff", opacity: 0.4 });
	label.place({ x: 3, y: 0, z: 0 });
	labels.draw(new Set([label]));
	const [text] = textsOn(parent);
	expect([text?.text, text?.color, text?.fillOpacity, text?.position.x]).toEqual(["Bob", "#fff", 0.4, 3]);
	Object.assign(label, { text: "Carol", opacity: 1 });
	expect([text?.text, text?.fillOpacity, label.bounds[2]]).toEqual(["Carol", 1, 10]);
});

it("a scene draws the labels stated and no other, states whether that changed, and draws one that comes back from the text it kept", () => {
	const [labels, a, b] = [new SceneLabels(measure, () => undefined), holder(), holder()];
	const [first, second] = [labels.label("a", lookOn(a)), labels.label("b", lookOn(b))];
	expect(labels.draw(new Set([first]))).toBe(true);
	expect(labels.draw(new Set([first]))).toBe(false);
	expect(labels.draw(new Set([second]))).toBe(true);
	expect([a.children.length, b.children.length]).toEqual([0, 1]);
	labels.draw(new Set([first]));
	expect([a.children.length, b.children.length, made.count]).toEqual([1, 0, 2]);
});

it("a scene is laying its labels out until each drawn text has landed", () => {
	const landed = vi.fn();
	const labels = new SceneLabels(measure, landed);
	labels.draw(new Set([labels.label("a", lookOn(holder()))]));
	expect(labels.laying).toBe(true);
	for (const land of landings) land();
	expect([labels.laying, landed.mock.calls.length]).toEqual([false, 1]);
});

it("a label whose mark left the scene can't return, so its text is released, whether it left while it was drawn or after", () => {
	const labels = new SceneLabels(measure, () => undefined);
	const marks = [holder(), holder(), holder()];
	const [drawn, kept, stays] = marks.map((mark) => labels.label("a", lookOn(mark)));
	if (drawn === undefined || kept === undefined || stays === undefined) throw new Error("three marks hold three labels");
	labels.draw(new Set([drawn, kept, stays]));
	labels.draw(new Set([drawn]));
	expect(made.disposed).toBe(0);
	for (const mark of marks.slice(0, 2)) scene.remove(mark);
	labels.draw(new Set());
	expect(made.disposed).toBe(2);
	labels.draw(new Set([stays]));
	expect(made.count, "the label that stands is drawn from the text it kept").toBe(3);
});

it("the texts a scene holds don't grow with the labels it has drawn", () => {
	const labels = new SceneLabels(measure, () => undefined);
	for (let i = 0; i < 3_000; i++) labels.draw(new Set([labels.label(`${i}`, lookOn(holder()))]));
	expect(made.count - made.disposed).toBeLessThan(1_000);
	labels.dispose();
	expect(made.disposed).toBe(made.count);
});
