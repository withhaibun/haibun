/**
 * The categories of what a caller holds, which a proof starts from: who the caller is, what it may do, the credentials it can present, the facts it reads, and the work that is open.
 * A type declares its category (`THypermediaTopology.holding`), and by which of its fields a record names its holder. A record whose statement isn't settled, such as one gone stale, is
 * in the last category, whatever its type.
 */
export const HOLDING = { identity: "identity", authority: "authority", credential: "credential", fact: "fact", workspace: "workspace" } as const;
type THeldAsOwn = typeof HOLDING.identity | typeof HOLDING.authority | typeof HOLDING.credential;
/** What a caller holds by a type's records. `by` is the edge that names a record's holder, or the type's id field where a record is its own holder, as a Principal is. Reading another
 *  party's identity, capability or credential isn't holding it, so a type of those categories states `by`. The caller holds a record of another category that states none by reading it. */
export type THolding =
	| { readonly category: THeldAsOwn; readonly by: string }
	| { readonly category: Exclude<(typeof HOLDING)[keyof typeof HOLDING], THeldAsOwn>; readonly by?: string };
/** The category of what is held but isn't settled. No type declares it, since the state of a record places it there. */
export const UNSETTLED = "unsettled";
/** The categories in the order a read states them. */
export const HOLDINGS_IN_ORDER = [HOLDING.identity, HOLDING.authority, HOLDING.credential, HOLDING.fact, HOLDING.workspace, UNSETTLED] as const;
