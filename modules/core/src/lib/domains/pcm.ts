/**
 * Raw PCM audio (`audio/pcm`) as a WAV file (RIFF WAVE), which a browser plays. The sample rate and the channel count are parameters of the
 * media type, as `audio/pcm;rate=24000;channels=1`, and the samples are signed 16 bit, little endian.
 */
import { LinkRelations } from "./link-relations.js";
import { fieldRefusal } from "./refusal-terms.js";
import { refusalError } from "../transport/domains/rpc-wire.js";

/** The issue of a PCM media type that lacks a parameter its samples need. */
export const PCM_PARAMETER_MISSING = "pcm-parameter-missing";

// C-DECISION: `audio/pcm` is signed 16 bit little endian samples, as the speech endpoints send it; audio/L16 (RFC 2586) is big-endian and isn't this.
const HEADER_BYTES = 44;
const SAMPLE_BYTES = 2;

/** The positive integer the parameter `name` of `mediaType` states. */
function parameterOf(mediaType: string, name: string): number {
	const stated = mediaType
		.split(";")
		.slice(1)
		.map((part) => part.trim().split("="))
		.find(([key]) => key?.toLowerCase() === name)?.[1];
	const value = Number(stated);
	if (!Number.isInteger(value) || value <= 0) throw refusalError(fieldRefusal(LinkRelations.MEDIA_TYPE.rel, PCM_PARAMETER_MISSING), `${mediaType} doesn't state ${name}`);
	return value;
}

/** Returns the WAV file of the PCM `samples`, whose media type is `mediaType`. Refuses a type that states no `rate` or no `channels`. */
export function wavOfPcm(samples: Uint8Array, mediaType: string): Uint8Array<ArrayBuffer> {
	const [rate, channels] = [parameterOf(mediaType, "rate"), parameterOf(mediaType, "channels")];
	const wav = new Uint8Array(HEADER_BYTES + samples.length);
	const view = new DataView(wav.buffer);
	const tag = (offset: number, value: string) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
	tag(0, "RIFF");
	view.setUint32(4, HEADER_BYTES - 8 + samples.length, true);
	tag(8, "WAVEfmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, channels, true);
	view.setUint32(24, rate, true);
	view.setUint32(28, rate * channels * SAMPLE_BYTES, true);
	view.setUint16(32, channels * SAMPLE_BYTES, true);
	view.setUint16(34, SAMPLE_BYTES * 8, true);
	tag(36, "data");
	view.setUint32(40, samples.length, true);
	wav.set(samples, HEADER_BYTES);
	return wav;
}
