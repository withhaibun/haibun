/** The scopes a page offers a reader who allows an agent a step. */
import { describe, expect, it } from "vitest";
import { scopesOffered } from "./grant-scope.js";

const HOUR_MS = 3_600_000;

describe("the scopes of a grant", () => {
	it("begin with the conversation, which is the one chosen first, and include this turn only while it runs", () => {
		const offered = (running: boolean) => scopesOffered({ running, endsAt: 48 * HOUR_MS, now: 0 });
		expect(offered(true)).toEqual(["conversation", "turn", "quarterHour", "hour", "day", "standing"]);
		expect(offered(false)).toEqual(["conversation", "quarterHour", "hour", "day", "standing"]);
	});

	it("leave out a period that outlasts what the page was given, since a grant ends no later than that", () => {
		expect(scopesOffered({ running: false, endsAt: 2 * HOUR_MS, now: 0 })).toEqual(["conversation", "quarterHour", "hour", "standing"]);
	});
});
