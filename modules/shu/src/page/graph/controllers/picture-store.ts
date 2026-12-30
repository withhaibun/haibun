/**
 * The pictures a scene draws: the decoded bitmap of the File of each placed record, read through the File's content link under the reader's
 * authority, a few at a time. Each File has one status: its picture is being read, held, or refused with its cause. A refused read is made again
 * only once the File's record or the reader's authority changes. A bitmap is released when its record leaves or the scene ends. The store holds
 * bitmaps alone; how a picture is drawn is the scene's.
 */
import { isRasterImage } from "@haibun/core/lib/domains/media-types.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { fieldRefusal, type TCausedRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { carriedRefusal, refusalError } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { pageAuthorityPort } from "../../root.js";

/** The most Files read at one time. */
export const PICTURES_READ_AT_ONCE = 4;
/** The most pixels a decoded picture holds. */
export const LARGEST_PICTURE_PIXELS = 4096 * 4096;
/** The issue of a File whose media type isn't that of a raster image. */
export const NOT_A_RASTER_IMAGE = "not-a-raster-image";
/** The issue of a picture that decodes to more pixels than the store holds. */
export const PICTURE_TOO_LARGE = "picture-too-large";
/** The control of a refusal that reads the refused pictures again. */
export const READ_PICTURES_AGAIN = "Read the pictures again";

/** A File a picture is read from: its id, its type, and the version of its record, which changes when the record does. */
export type TPictureSource = { readonly id: string; readonly label: string; readonly record: string };
export type TPicturePorts = {
	/** Reads a File's bytes under the reader's authority. */
	read: (label: string, id: string) => Promise<Blob>;
	decode: (blob: Blob) => Promise<ImageBitmap>;
	/** Frees what a drawing made of a bitmap, before the store closes it. */
	released: (bitmap: ImageBitmap) => void;
	/** A read ended, or refused pictures are to be read again. */
	changed: () => void;
};
export type TPictureStatus = { status: "reading" } | { status: "held"; bitmap: ImageBitmap } | ({ status: "refused"; error: string } & Partial<TCausedRefusal>);

/** Calls `listener` each time the reader's authority changes. Returns the call that stops it. */
export const onReaderAuthorityChanged = (listener: () => void): (() => void) => pageAuthorityPort().changed(listener);

type TEntry = { readonly source: TPictureSource; state: TPictureStatus };

export class PictureStore {
	readonly #entries = new Map<string, TEntry>();
	readonly #queue: TEntry[] = [];
	#reading = 0;

	constructor(private readonly ports: TPicturePorts) {}

	/** Holds the pictures of `sources` and of no other File: releases what left, and reads what is new or whose record changed. */
	keep(sources: readonly TPictureSource[]): void {
		const wanted = new Map(sources.map((source) => [source.id, source]));
		for (const [id, { source }] of this.#entries) if (wanted.get(id)?.record !== source.record) this.#drop(id);
		for (const source of wanted.values()) {
			if (this.#entries.has(source.id)) continue;
			const entry: TEntry = { source, state: { status: "reading" } };
			this.#entries.set(source.id, entry);
			this.#queue.push(entry);
		}
		this.#pump();
	}

	/** Releases the pictures of the Files that `has` doesn't hold. */
	retain(has: (id: string) => boolean): void {
		for (const id of this.#entries.keys()) if (!has(id)) this.#drop(id);
	}

	/** The status of a File's picture, undefined where the store wasn't asked for it. */
	status(id: string): TPictureStatus | undefined {
		return this.#entries.get(id)?.state;
	}

	bitmap(id: string): ImageBitmap | undefined {
		const state = this.status(id);
		return state?.status === "held" ? state.bitmap : undefined;
	}

	/** Each refused File with why. */
	refusals(): Array<{ id: string } & Extract<TPictureStatus, { status: "refused" }>> {
		return [...this.#entries].flatMap(([id, { state }]) => (state.status === "refused" ? [{ id, ...state }] : []));
	}

	// C-DECISION: a change of the reader's authority makes the refused reads again and keeps the held pictures, as the graph keeps the records it read.
	/** Forgets the refused reads, so the next `keep` makes them again, since what the reader may read changed or the reader asked. */
	forgetRefusals(): void {
		const refused = this.refusals();
		for (const { id } of refused) this.#entries.delete(id);
		if (refused.length > 0) this.ports.changed();
	}

	/** Releases every picture. A read still under way has its picture closed as it ends. */
	dispose(): void {
		this.#queue.length = 0;
		for (const id of this.#entries.keys()) this.#drop(id);
	}

	#drop(id: string): void {
		const state = this.status(id);
		this.#entries.delete(id);
		if (state?.status !== "held") return;
		this.ports.released(state.bitmap);
		state.bitmap.close();
	}

	#pump(): void {
		while (this.#reading < PICTURES_READ_AT_ONCE) {
			const entry = this.#queue.shift();
			if (entry === undefined) return;
			if (this.#entries.get(entry.source.id) !== entry) continue;
			this.#reading++;
			void this.#read(entry).finally(() => {
				this.#reading--;
				this.#pump();
			});
		}
	}

	async #read(entry: TEntry): Promise<void> {
		const { id, label } = entry.source;
		const current = (): boolean => this.#entries.get(id) === entry;
		try {
			const bitmap = await this.#decoded(await this.ports.read(label, id));
			if (!current()) return bitmap.close();
			entry.state = { status: "held", bitmap };
		} catch (err) {
			if (!current()) return;
			entry.state = { status: "refused", error: errorDetail(err), ...carriedRefusal(err) };
		}
		this.ports.changed();
	}

	async #decoded(blob: Blob): Promise<ImageBitmap> {
		if (!isRasterImage(blob.type)) throw refusalError(fieldRefusal(LinkRelations.MEDIA_TYPE.rel, NOT_A_RASTER_IMAGE), `${blob.type} isn't a raster image`);
		const bitmap = await this.ports.decode(blob);
		const pixels = bitmap.width * bitmap.height;
		if (pixels <= LARGEST_PICTURE_PIXELS) return bitmap;
		bitmap.close();
		throw refusalError(fieldRefusal(LinkRelations.IMAGE.rel, PICTURE_TOO_LARGE), `the picture has ${pixels} pixels, and the most a picture holds is ${LARGEST_PICTURE_PIXELS}`);
	}
}
