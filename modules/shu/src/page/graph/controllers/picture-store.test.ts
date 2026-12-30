import { describe, expect, it, vi } from "vitest";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { LARGEST_PICTURE_PIXELS, NOT_A_RASTER_IMAGE, PICTURE_TOO_LARGE, PICTURES_READ_AT_ONCE, PictureStore, type TPicturePorts, type TPictureSource } from "./picture-store.js";

const source = (id: string, record = "1"): TPictureSource => ({ id, label: "File", record });
const blobOf = (type: string): Blob => new Blob(["x"], { type });
const bitmapOf = (side: number) => ({ width: side, height: side, close: vi.fn() }) as unknown as ImageBitmap;

/** A store over ports that count what it reads and releases, and whose scene asks for the same pictures again at each change, as a placement does. */
function storeOf(read: TPicturePorts["read"], sources: TPictureSource[] = [source("a")], side = 1) {
	const released: ImageBitmap[] = [];
	const reads: string[] = [];
	let kept = sources;
	const ports: TPicturePorts = {
		read: (label, id) => {
			reads.push(id);
			return read(label, id);
		},
		decode: async () => bitmapOf(side),
		released: (bitmap) => released.push(bitmap),
		changed: () => {
			if (reads.length < 20) store.keep(kept);
		},
	};
	const store = new PictureStore(ports);
	const keep = (next: TPictureSource[]) => store.keep((kept = next));
	keep(sources);
	return { store, keep, reads, released };
}
const settled = () => vi.waitFor(() => new Promise((done) => setImmediate(done)));

describe("the scene's picture store", () => {
	it("doesn't make a read that was refused again", async () => {
		const { reads } = storeOf(async () => Promise.reject(new Error("refused")));
		await settled();
		expect(reads).toEqual(["a"]);
	});

	it("doesn't make a read that returns no picture again", async () => {
		const { reads } = storeOf(async () => blobOf(MEDIA_TYPE.plain));
		await settled();
		expect(reads).toEqual(["a"]);
	});

	it("holds no SVG image", async () => {
		const { store } = storeOf(async () => blobOf(MEDIA_TYPE.svg));
		await settled();
		expect(store.bitmap("a")).toBeUndefined();
	});

	it("releases every picture it holds when it ends", async () => {
		const { store, released } = storeOf(async () => blobOf(MEDIA_TYPE.png), [source("a"), source("b")]);
		await settled();
		store.dispose();
		expect(released).toHaveLength(2);
		expect(store.bitmap("a")).toBeUndefined();
	});

	it("states why a File's picture is refused, by its cause", async () => {
		const svg = storeOf(async () => blobOf(MEDIA_TYPE.svg)).store;
		const huge = storeOf(async () => blobOf(MEDIA_TYPE.png), [source("a")], Math.sqrt(LARGEST_PICTURE_PIXELS) + 1).store;
		await settled();
		expect(svg.status("a")).toMatchObject({ status: "refused", refused: { field: LinkRelations.MEDIA_TYPE.rel, issue: NOT_A_RASTER_IMAGE } });
		expect(huge.status("a")).toMatchObject({ status: "refused", refused: { field: LinkRelations.IMAGE.rel, issue: PICTURE_TOO_LARGE } });
	});

	it("reads a File again once its record changes, and releases the picture of the record it was", async () => {
		const { keep, reads, released } = storeOf(async () => blobOf(MEDIA_TYPE.png));
		await settled();
		keep([source("a", "2")]);
		await settled();
		expect(reads).toEqual(["a", "a"]);
		expect(released).toHaveLength(1);
	});

	it("makes refused reads again once they are forgotten, as when the reader's authority changes", async () => {
		const { store, reads } = storeOf(async () => Promise.reject(new Error("refused")));
		await settled();
		store.forgetRefusals();
		await settled();
		expect(reads).toEqual(["a", "a"]);
	});

	it(`reads at most ${PICTURES_READ_AT_ONCE} Files at a time, and none that left`, async () => {
		const ends: Array<(blob: Blob) => void> = [];
		const sources = Array.from({ length: PICTURES_READ_AT_ONCE + 2 }, (_, i) => source(`f${i}`));
		const { store, reads, released } = storeOf(() => new Promise<Blob>((resolve) => ends.push(resolve)), sources);
		expect(reads).toHaveLength(PICTURES_READ_AT_ONCE);
		store.dispose();
		for (const end of ends) end(blobOf(MEDIA_TYPE.png));
		await settled();
		expect(reads).toHaveLength(PICTURES_READ_AT_ONCE);
		expect(released).toEqual([]);
		expect(store.status("f0")).toBeUndefined();
	});

	it("releases the picture of a record that left the graph", async () => {
		const { store, released } = storeOf(async () => blobOf(MEDIA_TYPE.png), [source("a"), source("b")]);
		await settled();
		store.retain((id) => id === "a");
		expect(released).toHaveLength(1);
		expect([store.status("a")?.status, store.status("b")]).toEqual(["held", undefined]);
	});
});
