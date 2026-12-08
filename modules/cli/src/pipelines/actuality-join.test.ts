import { describe, expect, it } from "vitest";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/seq-path.js";
import { actualityDifferences } from "./actuality-join.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const DIGEST = { sources: "a" };
const own = (status: string, digest: unknown) => ({
	accessLevel: Access.private,
	[SEQ_PATH_FIELD.actualityLevel]: "actuality",
	[SEQ_PATH_FIELD.actionStatus]: status,
	[SEQ_PATH_FIELD.digest]: JSON.stringify(digest),
});
const feature = (path: string, status: string) => ({
	accessLevel: Access.private,
	[SEQ_PATH_FIELD.actualityLevel]: "feature",
	[SEQ_PATH_FIELD.path]: path,
	[SEQ_PATH_FIELD.actionStatus]: status,
});

describe("the differences of an actuality's records from its actualities file's line", () => {
	const recorded = { actuality: { status: "passed", digest: DIGEST }, features: { "/a.feature": "passed" } };

	it("are none where the outcomes and the digest match, and where no level was written", () => {
		expect(actualityDifferences([own("passed", DIGEST), feature("/a.feature", "passed")], recorded)).toEqual([]);
		expect(actualityDifferences([], recorded)).toEqual([]);
	});

	it("state a differing outcome of the actuality or a feature, a differing digest and a feature the file doesn't hold", () => {
		const found = actualityDifferences([own("failed", { sources: "b" }), feature("/a.feature", "failed"), feature("/b.feature", "passed")], recorded);
		expect(found).toHaveLength(4);
		expect(found.join("\n")).toMatch(/the actuality ended failed in the records and passed/);
		expect(found.join("\n")).toMatch(/digest in the records isn't the digest/);
		expect(found.join("\n")).toMatch(/the feature \/b.feature ended passed in the records and isn't held/);
	});
});
