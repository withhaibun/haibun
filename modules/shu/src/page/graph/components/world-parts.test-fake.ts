import * as THREE from "three";
import { Basemap } from "./basemap.js";
import type { Obj3D } from "./enclosure.js";
import type { GlobeThree } from "./globe-overlay.js";
import type { MapThree } from "./map-overlay.js";
import { LightTween } from "../machines/light-tween.js";

/** What a map and a globe draw with in a test, over Three.js without a renderer. Marks ease on `time` where `eases`, and take their light at once otherwise. */
export function worldParts(eases = false) {
	const time = { now: 0 };
	const light = new LightTween(
		() => time.now,
		() => eases,
	);
	const root = new THREE.Group();
	const named = (name: string): THREE.Object3D => {
		const found = root.getObjectByName(name);
		if (found === undefined) throw new Error(`the scene draws no "${name}", and holds ${root.children.map((child) => child.name).join(", ")}`);
		return found;
	};
	return {
		time,
		light,
		root,
		named,
		basemap: new Basemap(light),
		three: () => THREE as unknown as MapThree & GlobeThree,
		parent: () => root as unknown as Obj3D,
		laidOut: () => undefined,
	};
}
