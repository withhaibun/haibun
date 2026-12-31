/**
 * What the unification's lint found where the domain chain is incomplete: each finding as a sentence whose step, domain and declaration
 * link their views, in a disclosure labelled by the count of findings.
 */
import { html, nothing, type TemplateResult } from "lit";
import { LINT_FINDING, type TLintFinding } from "@haibun/core/lib/domains/goal-resolution.js";
import type { TOpenDeclaration } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";
import { pageConcern } from "../../domains/concern-targets.js";
import { joined } from "./joined.js";
import { actionRef, domainRef, featureRef, sourceRef, stepRef } from "./shu-ref.js";
import { statedEntryTpl } from "./stated-entry.js";
import { disclosure } from "./styles.js";

/** The label of the section of what the unification's lint found. */
export const FINDINGS_SAID = "Findings";

/** A finding's link to the declaration it names, where a package holds the declaration's file. */
const declarationTpl = (remedy: TOpenDeclaration | null): TemplateResult | typeof nothing =>
	remedy === null ? nothing : html`: ${sourceRef(remedy.source, pageConcern("domain-chain-declaration"))}`;

/** A finding of the unification's lint, its step and its domain each a link to its view. */
function findingSaid(f: TLintFinding): TemplateResult {
	const step = (stepperName: string, stepName: string) => stepRef(stepMethodName(stepperName, stepName));
	switch (f.kind) {
		case LINT_FINDING.UNSUPPLIED_STEP:
			return html`${step(f.stepperName, f.stepName)} takes ${domainRef(f.inputDomain)}, but no step returns it and a caller doesn't supply it`;
		case LINT_FINDING.UNREACHABLE_DOMAIN:
			return html`no step takes or returns ${domainRef(f.domain)}`;
		case LINT_FINDING.UNPRODUCED_DOMAIN:
			return html`a step takes ${domainRef(f.domain)}, but no step returns it`;
		case LINT_FINDING.IMPURE_PROOF:
			return html`the proof of ${f.waypoint} runs ${f.line}, which makes a change where a proof should only read${declarationTpl(f.remedy)}`;
		case LINT_FINDING.UNREAD_PARAMETERS:
			return html`${f.waypoint} takes ${joined(f.parameters)}, and its proof reads none of them, so it holds for every argument once it holds for one${declarationTpl(f.remedy)}`;
		case LINT_FINDING.OWN_WAYFARE_PROOF:
			return html`the proof of ${f.waypoint} reads only ${joined(f.bound)}, which its own wayfare binds, so each actuality runs the wayfare again${declarationTpl(f.remedy)}`;
		case LINT_FINDING.UNREACHED_WAYPOINT:
			return html`${featureRef(f.feature)} ensures ${f.line}, a line that doesn't name its waypoint until the feature runs`;
		case LINT_FINDING.UNESTABLISHED_WAYPOINT:
			return html`${joined(f.usedBy.map((path) => featureRef(path)))} uses ${f.waypoint}, which has no wayfare, and no feature establishes it${declarationTpl(f.remedy)}`;
		case LINT_FINDING.UNUSED_WAYPOINT:
			return html`no feature uses ${f.waypoint}${declarationTpl(f.remedy)}`;
		case LINT_FINDING.UNUSED_STEP:
			return html`no line of a feature or a waypoint states ${joined(
				f.steps.map(
					({ stepName, actions }) =>
						html`${step(f.stepperName, stepName)} (a caller needs ${joined(
							actions.map((action) => actionRef(action)),
							" or ",
						)})`,
				),
			)}`;
		case LINT_FINDING.FEATURE_WITHOUT_EVIDENCE:
			return html`${featureRef(f.feature)} has no recorded verdict${declarationTpl(f.remedy)}`;
		case LINT_FINDING.UNTESTED_CONCERN:
			return html`no feature wrote a record of ${domainRef(f.domain)}, so none tests it`;
	}
}

/** The section of `findings`, open where `open` states, which `onToggle` follows; nothing where the lint found nothing. */
export const lintFindingsTpl = (findings: readonly TLintFinding[], open: boolean, onToggle: (opened: boolean) => void): TemplateResult | typeof nothing => {
	if (findings.length === 0) return nothing;
	const entries = html`${findings.map((f) => statedEntryTpl({ concern: pageConcern("domain-chain-finding"), subject: findingSaid(f) }))}`;
	return disclosure(FINDINGS_SAID, open ? entries : html``, open, { count: findings.length, concern: pageConcern("domain-chain-findings"), onToggle });
};
