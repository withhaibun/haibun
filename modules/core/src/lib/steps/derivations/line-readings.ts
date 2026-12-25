/**
 * The readings of a line that holds a connective. A connective joins statements where it is outside a quoted or a backticked term and a JSON value, and where the text on
 * each side of it is a statement, so the words of a pattern may hold ` and `, as those of `the page and its visit are held` do. A line that reads in two ways states both
 * readings, and the resolver refuses it.
 */
import { HEADINGS, Origin } from "../../domains/protocol.js";
import { DOMAIN_STATEMENT } from "../../domains/domains.js";
import { LOOSENESS, IMPLICATION_PATTERN, IMPLICATION_WORDS, JOINING_WORDS, LIST_CONNECTIVES, takenBy, type TLooseness } from "../domains/connectives.js";
import { READING, statedOptions, type TStepAction } from "../domains/stepper.js";
import { literalTerm, renderStepLine } from "./named-vars.js";
import { patternOfStep } from "./predicate-registry.js";

/** The delimiters a connective isn't read within: a quoted or a backticked term, and a JSON value. */
const PAIRED: Readonly<Record<string, string>> = { '"': '"', "`": "`", "{": "}", "[": "]" };

/** Each place of `words` in `text` outside a quoted or a backticked term and a JSON value. */
function placesOf(text: string, words: string): number[] {
	const open: string[] = [];
	const places: number[] = [];
	for (let at = 0; at < text.length; at++) {
		const char = text.charAt(at);
		const closing = open.at(-1);
		if (closing === '"' && char === "\\") at++;
		else if (closing === '"' || closing === "`") {
			if (char === closing) open.pop();
		} else if (char === closing) open.pop();
		else if (PAIRED[char] !== undefined) open.push(PAIRED[char]);
		else if (open.length === 0 && text.startsWith(words, at)) places.push(at);
	}
	return places;
}

/** Whether `text` holds the words of a connective outside a quoted or a backticked term and a JSON value. */
export const holdsConnective = (text: string): boolean => JOINING_WORDS.some((words) => text.includes(words) && placesOf(text, words).length > 0);

/** The texts the connectives of `text` stand between, each a statement where `text` reads. An implication that follows a connective is one text. */
export function textsJoined(text: string): string[] {
	const opened = text.startsWith(IMPLICATION_WORDS.if) ? text.slice(IMPLICATION_WORDS.if.length) : text;
	const [next] = JOINING_WORDS.flatMap((words) =>
		placesOf(opened, words)
			.slice(0, 1)
			.map((at) => ({ at, end: at + words.length })),
	).sort((a, b) => a.at - b.at);
	if (next === undefined) return [text];
	const rest = opened.slice(next.end);
	return [opened.slice(0, next.at), ...(rest.startsWith(IMPLICATION_WORDS.if) ? [rest] : textsJoined(rest))];
}

/** One reading of a text: the step it parses to, and, where a connective joins statements, the text of each, by the place of the step's pattern that holds it. */
export type TLineReading = { readonly action: TStepAction; readonly joined?: Readonly<Record<string, readonly string[]>> };

/** A reading as its line, with brackets around each statement it holds, such as `[on host 9, passes] and [fails]`. */
export function readingText({ action, joined }: TLineReading): string {
	const pattern = patternOfStep(action, action.step.rule);
	const terms = Object.entries({ ...action.stepValuesMap }).map(([name, { term, domain, origin }]) => {
		const words = LIST_CONNECTIVES.get(domain)?.words;
		const statements = joined?.[name] === undefined ? [term] : joined[name];
		if (takenBy(domain) !== undefined) return [name, statements.map((statement) => `[${statement}]`).join(words)];
		return [name, origin === Origin.quoted ? literalTerm(term, domain) : term];
	});
	return renderStepLine(pattern, Object.fromEntries(terms), statedOptions(action));
}

/** Whether a step's line is a statement, which a connective joins to another: a heading and a waypoint's own line aren't. */
const isStatement = ({ actionName, step }: TStepAction): boolean => !HEADINGS.includes(actionName) && step.reading !== READING.waypoint;

