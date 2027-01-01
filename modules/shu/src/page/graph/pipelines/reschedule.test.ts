import { PAGE_AGAIN } from "../../domains/refusal.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { describe, expect, it } from "vitest";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { RECORD_REL, type TCallLink } from "@haibun/core/lib/domains/hypermedia.js";
import type { TIndividualWithEdges } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import type { TCallOutcome } from "../../pipelines/call-step.js";
import { unofferedEditRefusal, unreadRescheduleRefusal, writeReschedule, type TRescheduleScope } from "./reschedule.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

/** A record's read whose links are `links`. */
const readWith = (links: Record<string, TCallLink>): TCallOutcome<TIndividualWithEdges> => ({
	ok: true,
	value: {
		vertex: { _links: links, accessLevel: Access.confidential },
		edges: [],
		incomingCount: { total: 0, saturated: false },
		stale: { invalidation: null },
		corrected: { correction: null },
		modelDerived: { verdict: VERDICT.refuted },
		taskStates: { tasks: [] },
	},
});
const EDIT: TCallLink = { method: stepMethodName("AppStepper", "writeRecord"), params: { label: "Task", id: "t1" } };
const SHIFTED = { startedAtTime: "2026-01-02", endedAtTime: "2026-01-03" };

/** A scope whose reads return `read` and whose calls are recorded in `followed`. */
function scopeOf(read: TCallOutcome<TIndividualWithEdges>): { scope: TRescheduleScope; followed: TCallLink[] } {
	const followed: TCallLink[] = [];
	const scope: TRescheduleScope = {
		read: () => Promise.resolve(read),
		follow: (link) => {
			followed.push(link);
			return Promise.resolve({});
		},
	};
	return { scope, followed };
}

describe("writeReschedule", () => {
	it("writes the fields through the call the record states under edit, keeping the call's own params", async () => {
		const { scope, followed } = scopeOf(readWith({ [RECORD_REL.edit]: EDIT }));
		await writeReschedule(scope, [{ label: "Task", id: "t1", data: SHIFTED }]);
		expect(followed).toEqual([{ ...EDIT, params: { label: "Task", id: "t1", data: { ...SHIFTED, accessLevel: Access.confidential } } }]);
	});

	it("refuses a record that doesn't state an edit call, naming it, and doesn't call a step", async () => {
		const { scope, followed } = scopeOf(readWith({ [RECORD_REL.self]: { method: stepMethodName("AppStepper", "read") } }));
		await expect(writeReschedule(scope, [{ label: "Task", id: "t1", data: SHIFTED }])).rejects.toThrow(unofferedEditRefusal("Task", "t1"));
		expect(followed).toEqual([]);
	});

	it("refuses a record whose read is refused, with the read's refusal", async () => {
		const { scope } = scopeOf({ ok: false, refusal: { error: "not held at this level", remedy: PAGE_AGAIN } });
		await expect(writeReschedule(scope, [{ label: "Task", id: "t1", data: SHIFTED }])).rejects.toThrow(unreadRescheduleRefusal("Task", "t1", "not held at this level"));
	});
});
