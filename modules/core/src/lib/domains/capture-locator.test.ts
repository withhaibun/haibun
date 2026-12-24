import { describe, expect, it } from "vitest";
import { resolve } from "node:path";
import { artifactFileOf, artifactPathOf, artifactRootOf, notAnArtifactFileRefusal } from "./capture-locator.js";

const OPTIONS = { DEST: "default" };
const ROOT = resolve(artifactRootOf(OPTIONS));

describe("the artifact path of a file", () => {
	it("starts with its actuality's directory, encodes each segment, and names the file it was built from", () => {
		const file = `${ROOT}/1797348830831/featn-1-Tasks/file/a (100%) "report" #1?é.pdf`;
		const path = artifactPathOf(OPTIONS, file);
		expect(path).toBe("1797348830831/featn-1-Tasks/file/a%20%28100%25%29%20%22report%22%20%231%3F%C3%A9.pdf");
		expect(new URL(`https://site.example/artifacts/${path}`).pathname, "an address holds the path as it is").toBe(`/artifacts/${path}`);
		expect(artifactFileOf(OPTIONS, path)).toBe(file);
	});

	it("isn't given to a file outside the artifact directory, or to the directory itself", () => {
		for (const file of ["/etc/passwd", `${ROOT}/../other/x.png`, ROOT]) expect(() => artifactPathOf(OPTIONS, file), file).toThrow(notAnArtifactFileRefusal(resolve(file), ROOT));
	});
});
