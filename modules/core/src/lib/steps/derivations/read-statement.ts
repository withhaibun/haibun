/**
 * Whether a statement is a read, which the `read-statement` domain requires of each statement a line or a call gives it. A statement a
 * record holds for a later evaluation, as a standing query does, is evaluated without its subscriber present, so it reads and doesn't
 * act:
 *  - a step with an action is a read where its contract states `read: true` and each statement it holds is a read. A contract that
 *    states empty `changes` isn't a read, since a step that sends a request, drives a page or starts a process changes no record;
 *  - a combinator the logic engine proves by its reading (`not that`, `where`, `any of`, `all of`, `unknown whether`, `some`, `every`,
 *    `whenever`) acts through its statements alone, so it is a read where each statement it holds is one. `until` waits between its
 *    proofs, `ensure` runs a waypoint's wayfare, and a step that declares a waypoint or opens a context acts by its own code, so none of
 *    them is a read;
 *  - a waypoint is a read where it states a proof, each line of the proof is a read, and its evaluation reads the proof alone: beneath
 *    a negation, which applies a waypoint in the `check` mode, in another waypoint's proof, or where it doesn't state a wayfare.
 * The refusal of a statement that isn't a read is its cause, `invalid` at the placeholder that holds the statement with the issue, and
 * the remedy that opens the declaration of the step or the waypoint that determined it.
 */
import { isRead } from "../../domains/actions.js";
import { REFUSAL_CAUSE, type TRefusalCause } from "../../domains/refusal.js";
import type { TSourceLink } from "../../domains/source-link.js";
import { CausedRefusal, OPEN_DECLARATION, REMEDY, type TRemedy } from "../../transport/domains/rpc-wire.js";
import type { TStepInput } from "../../actuality/domains/actuality.js";
import { READING, ruleStatedAt, type TParsedStep, type TReading, type TWaypointRule } from "../domains/stepper.js";
import { stepMethodName } from "../domains/step-method.js";

/** Why a statement isn't a read, as the `issue` of its refusal's cause states it:
 *  - `not-read`: its step's contract doesn't state `read: true`, and its step isn't a combinator over statements that read;
 *  - `waits`: its step proves its statements again over a duration;
 *  - `runs-wayfare`: its step ensures a waypoint, or applies one that states a wayfare where its proof isn't read alone;
 *  - `unproved`: its waypoint doesn't state a proof;
 *  - `unresolved`: a line of its waypoint's proof doesn't resolve to one step. */
export const UNREAD_ISSUE = { notRead: "not-read", waits: "waits", runsWayfare: "runs-wayfare", unproved: "unproved", unresolved: "unresolved" } as const;
export type TUnreadIssue = (typeof UNREAD_ISSUE)[keyof typeof UNREAD_ISSUE];

/** The readings whose step acts through the statements it holds alone, so it is a read where each of them is one. */
const READS_THROUGH: readonly TReading[] = [READING.notThat, READING.where, READING.anyOf, READING.allOf, READING.unknownWhether, READING.some, READING.every, READING.whenever];
/** Why a step of each other reading isn't a read, whatever its statements are, where it isn't that its contract doesn't state a read:
 *  `until` waits between its proofs, and `ensure` runs a waypoint's wayfare. A step that declares a waypoint or opens a context around
 *  its statements acts by its own code. */
const UNREAD_READING: Partial<Record<TReading, TUnreadIssue>> = { [READING.until]: UNREAD_ISSUE.waits, [READING.ensure]: UNREAD_ISSUE.runsWayfare };

/** A statement that isn't a read: the line that determined it, why, the placeholders from the checked statement's step down to it, the
 *  step the line resolves to, where it resolves to one, and the waypoint whose declaration states it, where a waypoint or a line of
 *  its proof determined it. */
export type TUnread = { readonly line: string; readonly issue: TUnreadIssue; readonly path: readonly string[]; readonly step?: TParsedStep; readonly rule?: TWaypointRule };

