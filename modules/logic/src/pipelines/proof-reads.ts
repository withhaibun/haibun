/**
 * Whether a waypoint's proof reads (the waypoint roadmap's L1): each line of the proof resolves to a step that declares
 * `read: true`, or to a combinator whose statements each resolve so. A proof is evaluated to find whether its waypoint holds, and may
 * be evaluated before a feature needs it, so a line that changes what it reads is a finding, `impure-proof`, which names the waypoint
 * and the line.
 */
import { isRead } from "@haibun/core/lib/domains/actions.js";
import { DOMAIN_STATEMENT } from "@haibun/core/lib/domains/domains.js";
import { LINT_FINDING, LINT_FINDING_FIX, lintFindingLine, type ProvidesWaypoints, type TLintFinding } from "@haibun/core/lib/domains/goal-resolution.js";
import { findFeatureStepsFromStatement, UNRESOLVED_STEP } from "@haibun/core/lib/actuality/pipelines/resolver.js";
import type { AStepper, TFeatureStep } from "@haibun/core/lib/steps/domains/stepper.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { DOMAIN_ALTERNATIVES, DOMAIN_CONJUNCTS, statementList } from "../domains/readings.js";

/** Resolves a line of a proof, from the path of the feature that states it where it states one. */
type TResolveLine = (statement: string, path?: string) => readonly TFeatureStep[];

/** The domains in which a combinator states a list of the statements it reads. */
const LIST_DOMAINS = new Set<string>([DOMAIN_CONJUNCTS, DOMAIN_ALTERNATIVES]);

/** Each line of `steps` that runs a step that isn't a read: a step that declares `read: true` reads, a waypoint's head reads where
 *  its own proof reads, since a proof proves a head it names and doesn't run its wayfare, a line that doesn't resolve isn't judged,
 *  and a combinator reads where each of its
 *  statements, resolved by `resolve`, reads. A head already followed reads, so a proof that names its own head ends. */
export function unreadLines(steps: readonly TFeatureStep[], resolve: TResolveLine, followed: ReadonlySet<string>): string[] {
	return steps.flatMap((step) => {
		const { step: declared, stepValuesMap, stepperName } = step.action;
		// A line a config's steppers don't resolve isn't a step here, so a use of its waypoint states the resolution's error instead.
		if (isRead(declared) || stepperName === UNRESOLVED_STEP.stepperName) return [];
		const { rule } = declared;
		if (rule !== undefined)
			return followed.has(rule.head)
				? []
				: unreadLines(
						rule.proof.flatMap((line) => resolve(line.in, line.source.path)),
						resolve,
						new Set([...followed, rule.head]),
					);
		// A step whose pattern takes a value states it in stepValuesMap, which a step without values leaves out.
		const values = stepValuesMap === undefined ? [] : Object.values(stepValuesMap);
		// A statement is one line, and a list of conjuncts or alternatives holds several.
		const statements = values.flatMap(({ term, domain }) => (domain === DOMAIN_STATEMENT ? [String(term)] : LIST_DOMAINS.has(domain) ? statementList(String(term)) : []));
		if (declared.reading === undefined || statements.length === 0) return [step.in];
		return statements.flatMap((statement) => unreadLines(resolve(statement), resolve, followed));
	});
}

/** The `impure-proof` finding of each line that isn't a read in the proof of a waypoint `providers` offer. */
export function impureProofs(providers: readonly ProvidesWaypoints[], steppers: AStepper[], world: TWorld): TLintFinding[] {
	return providers.flatMap((provider) =>
		provider.waypointProofs().flatMap(({ head, proof }) => {
			const resolve = (statement: string, path?: string) => findFeatureStepsFromStatement(statement, steppers, world, path, [0]);
			const lines = unreadLines(
				proof.flatMap((line) => resolve(line.in, line.source.path)),
				resolve,
				new Set([head]),
			);
			return [...new Set(lines)].map((line) => ({ kind: LINT_FINDING.IMPURE_PROOF, waypoint: head, line }));
		}),
	);
}

/** Why a run whose waypoints state `impure` proof lines doesn't start: each finding, and what fixes it. */
export const impureProofsRefusal = (impure: readonly TLintFinding[]): string =>
	[`a waypoint's proof is read before its wayfare runs, so each line of it reads; ${LINT_FINDING_FIX[LINT_FINDING.IMPURE_PROOF]}:`, ...impure.map(lintFindingLine)].join("\n  ");
