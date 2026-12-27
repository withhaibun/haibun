import { ISO_BORDERS } from "../domains/borders.js";
import { EQUIRECTANGULAR } from "../domains/projections.js";
import { describe, expect, it, vi } from "vitest";
import { INITIAL_PALETTE } from "./scene-theme.js";
import { SpatialSurfaceHost, type ISpatialSurface, type TGround, type TSpatialSurfaceFrame } from "./spatial-surface-host.js";

function makeFakeSurface(tag: string): ISpatialSurface & { leave: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn>; refresh: ReturnType<typeof vi.fn> } {
	const frame: TSpatialSurfaceFrame = {
		places: new Map([["n1", { x: 1, y: 2, z: tag === "globe" ? 120 : 0 }]]),
		legend: { cells: [], omittedCells: 0, attribution: "Natural Earth" },
		summary: `${tag} summary`,
		backdrop: [],
		hasPickableShapes: tag === "map",
	};
	return { refresh: vi.fn(() => frame), pickShape: tag === "map" ? vi.fn(() => "region-1") : undefined, labels: () => [], leave: vi.fn<() => void>(), clear: vi.fn<() => void>() };
}

const fakeGround = () => ({ move: vi.fn((share: number) => share >= 1), share: 1, turning: undefined, leave: vi.fn<() => void>(), clear: vi.fn<() => void>() });
type TLoaded = { surface: ISpatialSurface; ground: TGround };

describe("SpatialSurfaceHost", () => {
	it("holds awaiting while lazily loading, switches surfaces cleanly, and clears on teardown", async () => {
		let resolveMap!: (loaded: TLoaded) => void;
		let resolveGlobe!: (loaded: TLoaded) => void;
		const mapSurface = makeFakeSurface("map");
		const globeSurface = makeFakeSurface("globe");
		const ground = fakeGround();
		const host = new SpatialSurfaceHost({
			map: () =>
				new Promise((resolve) => {
					resolveMap = resolve;
				}),
			globe: () =>
				new Promise((resolve) => {
					resolveGlobe = resolve;
				}),
		});

		expect(host.awaiting).toBe(false);
		const onMapLoaded = vi.fn<() => void>();
		host.activate("map", onMapLoaded);
		expect(host.awaiting).toBe(true);
		expect(host.summary).toBeUndefined();

		resolveMap({ surface: mapSurface, ground });
		await Promise.resolve();
		await Promise.resolve();
		expect(host.awaiting).toBe(false);
		expect(onMapLoaded).toHaveBeenCalledTimes(1);

		const input = {
			nodes: [],
			edges: [],
			catalog: { typeMeta: () => undefined },
			palette: INITIAL_PALETTE,
			borders: ISO_BORDERS,
			projection: EQUIRECTANGULAR,
			selectedId: null,
			xrPresenting: false,
		};
		expect(host.refresh(() => input)?.summary).toBe("map summary");
		expect(host.summary).toBe("map summary");
		expect(host.pickShape(1, 2)).toBe("region-1");

		const onGlobeLoaded = vi.fn<() => void>();
		host.activate("globe", onGlobeLoaded);
		expect(mapSurface.leave).toHaveBeenCalledTimes(1);
		expect(ground.leave, "the basemap stays for the globe").not.toHaveBeenCalled();
		expect(host.awaiting).toBe(true);
		expect(host.summary).toBeUndefined();

		resolveGlobe({ surface: globeSurface, ground });
		await Promise.resolve();
		await Promise.resolve();
		expect(host.awaiting).toBe(false);
		expect(onGlobeLoaded).toHaveBeenCalledTimes(1);
		expect(host.refresh(() => input)?.summary).toBe("globe summary");
		expect(host.pickShape(1, 2)).toBeUndefined();

		host.activate(undefined, vi.fn<() => void>());
		expect([globeSurface.leave, ground.leave].map((leave) => leave.mock.calls.length)).toEqual([1, 1]);
		expect(host.awaiting).toBe(false);

		host.clear();
		expect([mapSurface.clear, globeSurface.clear, ground.clear].map((clear) => clear.mock.calls.length)).toEqual([1, 1, 1]);
	});

	it("does not invoke onLoaded if the reader left the surface before its chunk resolved", async () => {
		let resolveGlobe!: (loaded: TLoaded) => void;
		const host = new SpatialSurfaceHost({
			map: () => Promise.resolve({ surface: makeFakeSurface("map"), ground: fakeGround() }),
			globe: () =>
				new Promise((resolve) => {
					resolveGlobe = resolve;
				}),
		});
		const onLoaded = vi.fn<() => void>();
		host.activate("globe", onLoaded);
		host.activate(undefined, vi.fn<() => void>());
		resolveGlobe({ surface: makeFakeSurface("globe"), ground: fakeGround() });
		await Promise.resolve();
		await Promise.resolve();
		expect(onLoaded).not.toHaveBeenCalled();
		expect(host.awaiting).toBe(false);
	});
});
