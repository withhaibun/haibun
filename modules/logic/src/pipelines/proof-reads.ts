/**
 * Whether a waypoint's proof reads (the waypoint roadmap's L1): each line of the proof resolves to a step that declares
 * `read: true`, or to a combinator whose statements each resolve so. A proof is evaluated to find whether its waypoint holds, and may
 * be evaluated before a feature needs it, so a line that changes what it reads is a finding, `impure-proof`, which names the waypoint
 * and the line.
 */
import { isRead } from "@haibun/core/lib/domains/actions.js";
import { DOMAIN_STATEMENT } from "@haibun/core/lib/domains/domains.js";
import { LINT_FINDING, type ProvidesWaypoints, type TLintFinding } from "@haibun/core/lib/domains/goal-resolution.js";
import { findFeatureStepsFromStatement } from "@haibun/core/lib/actuality/pipelines/resolver.js";
import type { AStepper, TFeatureStep } from "@haibun/core/lib/steps/domains/stepper.js";
import type { TWorld } from "@haibun/core/lib/world.js";
import { DOMAIN_ALTERNATIVES, DOMAIN_CONJUNCTS, statementList } from "../domains/readings.js";

/** The domains in which a combinator states the statements it reads. */
const STATEMENT_DOMAINS = new Set<string>([DOMAIN_STATEMENT, DOMAIN_CONJUNCTS, DOMAIN_ALTERNATIVES]);

/** Each line of `steps` that runs a step that isn't a read: a step that declares `read: true` reads, and a combinator reads where
 *  each of its statements, resolved by `resolve`, reads. */
export function unreadLines(steps: readonly TFeatureStep[], resolve: (statement: string) => readonly TFeatureStep[]): string[] {
	return steps.flatMap((step) => {
		const { step: declared, stepValuesMap } = step.action;
		if (isRead(declared)) return [];
		// A step whose pattern takes a value states it in stepValuesMap, which a step without values leaves out.
		const values = stepValuesMap === undefined ? [] : Object.values(stepValuesMap);
		const statements = values.flatMap(({ term, domain }) => (STATEMENT_DOMAINS.has(domain) ? statementList(String(term)) : []));
		if (declared.reading === undefined || statements.length === 0) return [step.in];
		return statements.flatMap((statement) => unreadLines(resolve(statement), resolve));
	});
}

/** The `impure-proof` finding of each line that isn't a read in the proof of a waypoint `providers` offer. */
export function impureProofs(providers: readonly ProvidesWaypoints[], steppers: AStepper[], world: TWorld): TLintFinding[] {
	return providers.flatMap((provider) =>
		provider.waypointProofs().flatMap(({ head, proof }) => {
			const resolve = (statement: string, path?: string) => findFeatureStepsFromStatement(statement, steppers, world, path, [0]);
			const lines = unreadLines(
				proof.flatMap((line) => resolve(line.in, line.source.path)),
				(statement) => resolve(statement),
			);
			return [...new Set(lines)].map((line) => ({ kind: LINT_FINDING.IMPURE_PROOF, waypoint: head, line }));
		}),
	);
}
