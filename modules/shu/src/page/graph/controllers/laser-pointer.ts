/**
 * A headset's controllers as pointers of a graph scene. The library gives the scene a laser for each hand, which A-Frame turns with the controller once one is connected. What a
 * laser is on is picked along its ray as a mouse's is through the camera, a press and a release of its trigger choose it, and its words stand before the reader's eyes, since the page isn't seen in a headset.
 */
import type { XYZ } from "../domains/graph-types.js";
import type { TPicked } from "./pick-controller.js";

/** The entities the library makes: a laser for each hand, and the text before the camera. */
const [LASERS, WORDS] = ["[laser-controls]", "[camera] a-text"] as const;
/** The least time between two reads of what the lasers are on, in ms: a pick of a large graph takes longer than a headset's frame. */
const READ_EVERY_MS = 100;

/** A laser's entity as A-Frame extends it. Its line shows once a controller is connected. */
type TLaser = Element & { components?: { raycaster?: { data: { showLine: boolean }; raycaster: { ray: { origin: XYZ; direction: XYZ } }; updateOriginDirection(): void } } };

export type TLaserPointerDeps = {
	now: () => number;
	/** What a ray is on. */
	pick: (ray: { origin: XYZ; direction: XYZ }) => TPicked;
	hovered: (picked: TPicked) => void;
	clicked: (picked: TPicked) => void;
	teardown: (end: () => void) => void;
};

export class LaserPointer {
	#lasers: readonly TLaser[] = [];
	#words: Element | null = null;
	#readAt = Number.NEGATIVE_INFINITY;

	constructor(private readonly deps: TLaserPointerDeps) {}

	/** Takes the lasers of `scene`. A-Frame's cursor on each emits the press and the release of whichever button its controller has for them. */
	attach(scene: Element): void {
		this.#lasers = [...scene.querySelectorAll<TLaser>(LASERS)];
		this.#words = scene.querySelector(WORDS);
		for (const laser of this.#lasers) {
			let pressed: TPicked | undefined;
			const down = (): void => void (pressed = this.#on(laser));
			const up = (): void => {
				if (pressed !== undefined) this.deps.clicked(pressed);
				pressed = undefined;
			};
			laser.addEventListener("mousedown", down);
			laser.addEventListener("mouseup", up);
			this.deps.teardown(() => {
				laser.removeEventListener("mousedown", down);
				laser.removeEventListener("mouseup", up);
			});
		}
	}

	/** Reads what the lasers are on as the scene draws a frame, which a headset asks for and the page doesn't. */
	drew(): void {
		const now = this.deps.now();
		if (now - this.#readAt < READ_EVERY_MS) return;
		this.#readAt = now;
		const picks = this.#lasers.flatMap((laser) => this.#on(laser) ?? []);
		if (picks.length > 0) this.deps.hovered(picks.find(({ node, edge }) => node !== undefined || edge !== undefined) ?? {});
	}

	/** States `text` in the headset, where a controller is connected. */
	state(text: string | null): void {
		if (this.#lasers.some((laser) => this.#connected(laser))) this.#words?.setAttribute("value", text ?? "");
	}

	#connected = ({ components }: TLaser): boolean => components?.raycaster?.data.showLine === true;

	/** What `laser` is on, undefined where no controller holds it. */
	#on(laser: TLaser): TPicked | undefined {
		const caster = laser.components?.raycaster;
		if (caster === undefined || !this.#connected(laser)) return undefined;
		caster.updateOriginDirection();
		return this.deps.pick(caster.raycaster.ray);
	}
}
