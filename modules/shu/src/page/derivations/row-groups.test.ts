import { describe, expect, it } from "vitest";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";
import { RECORDED_STATUS } from "@haibun/core/lib/domains/protocol.js";
import { groupHeadingOf, UNSTATED_GROUP } from "./row-groups.js";

describe("the heading of a group of rows", () => {
	it("names a schema.org status by its word, and a scheme's status with the word of the status it matches", () => {
		expect(groupHeadingOf(ACTION_STATUS.completed)).toBe("completed");
		expect(groupHeadingOf(RECORDED_STATUS.stopped)).toBe(`${RECORDED_STATUS.stopped} · failed`);
	});

	it("names any other value by its text, a list by each of its values, and an absent value as unstated", () => {
		expect(groupHeadingOf("Oslo")).toBe("Oslo");
		expect(groupHeadingOf(["Oslo", "Bergen"])).toBe("Oslo, Bergen");
		for (const absent of [undefined, null, "", []]) expect(groupHeadingOf(absent)).toBe(UNSTATED_GROUP);
	});
});
