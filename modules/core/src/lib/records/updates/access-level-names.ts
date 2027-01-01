/** The rename of the access levels, which the operator decided on 2026-12-30: each level had a name that other vocabularies use in another sense, as ActivityStreams does `Public` and HTTP caches do `private`. */
import { Access, ACCESS_BROADEST_FIRST, type AccessLevel } from "../../domains/access-levels.js";
import { readAction, writeAction } from "../../domains/actions.js";
import { LinkRelations } from "../../domains/link-relations.js";
import type { TValueRename } from "../domains/record-updates.js";

/** The name each level had. */
export const EARLIER_LEVELS = { [Access.confidential]: "private", [Access.unrestricted]: "public", [Access.disclosed]: "opened" } as const satisfies Record<AccessLevel, string>;

/** Each action that stated a level by its earlier name: a read's and a write's prefix, with the name. */
const EARLIER_ACTIONS = [readAction, writeAction].flatMap((action) => {
	const prefix = action(Access.unrestricted).slice(0, -Access.unrestricted.length);
	return ACCESS_BROADEST_FIRST.map((level) => `${prefix}${EARLIER_LEVELS[level]}`);
});

// C-DECISION: a delegation states its actions in a document that its key signed, which no update can sign again, so a delegation that states a level by its earlier name allows no read or write at a
// level now. The record of the update lists each of them, and their delegators delegate again.
export const updates: readonly TValueRename[] = [
	{
		outcome: `The access levels are named ${Access.confidential}, ${Access.unrestricted} and ${Access.disclosed}`,
		earlier: EARLIER_LEVELS,
		lists: [
			{ rel: LinkRelations.ACCESS_LEVEL.rel, values: [Access.disclosed], said: `are ${Access.disclosed}, so everyone reads them` },
			{
				rel: LinkRelations.ALLOWED_ACTION.rel,
				values: EARLIER_ACTIONS,
				said: "state an action by a level's earlier name, which allows nothing now, so delegate or save each one that is still needed again",
			},
		],
	},
];
