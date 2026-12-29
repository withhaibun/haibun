/**
 * What a page allows the turns it sends: kept in the page's own store beside its key, so a reload reads it back, each
 * action stated once, and without an action the reader withdrew.
 */
import "fake-indexeddb/auto";
import { describe, it, expect } from "vitest";
import { readKept } from "../../authority/controllers/page-authority-controller.js";
import { TURN_ALLOWANCE_KEPT_AS, allowForTurns, keepDecision, readTurnAllowance, turnAllowance, turnDecisions, withdrawFromTurns } from "../controllers/conversation-controller.js";
import { TURN_DECISIONS_KEPT_AS } from "./turn-allowance.js";
import { PERMISSION_CHANGE, PermissionDecisionSchema, type TPermissionDecision } from "../../../domains/schemas.js";

describe("what a page allows its turns", () => {
	it("is kept in the page's own store, states an action once, and loses what the reader withdraws", async () => {
		expect(await readTurnAllowance(), "empty until the reader allows an action").toEqual([]);
		await allowForTurns("Example:act");
		await allowForTurns("Example:act");
		await allowForTurns("Example:read");
		expect(turnAllowance.get()).toEqual(["Example:act", "Example:read"]);
		expect(await readKept(TURN_ALLOWANCE_KEPT_AS), "kept beside the page's key, so a reload reads it back").toEqual(["Example:act", "Example:read"]);
		await withdrawFromTurns("Example:act");
		expect(turnAllowance.get()).toEqual(["Example:read"]);
		expect(await readKept(TURN_ALLOWANCE_KEPT_AS)).toEqual(["Example:read"]);
	});

	it("keeps each decision on a turn after the ones before it, so a reload states them", async () => {
		const decision = PermissionDecisionSchema.parse({ turn: "turn-1", change: PERMISSION_CHANGE.allow, actions: ["Example:act"], decidedAtTime: "2026-01-01T00:00:00.000Z" });
		await keepDecision(decision);
		await keepDecision({ ...decision, change: PERMISSION_CHANGE.withdraw });
		const changes = (held: unknown) => (held as TPermissionDecision[]).map(({ change }) => change);
		expect(changes(turnDecisions.get())).toEqual(["allow", "withdraw"]);
		expect(changes(await readKept(TURN_DECISIONS_KEPT_AS))).toEqual(["allow", "withdraw"]);
	});
});
