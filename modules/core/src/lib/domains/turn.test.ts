/** The turn of what two models each wrote is the limit of both, with the agents of each and every action that either's statement states a person confirms. */
import { describe, expect, it } from "vitest";
import { Access } from "./resources.js";
import { turnOfBoth, TurnSchema } from "./turn.js";

describe("the turn of what two models wrote", () => {
	const [DELETES, SENDS] = ["GraphStepper:delete", "MailStepper:send"];
	const turn = (agent: string, ...confirming: string[]) => TurnSchema.parse({ ceiling: Access.confidential, agents: [agent], ...(confirming.length === 0 ? {} : { confirming }) });
	it("states each action a person confirms under either, once", () => {
		expect(turnOfBoth(turn("one", DELETES), turn("two", SENDS, DELETES))).toEqual(
			TurnSchema.parse({ ceiling: Access.confidential, agents: ["one", "two"], confirming: [DELETES, SENDS] }),
		);
		expect(turnOfBoth(turn("one"), turn("two", SENDS)).confirming).toEqual([SENDS]);
	});
	it("states none where neither does", () => {
		expect(turnOfBoth(turn("one"), turn("two"))).not.toHaveProperty("confirming");
	});
});
