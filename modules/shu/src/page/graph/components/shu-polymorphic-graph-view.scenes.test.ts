// @vitest-environment jsdom
/** The graph view's saved scenes: the ones a reader picks among, which it reads as their controls open and again after a save, and the refusal of
 *  each read and each save, which the view draws. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LitElement } from "lit";
import { BUILT_IN_SCENE } from "@haibun/core/lib/domains/record-labels.js";
import { SCENE_LABEL } from "@haibun/core/lib/domains/resources.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { SHU_ATTR, SHU_TAG } from "../../../domains/elements.js";
import { catalogOf, declareRegistry } from "../../../test/catalog-fixture.js";
import { setupShuTest, stepsShown, type TShuTestHandle, mounted, nextTask, refusalsIn } from "../../../test/setup.js";
import type { ShuRefusal } from "../../components/shu-refusal.js";
import { SCENE_PARAM } from "../../derivations/address.js";
import { hashParam } from "../../controllers/hash-controller.js";
import { CLUSTERED_READ } from "../domains/snapshot.js";
import { SAVES_A_SCENE, sceneUnoffered } from "../controllers/scenes-controller.js";
import "./shu-polymorphic-graph-view.js";

// jsdom draws no WebGL, so the scene is an element that takes what the view hands it and draws nothing.
vi.mock("./scene.js", () => {
	const takes = Object.fromEntries(
		["arrangeModel", "fitGraph", "flushRepaint", "setConfig", "setModel", "setPreview", "setSearch", "setSelectedSubject", "setTimeCursorValue", "setUserPins"].map((name) => [
			name,
			() => undefined,
		]),
	);
	class Scene extends HTMLElement {}
	Object.assign(Scene.prototype, takes);
	customElements.define(SHU_TAG.GRAPH_SCENE, Scene);
	return {};
});

const stepOf = (stepName: string) => ({ method: `GraphStepper-${stepName}`, stepperName: "GraphStepper", stepName, pattern: stepName, contract: { read: true as const } });
const QUERY = stepOf("graphQuery").method;
const SAVE = stepOf(SAVES_A_SCENE).method;
const NIGHT = "night-shift";
const DAY = "day-shift";
const REFUSED = "the store has no room for the read";

describe("the graph view's saved scenes", () => {
	let handle: TShuTestHandle;
	let refused: string | undefined;
	let saved: string[];
	let asked: string[];
	/** What the next read of the saved scenes waits for before it returns, where a case holds it. */
	let waits: Promise<void> | undefined;
	let view: LitElement;

	beforeEach(() => {
		refused = undefined;
		saved = [];
		asked = [];
		waits = undefined;
		handle = setupShuTest({
			dispatch: (method, params) => {
				asked.push(method);
				if (refused === method) throw new Error(REFUSED);
				if (method === QUERY) {
					const read = { vertices: saved.map((id) => ({ id, state: "{}" })), total: saved.length, saturated: false };
					const waited = waits;
					waits = undefined;
					return waited === undefined ? read : waited.then(() => read);
				}
				if (method === SAVE) saved.push((params.data as { id: string }).id);
				return { quads: [], clusters: [], taskStates: { tasks: [] } };
			},
		});
		declareRegistry(stepsShown([CLUSTERED_READ, "graphQuery", SAVES_A_SCENE].map(stepOf), {}, catalogOf({ types: [SCENE_LABEL] })));
		view = document.createElement(SHU_TAG.POLYMORPHIC_GRAPH_VIEW) as LitElement;
	});
	afterEach(() => {
		location.hash = "";
		handle.teardown();
	});

	const drawn = <T extends Element>(target: string): T | null => view.querySelector<T>(targetSelector(target));
	const offered = (): string[] => [...(drawn<HTMLSelectElement>(SHU_TARGETS["polymorphic-scene-picker"])?.options ?? [])].map(({ value }) => value).filter(Boolean);
	const pressScenes = (): void => drawn<HTMLElement>(SHU_TARGETS["polymorphic-settings"]("scenes"))?.click();
	const openScenes = async (): Promise<void> => {
		await mounted(view);
		pressScenes();
		await vi.waitFor(() => expect(drawn(SHU_TARGETS["polymorphic-scene-picker"])).not.toBeNull());
	};
	const saveAs = (name: string): void => {
		const field = drawn<HTMLInputElement>(SHU_TARGETS["polymorphic-scene-name"]);
		if (field !== null) field.value = name;
		drawn<HTMLElement>(SHU_TARGETS["polymorphic-scene-save"])?.click();
	};

	it("reads the saved scenes as a reader opens their controls, and not before", async () => {
		saved = [NIGHT];
		document.body.append(view);
		await vi.waitFor(() => expect(asked).toContain(stepOf(CLUSTERED_READ).method));
		expect(asked).not.toContain(QUERY);
		await openScenes();
		await vi.waitFor(() => expect(offered()).toContain(NIGHT));
	});

	it("draws the refusal of the saved scenes' read, and reads them again as a reader opens their controls again", async () => {
		refused = QUERY;
		await openScenes();
		await vi.waitFor(() => expect(refusalsIn(view)).toMatchObject([{ error: expect.stringContaining(REFUSED) }]));
		refused = undefined;
		saved = [NIGHT];
		pressScenes();
		await vi.waitFor(() => expect(drawn(SHU_TARGETS["polymorphic-scene-picker"])).toBeNull());
		pressScenes();
		await vi.waitFor(() => expect(offered()).toContain(NIGHT));
		expect(refusalsIn(view)).toEqual([]);
	});

	it("offers a scene it saved, and states that it shows it", async () => {
		await openScenes();
		saveAs(NIGHT);
		await vi.waitFor(() => expect(offered()).toContain(NIGHT));
		expect(view.getAttribute(SHU_ATTR.SCENE)).toBe(NIGHT);
	});

	it("shows the scene a reader picked last, where the read for an earlier pick ends after it", async () => {
		saved = [NIGHT, DAY];
		await openScenes();
		await vi.waitFor(() => expect(offered()).toContain(DAY));
		const pick = (name: string): void => {
			const picker = drawn<HTMLSelectElement>(SHU_TARGETS["polymorphic-scene-picker"]);
			if (picker === null) throw new Error("the view offers no scene to pick");
			picker.value = name;
			picker.dispatchEvent(new Event("change"));
		};
		const earlier = Promise.withResolvers<void>();
		waits = earlier.promise;
		pick(NIGHT);
		await vi.waitFor(() => expect(waits, "the read for the earlier pick is under way").toBeUndefined());
		pick(DAY);
		await vi.waitFor(() => expect(view.getAttribute(SHU_ATTR.SCENE)).toBe(DAY));
		earlier.resolve();
		await nextTask();
		expect([view.getAttribute(SHU_ATTR.SCENE), hashParam(SCENE_PARAM)]).toEqual([DAY, DAY]);
	});

	it("draws the refusal of a save under the scenes' target, and doesn't state that it shows the scene", async () => {
		refused = SAVE;
		await openScenes();
		saveAs(NIGHT);
		await vi.waitFor(() => expect(drawn<ShuRefusal>(SHU_TARGETS["polymorphic-scene-error"])?.refusal?.error).toContain(REFUSED));
		expect(view.hasAttribute(SHU_ATTR.SCENE)).toBe(false);
	});

	it("draws why it didn't return to the scene the address names while its settings are closed: no scene has the name, or the read was refused", async () => {
		location.hash = `#?${SCENE_PARAM}=${BUILT_IN_SCENE.tasksGantt}`;
		document.body.append(view);
		const said = (): string | undefined => drawn<ShuRefusal>(SHU_TARGETS["polymorphic-scene-error"])?.refusal?.error;
		await vi.waitFor(() => expect(said()).toBe(sceneUnoffered(BUILT_IN_SCENE.tasksGantt).error));
		refused = QUERY;
		location.hash = `#?${SCENE_PARAM}=${NIGHT}`;
		await vi.waitFor(() => expect(said()).toContain(REFUSED));
	});
});
