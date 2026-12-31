/** The audio of a File as a browser's `audio` element plays it: raw PCM as a WAV file, and every other audio type as it is. */
import { MEDIA_TYPE, isAudioFormat, mediaEssence } from "@haibun/core/lib/domains/media-types.js";
import { wavOfPcm } from "@haibun/core/lib/domains/pcm.js";

/** The playable form of `blob`, or undefined where its media type isn't audio. Refuses PCM whose type states no rate or no channels. */
export async function playableAudio(blob: Blob): Promise<Blob | undefined> {
	if (!isAudioFormat(blob.type)) return undefined;
	return mediaEssence(blob.type) === MEDIA_TYPE.pcm ? new Blob([wavOfPcm(new Uint8Array(await blob.arrayBuffer()), blob.type)], { type: MEDIA_TYPE.wav }) : blob;
}
