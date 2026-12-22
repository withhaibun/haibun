/**
 * The logic engine's port: the query that starts a proof of a line, the query that resumes it with the outcome of the effect it
 * needed, the removal of what the engine holds for a proof and a line's proof as its N3 export reads it; and the reasoner's sessions, which run one
 * at a time.
 */
import type { TProofExport, TProofState } from "./domains/logic.js";
import type { TReasonerState, TReasonerValue, TRuleSource, TTranslation } from "./domains/reasoning.js";

export type TLogicEngine = {
	/** Starts the proof of a line's term. Returns how it ended, or the effect it needs. */
	prove: (top: string, term: string) => TProofState;
	/** Resumes a line's proof with the outcome of the effect it needed. Returns its verdict, or the next effect it needs. */
	resume: (top: string, outcome: string) => TProofState;
	/** Removes what the engine holds for a line once its proof ended. */
	forget: (top: string) => void;
	/** A line's proof as its N3 export reads it: each part with its node, verdict and bindings, and the rules of each node's reading. */
	exported: (top: string) => TProofExport;
	/** Loads the clauses a translation wrote into their module. */
	load: (translation: TTranslation) => void;
	/** Returns the triples the translated query of a module selects over the facts, as N3. The facts are fact/3 terms: `facts` are read by this
	 *  selection alone, and the module keeps `held` for the selections after it, which read the same array without stating it again. */
	select: (module: string, facts: readonly string[], held: readonly string[]) => string;
};

/** A session of the reasoner: it starts EYE over N3 sources and a query, and resumes it with the rows of the read it needed, or
 *  with the outcome of the effect it needed as one row. */
export type TReasonerSession = {
	/** Starts the session over its sources and query. An explained session's derived text is the proof of what the query selects. */
	start: (sources: string, query: string, explained: boolean) => Promise<TReasonerState>;
	/** Resumes with the objects the read found. */
	resume: (rows: readonly TReasonerValue[]) => Promise<TReasonerState>;
};

/** The reasoner: it runs each session once the sessions before it ended, and a session started while a session waits on an
 *  effect, from within that effect, at once beside it; and it holds the rule sets a session reads, each N3 text that parsed when
 *  it was read. */
export type TReasoner = {
	session: <T>(run: (session: TReasonerSession) => Promise<T>) => Promise<T>;
	rules: (set: TRuleSource) => string;
	/** Translates a rule set and its query into clauses of a module of the engine. Throws naming each rule it can't translate. */
	translate: (sources: string, query: string, module: string) => Promise<TTranslation>;
};
