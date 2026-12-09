/**
 * Whether a waypoint's proof reads (the waypoint roadmap's L1): each line of the proof resolves to a step that changes
 * nothing, as `isSafe` derives, or that declares its `purityOfStatement`, and whose statements each read, or to a combinator whose statements each resolve so. A proof is evaluated to find whether its waypoint holds, and may
 * be evaluated before a feature needs it, so a line that changes what it reads is a finding, `impure-proof`, which names the waypoint
 * and the line.
 */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { isSafe } from "@haibun/core/lib/domains/actions.js";
import { LINT_FINDING, LINT_FINDING_FIX, impureProofSaid, type ProvidesWaypoints, type TLintFinding } from "@haibun/core/lib/domains/goal-resolution.js";
import { ruleDeclaration } from "@haibun/core/lib/actuality/derivations/chain-lint.js";
import { rulesRemedy, type TLinkLine } from "@haibun/core/lib/actuality/derivations/feature-waypoints.js";
import type { TRpcRefusal } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { isUnresolved, type TFeatureStep, type TWaypointRule } from "@haibun/core/lib/steps/domains/stepper.js";

/** Each line of `steps` that runs a step that isn't a read: a step that changes nothing, as `isSafe` derives, or that declares its `purityOfStatement`
 *  (as `on host` does), reads where the statements it holds each read, and a line it holds that isn't a read is the line named, a waypoint's outcome reads where
 *  its own proof reads, since a proof proves an outcome it names and doesn't run its wayfare, a line that doesn't resolve isn't judged,
 *  and a combinator reads where the steps each of its statements parsed to read. An outcome already followed reads, so a proof that
 *  names an outcome above it ends. */
export function unreadLines(steps: readonly TFeatureStep[], followed: ReadonlySet<string>): string[] {
	return steps.flatMap((step) => {
		const { step: declared } = step.action;
		// A line a config's steppers don't resolve isn't a step here, so a use of its waypoint states the resolution's error instead.
		if (isUnresolved(step)) return [];
		const statements = [...step.statements.values()].flat();
		if (isSafe(declared) || declared.purityOfStatement === true) return unreadLines(statements, followed);
		const { rule } = declared;
		if (rule !== undefined) return followed.has(rule.outcome) ? [] : unreadLines(rule.proof, new Set([...followed, rule.outcome]));
		if (declared.reading === undefined || statements.length === 0) return [step.in];
		return unreadLines(statements, followed);
	});
}

/** A line of a waypoint's proof that isn't a read, with the rule whose proof states it. */
export type TUnreadLine = { rule: TWaypointRule; line: string };

/** Each line that isn't a read in the proof of a waypoint `providers` offer, with its rule. */
export const impureProofLines = (providers: readonly ProvidesWaypoints[]): TUnreadLine[] =>
	providers.flatMap((provider) => provider.waypointRules().flatMap((rule) => [...new Set(unreadLines(rule.proof, new Set([rule.outcome])))].map((line) => ({ rule, line }))));

/** An `impure-proof` finding. */
type TImpureProof = Extract<TLintFinding, { kind: typeof LINT_FINDING.IMPURE_PROOF }>;

/** The `impure-proof` finding of each of `lines`, with the remedy that opens its waypoint's declaration through `link`. */
export const impureProofs = (lines: readonly TUnreadLine[], link: TLinkLine): TImpureProof[] =>
	lines.map(({ rule, line }) => ({ kind: LINT_FINDING.IMPURE_PROOF, waypoint: rule.outcome, line, remedy: ruleDeclaration(rule, link) }));

/** The refusal of an actuality whose waypoints state `lines` of their proofs that don't read, which doesn't start: each line, what
 *  fixes it, and the remedy that opens the first declaration of their waypoints that `link` links. */
export function impureProofsRefusal(lines: readonly TUnreadLine[], link: TLinkLine): TRpcRefusal {
	const stated = lines.map(({ rule, line }) => impureProofSaid(rule.outcome, line));
	const error = [`a waypoint's proof is read before its wayfare runs, so each line of it reads; ${LINT_FINDING_FIX[LINT_FINDING.IMPURE_PROOF]}:`, ...stated].join("\n  ");
	const remedy = rulesRemedy(
		lines.map(({ rule }) => rule),
		link,
	);
	return remedy === undefined ? { error, verdict: VERDICT.refuted } : { error, remedy, verdict: VERDICT.refuted };
}
