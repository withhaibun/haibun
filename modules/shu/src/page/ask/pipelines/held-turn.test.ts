import { describe, expect, it } from "vitest";
import type { TTurnKey } from "@haibun/core/lib/conversation/domains/conversation.js";
import type { THeldTurns } from "../ports.js";
import { heldTurnDelegations, type THeldTurnPorts } from "./held-turn.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const SPAN_MS = 10_000;
const [SESSION, OTHER] = ["conversation-1", "conversation-2"];

/** A page whose time `at` states, which opens keys lasting `SPAN_MS`, gives a read and what the instance and the reader name,
 *  and counts the keys it opened. */
function aPage(at: { now: number }, allowed: { actions: string[] }) {
	const opened: TTurnKey[] = [];
	const ports: THeldTurnPorts = {
		method: stepMethodName("AskingStepper", "openTurn"),
		now: () => at.now,
		givenFor: (turnActions) => ({ reads: Access.confidential, uses: [...turnActions, ...allowed.actions], conversation: true }),
		open: () => {
			const key = { controller: `did:key:z${opened.length}`, expires: new Date(at.now + SPAN_MS).toISOString(), actions: ["LlmStepper:ask"] };
			opened.push(key);
			return Promise.resolve(key);
		},
		delegate: (key, { uses }) => Promise.resolve([{ id: `urn:delegation:${key.controller}`, controller: key.controller, allowedAction: [...uses] }]),
	};
	const turns: THeldTurns = new Map();
	return { ports, opened, turns };
}

describe("the delegations a page sends with its turns", () => {
	it("open a key for a conversation's first turn, and are sent with each later turn of it while they serve", async () => {
		const at = { now: 0 };
		const { ports, opened, turns } = aPage(at, { actions: [] });
		const first = await heldTurnDelegations(turns, SESSION, ports);
		at.now = SPAN_MS / 2;
		expect(await heldTurnDelegations(turns, SESSION, ports), "a later turn, at half the key's span").toBe(first);
		expect(opened).toHaveLength(1);
	});

	it("open another key for another conversation, and each conversation keeps its own", async () => {
		const { ports, opened, turns } = aPage({ now: 0 }, { actions: [] });
		const first = await heldTurnDelegations(turns, SESSION, ports);
		expect(await heldTurnDelegations(turns, OTHER, ports)).not.toBe(first);
		expect(await heldTurnDelegations(turns, SESSION, ports), "the first conversation's, after a question in the second").toBe(first);
		expect(opened).toHaveLength(2);
	});

	it("open another key once less than half the span remains, or once the reader allows another action", async () => {
		const at = { now: 0 };
		const allowed: { actions: string[] } = { actions: [] };
		const { ports, opened, turns } = aPage(at, allowed);
		const first = await heldTurnDelegations(turns, SESSION, ports);
		at.now = SPAN_MS / 2 + 1;
		const second = await heldTurnDelegations(turns, SESSION, ports);
		expect(second, "past half the span").not.toBe(first);
		allowed.actions = ["WebPlaywright:act"];
		const [third] = await heldTurnDelegations(turns, SESSION, ports);
		expect(third?.allowedAction, "the action the reader allowed").toContain("WebPlaywright:act");
		expect(opened).toHaveLength(3);
	});

	it("open another key for a conversation of another stepper", async () => {
		const { ports, opened, turns } = aPage({ now: 0 }, { actions: [] });
		await heldTurnDelegations(turns, SESSION, ports);
		await heldTurnDelegations(turns, SESSION, { ...ports, method: stepMethodName("OtherStepper", "openTurn") });
		expect(opened).toHaveLength(2);
	});

	it("open another key once the page lets the held ones go, as it does after a failed turn", async () => {
		const { ports, opened, turns } = aPage({ now: 0 }, { actions: [] });
		await heldTurnDelegations(turns, SESSION, ports);
		turns.delete(SESSION);
		await heldTurnDelegations(turns, SESSION, ports);
		expect(opened).toHaveLength(2);
	});
});
