/**
 * The secrets a line states literally, which its steps' declarations name: a password a parameter takes, and each text a step
 * binds to a name that marks it secret. The line's events and records state each obscured.
 */
import { DOMAIN_BINDING_NAME, DOMAIN_BINDING_VALUE, paramDomainKey } from "../../domains/domains.js";
import { isRead } from "../../domains/actions.js";
import { Origin, type TStepValue } from "../../domains/protocol.js";
import type { TFeatureStep } from "../domains/stepper.js";
import { isSecretName, textsOfSecret } from "../domains/secrets.js";
import { literalTexts } from "../domains/binding.js";
import { bracedName, unfilledText } from "../domains/names.js";

/** Whether a value is stated literally: quoted, or carried by a call, and not only a variable's name in braces. */
const isLiteral = ({ term, origin }: TStepValue): boolean => origin === Origin.quoted && bracedName(term) === undefined;
/** The text a literal term states, as its line writes it and as its step takes it, which has no backslash before a brace, with the texts of its fields where it is JSON. */
const textsOf = ({ term }: TStepValue): string[] => [term, unfilledText(term)].flatMap(textsOfSecret);

// C-DECISION: a text that another step states before the step that takes it as a secret is readable until that step runs, as an argument of a waypoint is
// that the waypoint's wayfare binds a password to. A short secret is obscured wherever a text holds it, in the records as in the events. A line that compares
// a secret states a guess, which isn't one, so a read's values aren't taken. Two waypoint lines that differ only in a secret share one EARL test case, which
// states no digest of the line, since a short password is found by digesting each guess and an event leaves the process. A password stated without quotes
// reads as the name of a variable, and one nested in an argument's JSON isn't a parameter, so both stay readable.
/** The text of each secret that `step`, and each statement it holds, states literally. */
export function statedSecrets({ action, statements }: TFeatureStep): string[] {
	const stated = Object.entries({ ...action.stepValuesMap });
	const inDomain = (value: TStepValue, domain: string) => paramDomainKey(value.domain) === domain;
	const bindsASecret = !isRead(action.step) && stated.some(([, value]) => inDomain(value, DOMAIN_BINDING_NAME) && isSecretName(value.term));
	const secrets = stated.flatMap(([name, value]) => {
		if (bindsASecret && inDomain(value, DOMAIN_BINDING_VALUE)) return isLiteral(value) ? textsOf(value) : literalTexts(value.term);
		return isSecretName(name) && isLiteral(value) ? textsOf(value) : [];
	});
	return [...secrets, ...[...statements.values()].flat().flatMap(statedSecrets)];
}
