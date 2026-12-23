// What a device lists of the actualities it holds is read from the records of their features, which the device returns with each edge
// stated as the reference a read states for it.
import { describe, it, expect } from "vitest";
import { referenceTo } from "@haibun/core/lib/records/domains/unit.js";
import { SEQ_PATH_LABEL } from "@haibun/core/lib/domains/resources.js";
import { EVENT_TYPE } from "@haibun/core/lib/domains/protocol.js";
import { actualityFeatureOf } from "@haibun/core/lib/seq-path.js";
import type { TCachedGraph } from "../ports.js";
import { actualitiesHeld } from "./actualities.js";

const KEY = "1700000020000";
const FEATURE = actualityFeatureOf({ key: KEY, featureNum: 1 });

/** A graph that returns the records of one feature as a device returns them. */
const deviceReturning = (vertices: Record<string, unknown>[]): TCachedGraph => ({ readRecords: () => Promise.resolve({ vertices }) }) as unknown as TCachedGraph;

describe("the actualities a device lists", () => {
	it("names an actuality whose feature record states its position as references", async () => {
		const feature = {
			id: `${FEATURE}.0`,
			stepText: "a placed one",
			actionStatus: "passed",
			accessLevel: "private",
			level: "info",
			actualityLevel: EVENT_TYPE.feature,
			generatedAtTime: new Date(20000).toISOString(),
			isPartOf: [referenceTo(SEQ_PATH_LABEL, `${FEATURE}`)],
			precededBy: [referenceTo(SEQ_PATH_LABEL, `${FEATURE}.0`)],
		};
		expect((await actualitiesHeld([{ store: deviceReturning([feature]) }])).map((one) => one.ran?.features)).toEqual([["a placed one"]]);
	});
});
