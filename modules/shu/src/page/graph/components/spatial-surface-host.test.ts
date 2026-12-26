import { DEFAULT_BORDERS } from "../domains/borders.js";
import { describe, expect, it, vi } from "vitest";
import { INITIAL_PALETTE } from "./scene-theme.js";
import { SpatialSurfaceHost, type ISpatialSurface, type TSpatialSurfaceFrame } from "./spatial-surface-host.js";

function makeFakeSurface(tag: string): ISpatialSurface & { clear: ReturnType<typeof vi.fn>; refresh: ReturnType<typeof vi.fn> } {
	const frame: TSpatialSurfaceFrame = {
		places: new Map([["n1", { x: 1, y: 2, z: tag === "globe" ? 120 : 0 }]]),
		legend: { cells: [], omittedCells: 0, attribution: "Natural Earth" },
		summary: `${tag} summary`,
		backdrop: [],
		hasPickableShapes: tag === "map",
	};
	return { refresh: vi.fn(() => frame), pickShape: tag === "map" ? vi.fn(() => "region-1") : undefined, labels: () => [], clear: vi.fn<() => void>() };
}

describe("SpatialSurfaceHost", () => {
	it("holds awaiting while lazily loading, switches surfaces cleanly, and clears on teardown", async () => {
		let resolveMap!: (s: ISpatialSurface) => void;
		let resolveGlobe!: (s: ISpatialSurface) => void;
		const mapSurface = makeFakeSurface("map");
		const globeSurface = makeFakeSurface("globe");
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

		resolveMap(mapSurface);
		await Promise.resolve();
		await Promise.resolve();
		expect(host.awaiting).toBe(false);
		expect(onMapLoaded).toHaveBeenCalledTimes(1);

		const input = { nodes: [], edges: [], catalog: { typeMeta: () => undefined }, palette: INITIAL_PALETTE, borders: DEFAULT_BORDERS, selectedId: null, xrPresenting: false };
		expect(host.refresh(() => input)?.summary).toBe("map summary");
		expect(host.summary).toBe("map summary");
		expect(host.pickShape(1, 2)).toBe("region-1");

		const onGlobeLoaded = vi.fn<() => void>();
		host.activate("globe", onGlobeLoaded);
		expect(mapSurface.clear).toHaveBeenCalledTimes(1);
		expect(host.awaiting).toBe(true);
		expect(host.summary).toBeUndefined();

		resolveGlobe(globeSurface);
		await Promise.resolve();
		await Promise.resolve();
		expect(host.awaiting).toBe(false);
		expect(onGlobeLoaded).toHaveBeenCalledTimes(1);
		expect(host.refresh(() => input)?.summary).toBe("globe summary");
		expect(host.pickShape(1, 2)).toBeUndefined();

		host.activate(undefined, vi.fn<() => void>());
		expect(globeSurface.clear).toHaveBeenCalledTimes(1);
		expect(host.awaiting).toBe(false);

		host.clear();
		expect(mapSurface.clear).toHaveBeenCalledTimes(2);
		expect(globeSurface.clear).toHaveBeenCalledTimes(2);
	});

	it("does not invoke onLoaded if the reader left the surface before its chunk resolved", async () => {
		let resolveGlobe!: (s: ISpatialSurface) => void;
		const host = new SpatialSurfaceHost({
			map: () => Promise.resolve(makeFakeSurface("map")),
			globe: () =>
				new Promise((resolve) => {
					resolveGlobe = resolve;
				}),
		});
		const onLoaded = vi.fn<() => void>();
		host.activate("globe", onLoaded);
		host.activate(undefined, vi.fn<() => void>());
		resolveGlobe(makeFakeSurface("globe"));
		await Promise.resolve();
		await Promise.resolve();
		expect(onLoaded).not.toHaveBeenCalled();
		expect(host.awaiting).toBe(false);
	});
});
