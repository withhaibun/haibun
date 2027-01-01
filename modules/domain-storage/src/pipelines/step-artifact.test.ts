import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { RUN_ARTIFACT_FIELD } from "@haibun/core/lib/domains/run-artifact.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { readArtifact, type TArtifactReads } from "./step-artifact.js";

const BYTES = Buffer.from("an artifact");
const RECORD = { [RUN_ARTIFACT_FIELD.id]: "0.1.artifact", [RUN_ARTIFACT_FIELD.mediaType]: MEDIA_TYPE.png, accessLevel: Access.confidential };

/** Reads over a store that returns `records` to the call and a storage that holds `file`, which counts each read of the file's bytes. */
function reads(records: Record<string, unknown>[], file: Buffer | undefined) {
	const counted = { byteReads: 0 };
	const bytes = (): AsyncIterable<Uint8Array> => {
		counted.byteReads++;
		return Readable.from([file]);
	};
	const storage: TArtifactReads["storage"] = { heldArtifact: () => Promise.resolve(file && { size: file.length, bytes }) };
	const store: TArtifactReads["store"] = { readRecords: () => Promise.resolve({ vertices: records, total: records.length, saturated: false, order: [] }) };
	return { ports: { store, storage }, counted };
}

describe("an artifact as its caller reads it", () => {
	it("states the record with its level, the file's size, and the file whole up to the bytes its reader states", async () => {
		const { ports, counted } = reads([RECORD], BYTES);
		const artifact = await readArtifact(ports, "a/path.png");
		expect([artifact?.record, artifact?.size]).toEqual([RECORD, BYTES.length]);
		expect(await artifact?.whole(BYTES.length)).toEqual(BYTES);
		expect([await artifact?.whole(BYTES.length - 1), counted.byteReads], "a larger file isn't read").toEqual([undefined, 1]);
	});

	it("is absent where the call reads no record of the path, and where the file is gone", async () => {
		expect(await readArtifact(reads([], BYTES).ports, "a/path.png")).toBeUndefined();
		expect(await readArtifact(reads([RECORD], undefined).ports, "a/path.png")).toBeUndefined();
	});
});
