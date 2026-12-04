import { describe, expect, it } from "vitest";
import { recallRefusal } from "./recall.js";

const TAG = { label: "Tagging", id: "t1" };
const READER = "did:example:reader";

describe("who may remove an attributed record", () => {
	it("lets whoever made it and the instance acting as itself remove it, and refuses another caller", () => {
		expect(recallRefusal(TAG, [READER], { root: false, controller: READER })).toBeUndefined();
		expect(recallRefusal(TAG, [READER], { root: true })).toBeUndefined();
		expect(recallRefusal(TAG, [READER], { root: false, controller: "did:example:other" })).toContain("Recall it by stating its invalidatedAtTime");
		expect(recallRefusal(TAG, [READER], undefined)).toContain("a caller that didn't prove a key");
	});

	it("removes a record without an attribution as any record is removed", () => {
		expect(recallRefusal(TAG, [], { root: false, controller: "did:example:other" })).toBeUndefined();
	});
});