/** Resolves a line of a waypoint's proof to the steps it states, or returns undefined where the line doesn't resolve to one step. */
export type TResolveProofLine = (line: TStepInput) => readonly TParsedStep[] | undefined;

/** Returns the source link of the declaration that determined a statement that isn't a read, or undefined where the runtime doesn't
 *  link it. */
export type TLinkUnread = (unread: TUnread) => TSourceLink | undefined;

/** Where a statement is checked: whether a waypoint applied there is read through its proof alone, the outcomes of the waypoints above
 *  it, whose proofs are checked already, the placeholders above it, and the list the check adds each combinator and waypoint to that
 *  it finds a read. */
type TScope = { readonly proofAlone: boolean; readonly followed: ReadonlySet<string>; readonly path: readonly string[]; readonly through: TParsedStep[] };

/** The first of `steps` that isn't a read, or of the statements they hold, or undefined where each is a read. */
function firstUnread(steps: readonly TParsedStep[], resolve: TResolveProofLine, scope: TScope): TUnread | undefined {
	for (const step of steps) {
		const unread = unreadOf(step, resolve, scope);
		if (unread !== undefined) return unread;
	}
	return undefined;
}

/** The first statement `step` holds, by its placeholders in order, that isn't a read within `scope`. */
function unreadHeld(step: TParsedStep, resolve: TResolveProofLine, scope: TScope): TUnread | undefined {
	for (const [name, held] of step.statements) {
		const unread = firstUnread(held, resolve, { ...scope, path: [...scope.path, name] });
		if (unread !== undefined) return unread;
	}
	return undefined;
}

/** Why the waypoint `step` applies by `rule` isn't a read within `scope`, or undefined where it is one. */
function unreadWaypoint(step: TParsedStep, rule: TWaypointRule, resolve: TResolveProofLine, scope: TScope): TUnread | undefined {
	const { path } = scope;
	if (rule.proof.length === 0) return { line: step.in, step, issue: UNREAD_ISSUE.unproved, path, rule };
	if (!scope.proofAlone && rule.wayfare.length > 0) return { line: step.in, step, issue: UNREAD_ISSUE.runsWayfare, path, rule };
	scope.through.push(step);
	if (scope.followed.has(rule.outcome)) return undefined;
	// A waypoint a proof names is a goal of the reasoner, which reads that waypoint's proof and doesn't run its wayfare.
	const within = { ...scope, proofAlone: true, followed: new Set([...scope.followed, rule.outcome]) };
	for (const line of rule.proof) {
		const steps = resolve(line);
		if (steps === undefined) return { line: line.in, issue: UNREAD_ISSUE.unresolved, path, rule };
		const unread = firstUnread(steps, resolve, within);
		if (unread !== undefined) return { ...unread, rule: unread.rule === undefined ? rule : unread.rule };
	}
	return undefined;
}

/** Why `step` isn't a read within `scope`, or undefined where it is one. */
function unreadOf(step: TParsedStep, resolve: TResolveProofLine, scope: TScope): TUnread | undefined {
	const { step: declared } = step.action;
	const { path } = scope;
	if (declared.rule !== undefined) return unreadWaypoint(step, declared.rule, resolve, scope);
	if (declared.reading === undefined) {
		if (!isRead(declared)) return { line: step.in, step, issue: UNREAD_ISSUE.notRead, path };
		// An action that proves the statements it holds starts their proof apart from the proof above it, which doesn't state a negation.
		return unreadHeld(step, resolve, { ...scope, proofAlone: false });
	}
	// A reading without a statement doesn't read through one.
	if (!READS_THROUGH.includes(declared.reading) || step.statements.size === 0) {
		const issue = UNREAD_READING[declared.reading];
		return { line: step.in, step, issue: issue === undefined ? UNREAD_ISSUE.notRead : issue, path };
	}
	scope.through.push(step);
	return unreadHeld(step, resolve, declared.reading === READING.notThat ? { ...scope, proofAlone: true } : scope);
}

