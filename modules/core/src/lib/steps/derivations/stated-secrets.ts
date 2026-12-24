/**
 * The secrets a line states literally, which its steps' declarations name: a password a parameter takes, and the value a step
 * sets a variable to whose name marks it secret. The line's events and records state each obscured.
 */
import { DOMAIN_TEMPLATE, DOMAIN_VARIABLE_NAME, paramDomainKey, STEP_VALUE_DOMAINS } from "../../domains/domains.js";
import { isRead } from "../../domains/actions.js";
import { Origin, type TStepValue } from "../../domains/protocol.js";
import type { TFeatureStep } from "../domains/stepper.js";
import { isSecretName } from "../domains/secrets.js";
import { bracedName } from "./named-vars.js";

/** The domains of a parameter that takes what a step sets a variable to. */
const SETS_TO: readonly string[] = [...STEP_VALUE_DOMAINS, DOMAIN_TEMPLATE];

/** Whether a value is stated literally: quoted, or carried by a call, and not only a variable's name in braces. */
const isLiteral = ({ term, origin }: TStepValue): boolean => origin === Origin.quoted && bracedName(term) === undefined;

// C-DECISION: a text that another step states before the step that takes it as a secret is readable until that step runs, as an argument of a waypoint is
// that the waypoint's wayfare sets a password to. A short secret is obscured wherever a text holds it, in the records as in the events. A line that compares
// a secret states a guess, which isn't one, so a read's values aren't taken. Two waypoint lines that differ only in a secret share one EARL test case, which
// states no digest of the line, since a short password is found by digesting each guess and an event leaves the process. A password stated without quotes
// reads as the name of a variable, and one nested in an argument's JSON isn't a parameter, so both stay readable.
/** The text of each secret that `step`, and each statement it holds, states literally. */
export function statedSecrets({ action, statements }: TFeatureStep): string[] {
	const stated = Object.entries({ ...action.stepValuesMap });
	const inDomain = (value: TStepValue, domains: readonly string[]) => domains.includes(paramDomainKey(value.domain));
	const setsASecret = !isRead(action.step) && stated.some(([, value]) => inDomain(value, [DOMAIN_VARIABLE_NAME]) && isSecretName(value.term));
	const secrets = stated.filter(([name, value]) => isLiteral(value) && (isSecretName(name) || (setsASecret && inDomain(value, SETS_TO))));
	return [...secrets.map(([, { term }]) => term), ...[...statements.values()].flat().flatMap(statedSecrets)];
}
