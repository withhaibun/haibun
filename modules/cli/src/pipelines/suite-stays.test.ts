import { describe, expect, it } from "vitest";
import { suiteStays } from "./suite.js";

describe("whether a suite's supervisor keeps serving", () => {
	it("stays where HAIBUN_STAY is always, stays after a failure where it is failure, and ends otherwise", () => {
		expect(suiteStays({ HAIBUN_STAY: "always" }, true)).toBe(true);
		expect(suiteStays({ HAIBUN_STAY: "failure" }, false)).toBe(true);
		expect(suiteStays({ HAIBUN_STAY: "failure" }, true)).toBe(false);
		expect(suiteStays({}, false)).toBe(false);
	});
});
