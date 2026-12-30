/**
 * The parts of a repository's rule suite. A project of the repository's Vitest config runs one part of the suite's file, so the parts
 * run beside each other, each in a worker of its own, and a run of the file runs each part once.
 */
export const RULE_PARTS = ["code", "steps", "prose", "groups"] as const;
export type TRulePart = (typeof RULE_PARTS)[number];

/** The key a project provides its part under, which the suite reads. */
export const RULE_PART = "rulePart";
/** What starts the name of each project of the rule suite, so `--project "rules-*"` names them all. */
export const RULES_PROJECT = "rules-";

declare module "vitest" {
	interface ProvidedContext {
		[RULE_PART]?: TRulePart;
	}
}

/** The projects of a Vitest config that run the rule suite in `file`: one for each part. */
export const ruleProjects = (file: string) =>
	RULE_PARTS.map((part) => ({ extends: true as const, test: { name: `${RULES_PROJECT}${part}`, include: [file], provide: { [RULE_PART]: part } } }));
