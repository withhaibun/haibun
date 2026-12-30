import { describe, expect, it } from "vitest";
import { MEDIA_TYPE } from "./media-types.js";
import { PCM_PARAMETER_MISSING, wavOfPcm } from "./pcm.js";
import { fileDataParts } from "./media-object.js";
import { LinkRelations } from "./link-relations.js";

const SAMPLES = new Uint8Array([1, 0, 2, 0]);
const refused = (mediaType: string) =>
	expect(() => wavOfPcm(SAMPLES, mediaType)).toThrow(
		expect.objectContaining({ refused: expect.objectContaining({ field: LinkRelations.MEDIA_TYPE.rel, issue: PCM_PARAMETER_MISSING }) }),
	);

describe("raw PCM as a WAV file", () => {
	it("states the rate and the channels of the media type in its header", () => {
		const wav = wavOfPcm(SAMPLES, `${MEDIA_TYPE.pcm};rate=16000;channels=2`);
		const view = new DataView(wav.buffer);
		expect([view.getUint16(22, true), view.getUint32(24, true), view.getUint32(28, true), view.getUint32(40, true)]).toEqual([2, 16000, 64000, SAMPLES.length]);
		expect(wav.slice(44)).toEqual(SAMPLES);
	});

	it("refuses a type that states no rate or no channels", () => {
		refused(MEDIA_TYPE.pcm);
		refused(`${MEDIA_TYPE.pcm};rate=24000`);
		refused(`${MEDIA_TYPE.pcm};channels=1`);
	});

	it("keeps the parameters of a data: URL's media type", () => {
		expect(fileDataParts(`data:${MEDIA_TYPE.pcm};rate=24000;channels=1;base64,AAAA`).encodingFormat).toBe(`${MEDIA_TYPE.pcm};rate=24000;channels=1`);
	});
});
