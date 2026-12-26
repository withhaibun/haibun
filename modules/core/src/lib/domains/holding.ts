/**
 * The categories of what a caller holds, which a proof starts from: who the caller is, what it may do, the credentials it can present, the facts it reads, and the work that is open.
 * A type declares its category (`THypermediaTopology.holding`). A record whose statement isn't settled, such as one gone stale, is in the last category, whatever its type.
 */
export const HOLDING = { identity: "identity", authority: "authority", credential: "credential", fact: "fact", workspace: "workspace" } as const;
export type THolding = (typeof HOLDING)[keyof typeof HOLDING];
/** The category of what is held but isn't settled. No type declares it, since the state of a record places it there. */
export const UNSETTLED = "unsettled";
/** The categories in the order a read states them. */
export const HOLDINGS_IN_ORDER = [HOLDING.identity, HOLDING.authority, HOLDING.credential, HOLDING.fact, HOLDING.workspace, UNSETTLED] as const;
