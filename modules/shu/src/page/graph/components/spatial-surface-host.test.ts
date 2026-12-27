import { ISO_BORDERS } from "../domains/borders.js";
import { EQUIRECTANGULAR } from "../domains/projections.js";
import { describe, expect, it, vi } from "vitest";
import { INITIAL_PALETTE } from "./scene-theme.js";
import { SpatialSurfaceHost, type ISpatialSurface, type TGround, type TSpatialSurfaceDrawInput, type TSpatialSurfaceFrame } from "./spatial-surface-host.js";

function makeFakeSurface(
	tag: string,
): ISpatialSurface & { leave: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn>; place: ReturnType<typeof vi.fn>; drawn: ReturnType<typeof vi.fn> } {
	const drawn = vi.fn<() => void>();
	const frame: TSpatialSurfaceFrame = {
		draw: drawn,
		places: new Map([["n1", { x: 1, y: 2, z: tag === "globe" ? 120 : 0 }]]),
		legend: { cells: [], omittedCells: 0, attribution: "Natural Earth" },
		summary: `${tag} summary`,
		backdrop: [],
		...(tag === "map" && { shapeAt: () => "region-1" }),
	};
	return { place: vi.fn(() => frame), drawn, labels: () => [], leave: vi.fn<() => void>(), clear: vi.fn<() => void>() };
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
		expect(host.place(() => input)?.summary).toBe("map summary");
		expect(host.summary).toBe("map summary");
		expect([mapSurface.drawn.mock.calls.length, host.pickShape(1, 2)], "a reader points at what is drawn").toEqual([0, undefined]);
		host.draw();
		expect(mapSurface.drawn).toHaveBeenCalledTimes(1);
		expect(host.pickShape(1, 2)).toBe("region-1");

		const onGlobeLoaded = vi.fn<() => void>();
		host.activate("globe", onGlobeLoaded);
		expect(host.awaiting).toBe(true);
		host.draw();
		expect(host.summary).toBeUndefined();

		resolveGlobe({ surface: globeSurface, ground });
		await Promise.resolve();
		await Promise.resolve();
		expect(host.awaiting).toBe(false);
		expect(onGlobeLoaded).toHaveBeenCalledTimes(1);
		expect(host.place(() => input)?.summary).toBe("globe summary");
		expect([mapSurface.leave.mock.calls.length, host.pickShape(1, 2)], "the picture keeps the map until the globe is drawn").toEqual([0, "region-1"]);
		host.draw();
		expect([mapSurface.leave.mock.calls.length, ground.leave.mock.calls.length, globeSurface.drawn.mock.calls.length], "the basemap stays for the globe").toEqual([1, 0, 1]);
		expect(host.pickShape(1, 2)).toBeUndefined();

		host.activate(undefined, vi.fn<() => void>());
		host.draw();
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

	it("ends the wait for a surface whose code doesn't load, lets the basemap go out, and asks for the code once", async () => {
		const [ground, onError, onEnded] = [fakeGround(), vi.fn<(cause: unknown) => void>(), vi.fn<() => void>()];
		const globe = vi.fn<() => Promise<TLoaded>>(() => Promise.reject(new Error("not served")));
		const host = new SpatialSurfaceHost({ map: () => Promise.resolve({ surface: makeFakeSurface("map"), ground }), globe }, onError);
		host.activate("map", vi.fn<() => void>());
		await vi.waitFor(() => expect(host.awaiting).toBe(false));
		host.place(() => ({}) as TSpatialSurfaceDrawInput);
		host.draw();
		host.activate("globe", onEnded);
		expect(host.awaiting).toBe(true);
		await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
		await vi.waitFor(() => expect(onEnded, "the scene lays its records out without the surface").toHaveBeenCalledTimes(1));
		expect(host.awaiting).toBe(false);
		host.draw();
		expect(ground.leave).toHaveBeenCalledTimes(1);
		host.activate("globe", onEnded);
		expect([globe.mock.calls.length, host.awaiting]).toEqual([1, false]);
	});

	it("doesn't draw a surface that arrives after the scene's end", async () => {
		let resolveMap!: (loaded: TLoaded) => void;
		const loading = new Promise<TLoaded>((resolve) => {
			resolveMap = resolve;
		});
		const host = new SpatialSurfaceHost({ map: () => loading, globe: () => loading });
		const onLoaded = vi.fn<() => void>();
		host.activate("map", onLoaded);
		host.clear();
		resolveMap({ surface: makeFakeSurface("map"), ground: fakeGround() });
		await new Promise((resolve) => setTimeout(resolve));
		expect(onLoaded).not.toHaveBeenCalled();
	});
});
