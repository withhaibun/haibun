import { describe, expect, it } from "vitest";
import type { TTurnKey } from "@haibun/core/lib/conversation/domains/conversation.js";
import type { THeldTurnHolder } from "../ports.js";
import { heldTurnDelegation, type THeldTurnPorts } from "./held-turn.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const SPAN_MS = 10_000;

/** A page whose time `at` states, which opens keys lasting `SPAN_MS`, grants a read and what the instance and the reader name,
 *  and counts the keys it opened. */
function aPage(at: { now: number }, allowed: { actions: string[] }) {
	const opened: TTurnKey[] = [];
	const ports: THeldTurnPorts = {
		method: stepMethodName("AskingStepper", "openTurn"),
		now: () => at.now,
		wantedFor: (turnActions) => [`Read:${Access.private}`, ...turnActions, ...allowed.actions],
		open: () => {
			const key = { controller: `did:key:z${opened.length}`, expires: new Date(at.now + SPAN_MS).toISOString(), actions: ["LlmStepper:ask"] };
			opened.push(key);
			return Promise.resolve(key);
		},
		delegate: (key, wanted) => Promise.resolve({ id: `urn:delegation:${key.controller}`, controller: key.controller, allowedAction: [...wanted] }),
	};
	const holder: THeldTurnHolder = {};
	return { ports, opened, holder };
}

describe("the delegation a page sends with its turns", () => {
	it("opens a key for the first turn, and sends the delegation to it with each later turn while it serves", async () => {
		const at = { now: 0 };
		const { ports, opened, holder } = aPage(at, { actions: [] });
		const first = await heldTurnDelegation(holder, ports);
		at.now = SPAN_MS / 2;
		expect(await heldTurnDelegation(holder, ports), "a later turn, at half the key's span").toBe(first);
		expect(opened).toHaveLength(1);
	});

	it("opens another key once less than half the span remains, or once the reader allows another action", async () => {
		const at = { now: 0 };
		const allowed: { actions: string[] } = { actions: [] };
		const { ports, opened, holder } = aPage(at, allowed);
		const first = await heldTurnDelegation(holder, ports);
		at.now = SPAN_MS / 2 + 1;
		const second = await heldTurnDelegation(holder, ports);
		expect(second, "past half the span").not.toBe(first);
		allowed.actions = ["WebPlaywright:act"];
		const third = await heldTurnDelegation(holder, ports);
		expect(third.allowedAction, "the action the reader allowed").toContain("WebPlaywright:act");
		expect(opened).toHaveLength(3);
	});

	it("opens another key for a conversation of another stepper", async () => {
		const { ports, opened, holder } = aPage({ now: 0 }, { actions: [] });
		await heldTurnDelegation(holder, ports);
		await heldTurnDelegation(holder, { ...ports, method: stepMethodName("OtherStepper", "openTurn") });
		expect(opened).toHaveLength(2);
	});

	it("opens another key once the page lets the held one go, as it does after a failed turn", async () => {
		const at = { now: 0 };
		const { ports, opened, holder } = aPage(at, { actions: [] });
		await heldTurnDelegation(holder, ports);
		holder.turn = undefined;
		await heldTurnDelegation(holder, ports);
		expect(opened).toHaveLength(2);
	});
});
