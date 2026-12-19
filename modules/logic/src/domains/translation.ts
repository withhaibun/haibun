/** The refusals of a rule set's translation into the engine's clauses. The translator, n3-translation.pl, names each refusal by
 *  its kind and the text of the term it is about; the sentences are stated here, once. */
import * as z from "zod";

/** Each kind of rule the translator refuses, as the atom n3-translation.pl records it. */
export const TRANSLATION_REFUSAL = { cycle: "cycle", negatesTabled: "negates_tabled", undefinedBuiltin: "undefined_builtin", unreadForm: "unread_form" } as const;
export const TranslationRefusalKindSchema = z.enum(TRANSLATION_REFUSAL);
export type TTranslationRefusalKind = z.infer<typeof TranslationRefusalKindSchema>;

export const CYCLE_THROUGH_NEGATION = "its head depends on itself through negation or aggregation, so its clauses aren't stratified";
export const NEGATES_TABLED = "it negates a formula over tabled triples";
/** Why a rule that calls a built-in n3_builtins doesn't define is refused. */
export const undefinedBuiltinReason = (builtin: string): string => `it calls the built-in ${builtin}, which n3_builtins doesn't define`;
/** Why a rule that holds a form the translation doesn't read is refused. */
export const unreadFormReason = (form: string): string => `it holds ${form}, a form the translation doesn't read`;

/** The reason a refusal of `kind` states, about the term whose text is `term`. */
export function translationReason(kind: TTranslationRefusalKind, term: string): string {
	switch (kind) {
		case TRANSLATION_REFUSAL.cycle:
			return CYCLE_THROUGH_NEGATION;
		case TRANSLATION_REFUSAL.negatesTabled:
			return NEGATES_TABLED;
		case TRANSLATION_REFUSAL.undefinedBuiltin:
			return undefinedBuiltinReason(term);
		case TRANSLATION_REFUSAL.unreadForm:
			return unreadFormReason(term);
	}
}

/** The refusal of a rule, as `the rule <rule> <reason>`. */
export const ruleRefusal = (rule: string, reason: string): string => `the rule ${rule} ${reason}`;
/** The refusal of a rule set whose rules the translation refused, which go on running on EYE. */
export const untranslatedRuleSetRefusal = (module: string, refused: readonly string[]): string =>
	`The rule set of ${module} couldn't be translated to the engine's clauses: ${refused.join("; ")}. Its checks continue to run on EYE.`;
