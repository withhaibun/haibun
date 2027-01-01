/** The influences that a write links, each by the id its record has: that of each model whose turn the write comes from, and the one of each record of a document. */
import { Access, INFLUENCE_LABEL, type AccessLevel } from "../../domains/resources.js";
import type { TTurn } from "../../domains/turn.js";
import { INFLUENCE_IDENTITY } from "../domains/influence.js";
import { derivedId } from "./record-id.js";

/** The influence of an agent whose turns read up to a level, by the id its record has. */
export type TStatedInfluence = { readonly id: string; readonly accessLevel: AccessLevel; readonly agent?: string };
const influenceOf = (stated: Omit<TStatedInfluence, "id">): TStatedInfluence => ({ id: derivedId(INFLUENCE_LABEL, INFLUENCE_IDENTITY, stated), ...stated });

/** Returns the influence of each model whose turn `turn` is, or none outside a turn. */
export const influencesOf = (turn: TTurn | undefined): readonly TStatedInfluence[] =>
	turn === undefined ? [] : turn.agents.map((agent) => influenceOf({ agent, accessLevel: turn.ceiling }));

// C-DECISION: it is confidential, and each record of a document links it beside those the document states. A document leaves out each influence that its own reader couldn't read, and anyone who holds
// it can leave out another, so what it doesn't state isn't known, and what isn't known counts as a turn's that read confidential records (`Influences.ofTurnAboveOutside`). So neither a restored
// backup nor another party's file has a record count as less restricted than it was.
/** The influence that each record of a document links: this instance doesn't know which models took part in it beside those the document states, or what they read. */
export const UNSTATED_INFLUENCE: TStatedInfluence = influenceOf({ accessLevel: Access.confidential });
