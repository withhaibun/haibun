/** A peer space's statuses, held to their table, and over seeded random sequences of events. */
import { describe, expect, it } from "vitest";
import { assertTable, pickWith, runSequences, staying } from "@haibun/core/lib/test/machine-table.js";
import { SPACE_STATUS, type TSpaceStatus } from "../domains/peer-space.js";
import { peerSpaceTransition, SPACE_EVENT, type TSpaceEvent } from "./peer-space.js";

const EVENTS = Object.values(SPACE_EVENT);
type TType = TSpaceEvent["type"];
const { provisioned, starting, serving, stopping, stopped } = SPACE_STATUS;

const TABLE: Record<TSpaceStatus, Record<TType, TSpaceStatus>> = {
	[provisioned]: staying(EVENTS, provisioned, { start: starting }),
	[starting]: staying(EVENTS, starting, { served: serving, exited: stopped }),
	[serving]: staying(EVENTS, serving, { stop: stopping, exited: stopped }),
	[stopping]: staying(EVENTS, stopping, { exited: stopped }),
	[stopped]: staying(EVENTS, stopped, { start: starting }),
};

describe("a peer space's statuses", () => {
	it("move as the table states", () => {
		const at = { [provisioned]: provisioned, [starting]: starting, [serving]: serving, [stopping]: stopping, [stopped]: stopped };
		assertTable(TABLE, at, { events: EVENTS, statusOf: (status) => status, event: (type) => ({ type }), transition: peerSpaceTransition });
	});

	it("serve only after a start since the space last stopped, and start again only once it stopped, so a wake while it starts starts nothing", () => {
		runSequences(
			() => ({ status: provisioned as TSpaceStatus, started: false }),
			(context, random, label) => {
				const type = pickWith(random, EVENTS);
				const before = context.status;
				context.status = peerSpaceTransition(before, { type });
				if (context.status === starting && before !== starting) {
					expect([provisioned, stopped], label(type)).toContain(before);
					context.started = true;
				}
				if (context.status === stopped) context.started = false;
				if (context.status === serving) expect(context.started, label(type)).toBe(true);
			},
		);
	});
});
