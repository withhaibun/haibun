import { describe, expect, it } from "vitest";
import { base64Octets } from "./base64.js";
import { FileDataSchema, fileDataBlob, fileDataParts, recordedFileData } from "./media-object.js";
import { MEDIA_TYPE } from "./media-types.js";

const NOTE = "# What I found\nCafé, 100%, a, b";
const AS_TEXT = `data:${MEDIA_TYPE.markdown},# What I found\nCafé, 100%, a, b`.replace("%", "%25").replace("#", "%23").replace("\n", "%0A");
const textOf = (data: string) => new TextDecoder().decode(base64Octets(fileDataParts(data).base64));

describe("a file's data", () => {
	it("is a data: URL whose bytes are stated as percent-encoded text or in base64, as RFC 2397 has both", async () => {
		expect(FileDataSchema.parse(AS_TEXT)).toBe(AS_TEXT);
		expect(fileDataParts(AS_TEXT).encodingFormat).toBe(MEDIA_TYPE.markdown);
		expect(textOf(AS_TEXT)).toBe(NOTE);
		const inBase64 = `data:${MEDIA_TYPE.markdown};base64,${fileDataParts(AS_TEXT).base64}`;
		expect(textOf(inBase64)).toBe(NOTE);
		expect(await fileDataBlob(AS_TEXT).text()).toBe(NOTE);
	});

	it("holds each octet that text states by its percent-encoding, also one that isn't UTF-8", () => {
		expect([...base64Octets(fileDataParts(`data:${MEDIA_TYPE.pcm},%00%FFa`).base64)]).toEqual([0, 255, 97]);
	});

	it("is recorded by its media type and its size in bytes in either form", () => {
		const size = new TextEncoder().encode(NOTE).length;
		expect(recordedFileData(AS_TEXT)).toBe(`a ${MEDIA_TYPE.markdown} file of ${size} bytes`);
		expect(recordedFileData(`data:${MEDIA_TYPE.markdown};base64,${fileDataParts(AS_TEXT).base64}`)).toBe(recordedFileData(AS_TEXT));
	});

	it.each([
		["a line break", `data:${MEDIA_TYPE.markdown},one\ntwo`],
		["a number sign, which starts a URL's fragment", `data:${MEDIA_TYPE.markdown},# one`],
		["a percent sign that encodes nothing", `data:${MEDIA_TYPE.markdown},100% done`],
		["no media type", "data:,one"],
		["text outside base64", `data:${MEDIA_TYPE.markdown};base64,one two`],
	])("is refused with %s, and the refusal states a form that is accepted", (_what, data) => {
		const { error } = FileDataSchema.safeParse(data);
		const example = /data:\S+/.exec(error?.issues[0]?.message ?? "")?.[0] ?? "";
		expect(FileDataSchema.safeParse(example).success, error?.issues[0]?.message).toBe(true);
	});
});