/** What the check of the statements a placeholder holds found: the first that isn't a read, or, where each is one, the combinators
 *  and the waypoints they read through, in the statements and in each waypoint's proof. A step among them requires the action of its
 *  own name, which a caller that holds a read alone doesn't hold. */
export type TReadCheck = { readonly unread: TUnread } | { readonly through: readonly TParsedStep[] };

/** Checks the statements a placeholder `name` holds, and returns the first that isn't a read or what they read through. */
export function readCheck(name: string, statements: readonly TParsedStep[], resolve: TResolveProofLine): TReadCheck {
	const through: TParsedStep[] = [];
	const unread = firstUnread(statements, resolve, { proofAlone: false, followed: new Set(), path: [name], through });
	return unread === undefined ? { through } : { unread };
}

/** The cause of a statement that isn't a read: `invalid` at the placeholder that holds it, by the placeholders from the checked line
 *  down to it, with why it isn't a read. */
export const unreadCause = ({ path, issue }: TUnread): Extract<TRefusalCause, { cause: typeof REFUSAL_CAUSE.invalid }> => ({
	cause: REFUSAL_CAUSE.invalid,
	field: path.join("."),
	issue,
});

// X-DECISION: where the runtime doesn't link the declaration's source, as for a step another host declares or a feature a caller sends
// as text, the remedy names the placeholder the person corrects, since a refusal states a remedy.
/** The remedy of a statement that isn't a read: the source link of the declaration that determined it, its waypoint's line or its
 *  step's declaration, where `link` links it, or else the placeholder whose statement the person corrects. */
export function unreadRemedy(unread: TUnread, link: TLinkUnread): TRemedy {
	const source = link(unread);
	if (source !== undefined) return { do: OPEN_DECLARATION, source };
	const [field] = unread.path;
	if (field === undefined) throw new Error(`the statement \`${unread.line}\` that isn't a read doesn't state the placeholder that holds it`);
	return { do: REMEDY.edit, field };
}

/** What each issue states of the step or the waypoint that determined it, for the detail of the refusal's error. */
const ISSUE_SAID: Record<TUnreadIssue, string> = {
	[UNREAD_ISSUE.notRead]: "its contract doesn't state `read: true`, and it isn't a combinator over statements that read",
	[UNREAD_ISSUE.waits]: "it proves its statements again over a duration",
	[UNREAD_ISSUE.runsWayfare]: "it runs a waypoint's wayfare where the waypoint's proof doesn't hold",
	[UNREAD_ISSUE.unproved]: "its waypoint doesn't state a proof",
	[UNREAD_ISSUE.unresolved]: "it doesn't resolve to one step",
};

/** The declaration that determined a statement that isn't a read, as the detail of its refusal names it: its waypoint, or its step's method. */
function determinedBy({ rule, step, line }: TUnread): string {
	if (rule !== undefined) return `the waypoint "${rule.outcome}" (${ruleStatedAt(rule)})`;
	return step === undefined ? `\`${line}\`` : stepMethodName(step.action.stepperName, step.action.actionName);
}

/** The refusal of the line `line` whose placeholder holds `unread`, a statement that isn't a read, with its cause and its remedy. Its
 *  detail names the step or the waypoint that determined it, for a log and a page that doesn't render the cause's fields. */
export const unreadRefusal = (line: string, unread: TUnread, link: TLinkUnread): CausedRefusal =>
	new CausedRefusal(
		unreadCause(unread),
		unreadRemedy(unread, link),
		`\`${line}\` takes a statement that reads, and \`${unread.line}\` isn't one: ${determinedBy(unread)}, ${ISSUE_SAID[unread.issue]}. State a step whose contract states \`read: true\`, or a waypoint that states a proof, beneath \`not that\` where it states a wayfare.`,
	);
