/** The verdicts that a proof reads of a caller's calls, for a test that states what the caller holds without a call in progress. */
import { callInForce } from "@haibun/core/lib/domains/capability-context.js";
import type { TDeclaredQuorum } from "@haibun/core/lib/domains/quorum.js";
import { accessVerdict } from "@haibun/core/lib/steps/pipelines/gate.js";
import type { TVerdictOf } from "../derivations/goals.js";

/** Returns the verdict of each call of a caller that holds `held`, under `quorum` where one is declared. */
export const verdictsHeld =
	(held: string | readonly string[], quorum?: TDeclaredQuorum): TVerdictOf =>
	(step) =>
		accessVerdict(step, { ...callInForce(), held: [held].flat() }, quorum);
