/**
 * The symbols of a logic program's notation that a view states beside DL notation's (`DL_SYMBOL`): derivability, a query, a clause's
 * neck, and the arrow from a relation to what it relates.
 */

/** Derivability (`Body ⊢ Goal`), a query (`?- Goal`), a clause's neck (`Head :- Body`) and the arrow from a relation to what it relates. */
export const PROGRAM_SYMBOL = { derives: "⊢", query: "?-", neck: ":-", relates: "→" } as const;
