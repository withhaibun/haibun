/**
 * A waypoint call's statement and the line it renders as. A caller over a transport states a waypoint call as the outcome and its values.
 * The instance builds the call's statement, with each value a literal, which dispatch reads, and renders the statement as the waypoint's
 * line, which the call's record holds. A value holding a control character is refused, and the rendered line must parse back as the same
 * statement, so the record's line states the call that ran.
 * U-DECISION: a line quotes and reads a quoted term as every line does, which lines that quote JSON rely on, so a value whose escapes or
 * quotes read back as other values, such as one that states the outcome's own words between quotes, is refused rather than misread.
 */
import type { TRegisteredDomain } from "../../domains/resources.js";
import { phraseParts } from "../domains/phrase.js";
import { EXPR, type TStatementAst } from "../domains/statement-ast.js";
import { waypointPattern } from "../domains/waypoint-pattern.js";
import type { TWaypointCallStatement } from "../domains/statement-value.js";
import { phraseMatch } from "./named-vars.js";
import { itemAt } from "../../domains/item-at.js";
import { astOfValues, astToLine, sameExpr, sameStatement } from "./statement-ast.js";

/** A control character, which a line's value doesn't hold: a line ends at a newline, and the others aren't text a reader sees. */
const CONTROL = /\p{Cc}/u;

/** A waypoint's arguments are values, which don't nest a statement. */
const unnested = (line: string): TStatementAst => {
	throw new Error(`a waypoint's argument doesn't state a statement, and \`${line}\` is one; state the value as text`);
};

/** Returns the statement of a call of the waypoint `outcome` with `params`, each value a literal, and the line it renders as, or why it is
 *  refused: a value for a placeholder the outcome doesn't name, a placeholder without a value, a value that holds a control character, or a
 *  line that doesn't parse back as the same statement. */
export function waypointCallStatement(
	outcome: string,
	params: Readonly<Record<string, string>>,
	domains: Readonly<Record<string, TRegisteredDomain>>,
): TWaypointCallStatement | { refused: string } {
	const pattern = waypointPattern(outcome);
	const slots = phraseParts(pattern).map(({ name }) => name);
	const unnamed = Object.keys(params).filter((name) => !slots.includes(name));
	if (unnamed.length > 0) return { refused: `the waypoint "${outcome}" doesn't name ${unnamed.join(", ")}; state a value for each of its placeholders, ${slots.join(", ")}` };
	const args = slots.flatMap((name) => {
		const text = params[name];
		return text === undefined ? [] : [{ name, expr: { kind: EXPR.literal, text } }];
	});
	const missing = slots.filter((name) => params[name] === undefined);
	if (missing.length > 0) return { refused: `the waypoint "${outcome}" takes a value for ${missing.join(", ")}, which the call doesn't state` };
	const controlled = args.flatMap(({ name, expr }) => (CONTROL.test(expr.text) ? [name] : []));
	if (controlled.length > 0) return { refused: `a value for ${controlled.join(", ")} holds a control character, which a line doesn't hold; state the value as one line of text` };
	const statement: TStatementAst = { functor: outcome, args, options: [] };
	const line = astToLine(statement, () => pattern, domains);
	const read = phraseMatch(pattern, line);
	const parsed = read === undefined ? undefined : astOfValues({ functor: outcome, values: read.values, options: read.options, compares: undefined }, pattern, domains, unnested);
	if (parsed !== undefined && sameStatement(parsed, statement)) return { statement, line };
	const changed = parsed === undefined ? slots : args.flatMap(({ name, expr }, at) => (sameExpr(itemAt(parsed.args, at).expr, expr) ? [] : [name]));
	return { refused: `the line "${line}" doesn't read back as the waypoint "${outcome}" with the values stated for ${changed.join(", ")}` };
}
