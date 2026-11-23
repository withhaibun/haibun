/** An event's secret values, obscured wherever the event states them. */
import { describe, expect, it } from "vitest";
import { EVENT_KIND, EVENT_TYPE, LIFECYCLE_STAGE, type THaibunEvent } from "../../domains/protocol.js";
import { OBSCURED_VALUE } from "../domains/secrets.js";
import { obscuredEvent } from "./obscured.js";

const SECRET = "s3cret-value";

describe("an obscured event", () => {
	it("obscures a secret in a step's line and its error, as a call's stated values are in its line", () => {
		const event = {
			id: "0.1.1.1",
			timestamp: 0,
			source: "haibun",
			level: "info",
			kind: EVENT_KIND.lifecycle,
			type: EVENT_TYPE.step,
			stage: LIFECYCLE_STAGE.end,
			in: `set token to "${SECRET}"`,
			error: `refused "${SECRET}"`,
		} as THaibunEvent;
		const obscured = JSON.stringify(obscuredEvent(event, [SECRET]));
		expect(obscured).not.toContain(SECRET);
		expect(obscured).toContain(OBSCURED_VALUE);
	});
});