/** Reads one line, and holds the readings of each text within it, so a text two divisions of the line share is read once. */
export class LineReadings {
	private readonly held = new Map<string, readonly TLineReading[]>();

	/** `stepsOf` returns each step whose pattern takes the whole of a text, and `connectives` holds each connective's step by its pattern, where a stepper declares it. */
	constructor(
		private readonly stepsOf: (text: string) => readonly TStepAction[],
		private readonly connectives: ReadonlyMap<string, TStepAction>,
	) {}

	/** Each reading of `text` as a statement that holds together at least as tightly as `looseness` states: a step whose pattern takes the whole of it, or a way its connectives join
	 *  statements. */
	of(text: string, looseness: TLooseness): readonly TLineReading[] {
		const key = `${looseness} ${text}`;
		const held = this.held.get(key);
		if (held !== undefined) return held;
		const readings = [...this.clauses(text), ...(text.startsWith(IMPLICATION_WORDS.if) ? this.implications(text, looseness) : this.lists(text, looseness))];
		this.held.set(key, readings);
		return readings;
	}

	/** Whether `text` reads as a statement that holds together at least as tightly as `looseness` states. */
	reads(text: string, looseness: TLooseness): boolean {
		return this.of(text, looseness).some(({ action }) => isStatement(action));
	}

	/** Each step whose pattern takes the whole of `text`, where each statement its places hold reads. */
	private clauses(text: string): TLineReading[] {
		const heldRead = ({ stepValuesMap }: TStepAction) =>
			Object.values({ ...stepValuesMap }).every(({ domain, term }) => {
				const takes = takenBy(domain);
				return takes === undefined || this.reads(term, takes);
			});
		return this.stepsOf(text)
			.filter(heldRead)
			.map((action) => ({ action }));
	}

	// C-DECISION: both places of an implication take any statement, an implication among them, since `if A then if B then C` has one reading. `and` and `or` don't
	// join an implication, since a reader couldn't see where its action ends.
	/** Each reading of `text` as an implication: a condition and an action on the two sides of one `then`. */
	private implications(text: string, looseness: TLooseness): TLineReading[] {
		const connective = this.connectives.get(IMPLICATION_PATTERN);
		if (looseness < LOOSENESS.implication || connective === undefined) return [];
		return placesOf(text, IMPLICATION_WORDS.then).flatMap((at) => {
			const condition = text.slice(IMPLICATION_WORDS.if.length, at).trim();
			const action = text.slice(at + IMPLICATION_WORDS.then.length).trim();
			if (!this.reads(condition, LOOSENESS.implication) || !this.reads(action, LOOSENESS.implication)) return [];
			const stated = (term: string) => ({ term, domain: DOMAIN_STATEMENT, origin: Origin.defined });
			return [
				{ action: { ...connective, stepValuesMap: { condition: stated(condition), action: stated(action) }, options: [] }, joined: { condition: [condition], action: [action] } },
			];
		});
	}

	/** Each reading of `text` as statements that `or` or `and` joins. */
	private lists(text: string, looseness: TLooseness): TLineReading[] {
		return [...LIST_CONNECTIVES].flatMap(([domain, { words, pattern, place, takes, looseness: joins }]) => {
			const connective = this.connectives.get(pattern);
			if (looseness < joins || connective === undefined) return [];
			const action = { ...connective, stepValuesMap: { [place]: { term: text, domain, origin: Origin.defined } }, options: [] };
			return this.divisions(text, words, takes).map((statements) => ({ action, joined: { [place]: statements } }));
		});
	}

	/** Each division of `text` at `words` into two statements or more, each of which holds together at least as tightly as `takes` states. */
	private divisions(text: string, words: string, takes: TLooseness): string[][] {
		return placesOf(text, words).flatMap((at) => {
			const first = text.slice(0, at).trim();
			if (!this.reads(first, takes)) return [];
			const rest = text.slice(at + words.length).trim();
			return [...(this.reads(rest, takes) ? [[first, rest]] : []), ...this.divisions(rest, words, takes).map((statements) => [first, ...statements])];
		});
	}
}
