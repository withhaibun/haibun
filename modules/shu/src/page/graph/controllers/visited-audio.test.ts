// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { SHU_ATTR } from "../../../domains/elements.js";
import type { TRecordAudio } from "../derivations/record-audio.js";
import { NOT_AUDIO, PLAYBACK, VisitedAudio } from "./visited-audio.js";

const audioOf = (record: string): TRecordAudio => ({ record, file: { id: `${record}.pcm`, label: "File" } });
const pcm = () => new Blob([new Uint8Array(4)], { type: `${MEDIA_TYPE.pcm};rate=24000;channels=1` });
const made: string[] = [];
const revoked: string[] = [];

beforeEach(() => {
	made.length = revoked.length = 0;
	vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
		const url = `blob:${made.length}:${(blob as Blob).type}`;
		made.push(url);
		return url;
	});
	vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => void revoked.push(url));
});
afterEach(() => vi.restoreAllMocks());

/** The audio of a scene over its element, whose browser starts a sound as `play` does. */
function visitedOf(read: (label: string, id: string) => Promise<Blob> = async () => pcm(), play: () => Promise<void> = async () => undefined) {
	const element = document.createElement("audio");
	element.hidden = true;
	const started = vi.spyOn(element, "play").mockImplementation(play);
	vi.spyOn(element, "pause").mockImplementation(() => undefined);
	vi.spyOn(element, "load").mockImplementation(() => undefined);
	const reads: string[] = [];
	const refusals: unknown[] = [];
	const visited = new VisitedAudio({ element: () => element, read: (label, id) => (reads.push(id), read(label, id)), states: (failed) => refusals.push(failed?.cause) });
	return { visited, element, started, reads, refusals };
}

describe("the audio of the record a reader visits", () => {
	it("plays once as the record is visited, in a control named for it", async () => {
		const { visited, element, started, reads } = visitedOf();
		visited.visit(audioOf("cat"));
		visited.visit(audioOf("cat")); // the graph's data changed, and the reader is still at the record
		await vi.waitFor(() => expect(started).toHaveBeenCalledTimes(1));
		expect(reads).toEqual(["cat.pcm"]);
		expect({ hidden: element.hidden, src: element.getAttribute("src"), label: element.getAttribute(SHU_ATTR.ARIA_LABEL) }).toEqual({
			hidden: false,
			src: `blob:0:${MEDIA_TYPE.wav}`,
			label: "Audio of cat",
		});
	});

	it("states its playback until another record is visited, whose audio replaces it", async () => {
		const { visited, element, started } = visitedOf();
		visited.visit(audioOf("cat"));
		await vi.waitFor(() => expect(started).toHaveBeenCalledTimes(1));
		for (const state of [PLAYBACK.playing, PLAYBACK.ended]) {
			element.dispatchEvent(new Event(state));
			expect(element.getAttribute(SHU_ATTR.PLAYBACK)).toBe(state);
		}
		visited.visit(audioOf("dog"));
		expect({ playback: element.getAttribute(SHU_ATTR.PLAYBACK), hidden: element.hidden, revoked }).toEqual({ playback: null, hidden: true, revoked: [made[0]] });
		await vi.waitFor(() => expect(started).toHaveBeenCalledTimes(2));
	});

	it("doesn't play audio whose record the reader left before it was read", async () => {
		let give: (blob: Blob) => void = () => undefined;
		const { visited, started } = visitedOf(() => new Promise((done) => (give = done)));
		visited.visit(audioOf("cat"));
		visited.visit(undefined);
		give(pcm());
		await new Promise((done) => setTimeout(done));
		expect({ made, plays: started.mock.calls.length }).toEqual({ made: [], plays: 0 });
	});

	it("leaves the control to be pressed where the browser starts no sound before a press", async () => {
		const { visited, element, started, refusals } = visitedOf(undefined, async () => Promise.reject(new DOMException("no press yet", "NotAllowedError")));
		visited.visit(audioOf("cat"));
		await vi.waitFor(() => expect(started).toHaveBeenCalled());
		await new Promise((done) => setTimeout(done));
		expect({ hidden: element.hidden, refused: refusals.filter((cause) => cause !== undefined) }).toEqual({ hidden: false, refused: [] });
	});

	it("states why audio isn't played, and reads it again when asked", async () => {
		const { visited, refusals, reads } = visitedOf(async () => new Blob(["x"], { type: MEDIA_TYPE.html }));
		visited.visit(audioOf("cat"));
		await vi.waitFor(() => expect(refusals.at(-1)).toMatchObject({ refused: { issue: NOT_AUDIO } }));
		visited.again();
		expect(reads).toEqual(["cat.pcm", "cat.pcm"]);
	});

	it("releases what it holds at the scene's end", async () => {
		const { visited, started } = visitedOf();
		visited.visit(audioOf("cat"));
		await vi.waitFor(() => expect(started).toHaveBeenCalled());
		visited.visit(undefined);
		expect(revoked).toEqual(made);
	});
});
