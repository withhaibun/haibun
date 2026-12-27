/** The holder of the graph's objects, over three.js's own. */
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { indexChildren } from "./indexed-children.js";

const held = (count: number) => {
	const parent = new THREE.Group();
	const before = Array.from({ length: 2 }, () => new THREE.Object3D());
	parent.add(...before);
	indexChildren(parent);
	const added = Array.from({ length: count }, () => new THREE.Object3D());
	parent.add(...added);
	return { parent, objects: [...before, ...added] };
};

describe("the children of the graph's holder", () => {
	it("takes children out in any order, those held before it was indexed among them, and states each to the child and the parent", () => {
		const { parent, objects } = held(6);
		const [removed, childRemoved] = [vi.fn(), vi.fn()];
		for (const object of objects) object.addEventListener("removed", removed);
		parent.addEventListener("childremoved", ({ child }) => childRemoved(child));
		const out = [3, 0, 7, 5].map((i) => objects[i] as THREE.Object3D);
		parent.remove(...out);
		expect(new Set(parent.children)).toEqual(new Set(objects.filter((object) => !out.includes(object))));
		expect(out.map((object) => object.parent)).toEqual([null, null, null, null]);
		expect(removed).toHaveBeenCalledTimes(4);
		expect(childRemoved.mock.calls.map(([child]) => child)).toEqual(out);
	});

	it("holds a child added again once, and leaves the children as they are for an object it doesn't hold", () => {
		const { parent, objects } = held(3);
		const [first] = objects as [THREE.Object3D];
		parent.add(first);
		parent.remove(new THREE.Object3D());
		expect(parent.children).toHaveLength(5);
		parent.remove(first);
		expect(parent.children).not.toContain(first);
		expect(parent.children).toHaveLength(4);
	});

	it("looks through no list of its children to take one out", () => {
		const { parent, objects } = held(50);
		const looked = vi.spyOn(parent.children, "indexOf");
		parent.remove(...objects);
		expect(parent.children).toHaveLength(0);
		expect(looked).not.toHaveBeenCalled();
	});
});
