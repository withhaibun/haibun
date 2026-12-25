/**
 * The readings of a line that holds a connective. A connective joins statements where it is outside a quoted or a backticked term and a JSON value, and where the text on
 * each side of it is a statement, so the words of a pattern may hold ` and `, as those of `the page and its visit are held` do. A line that reads in two ways states both
 * readings, and the resolver refuses it.
 */
import { HEADINGS, Origin } from "../../domains/protocol.js";
import { DOMAIN_STATEMENT } from "../../domains/domains.js";
import { LOOSENESS, IMPLICATION_PATTERN, IMPLICATION_WORDS, JOINING_WORDS, LIST_CONNECTIVES, takenBy, type TListConnective, type TLooseness } from "../domains/connectives.js";
import { READING, statedOptions, type TStepAction } from "../domains/stepper.js";
import { literalTerm, renderStepLine } from "./named-vars.js";
import { patternOfStep } from "./predicate-registry.js";
import { holdsOutside, placesOutside } from "../domains/quoted-term.js";

/** Whether `text` holds the words of a connective outside a quoted or a backticked term and a JSON value. */
export const holdsConnective = (text: string): boolean => JOINING_WORDS.some((words) => holdsOutside(text, words));

/** The texts the connectives of `text` stand between, each a statement where `text` reads. An implication that follows a connective is one text. */
export function textsJoined(text: string): string[] {
	const texts: string[] = [];
	let start = text.startsWith(IMPLICATION_WORDS.if) ? IMPLICATION_WORDS.if.length : 0;
	const places = JOINING_WORDS.flatMap((words) => Array.from(placesOutside(text, words), (at) => ({ at, end: at + words.length }))).sort((a, b) => a.at - b.at);
	for (const { at, end } of places) {
		if (at < start) continue;
		texts.push(text.slice(start, at));
		start = end;
		if (text.startsWith(IMPLICATION_WORDS.if, start)) break;
	}
	return texts.length === 0 ? [text] : [...texts, text.slice(start)];
}

/** One reading of a text: the step it parses to, and, where a connective joins statements, the text of each, by the place of the step's pattern that holds it. */
export type TLineReading = { readonly action: TStepAction; readonly joined?: Readonly<Record<string, readonly string[]>> };

/** Statements joined by a connective's words, with brackets around each. */
export const bracketed = (statements: readonly string[], words = ""): string => statements.map((statement) => `[${statement}]`).join(words);

/** A reading as its line, with brackets around each statement it holds, such as `[on host 9, passes] and [fails]`. */
export function readingText({ action, joined }: TLineReading): string {
	const pattern = patternOfStep(action, action.step.rule);
	const terms = Object.entries({ ...action.stepValuesMap }).map(([name, { term, domain, origin }]) => {
		const words = LIST_CONNECTIVES.get(domain)?.words;
		const statements = joined?.[name] === undefined ? [term] : joined[name];
		if (takenBy(domain) !== undefined) return [name, bracketed(statements, words)];
		return [name, origin === Origin.quoted ? literalTerm(term, domain) : term];
	});
	return renderStepLine(pattern, Object.fromEntries(terms), statedOptions(action));
}

/** Whether a step's line is a statement, which a connective joins to another: a heading and a waypoint's own line aren't. */
const isStatement = ({ actionName, step }: TStepAction): boolean => !HEADINGS.includes(actionName) && step.reading !== READING.waypoint;

/** The most ways to join a text's statements that a reading of it holds: two state that the text has several, and the refusal of a line states them. */
export const MOST_READINGS = 2;
// C-DECISION: the bound counts the characters of the texts read and not the statements joined, since the time of a parse follows them. A line of 50 statements of 40
// characters is within it, and so is a line that holds a document of any length and joins a few statements.
/** The most characters of texts within a line that a parse reads beyond those of `TIMES_READ` times the whole line. */
const MOST_CHARACTERS_READ = 1_000_000;
const TIMES_READ = 8;
/** The refusal of a line whose connectives and qualifiers divide it into more texts than a parse reads. */
export const TOO_MANY_JOINED_REFUSAL = "the line joins more statements than a parse reads; state its statements on lines of their own";

/**
 * Reads one line. It holds the steps of each text within the line and the ways its connectives divide the text, so a text that two divisions share is read once, and it stops
 * dividing a text once it holds `MOST_READINGS` ways. A line that joins n statements therefore has in the order of n² texts to read, and a line is refused once the texts read
 * hold more characters than `MOST_CHARACTERS_READ` and `TIMES_READ` times its own.
 */
export class LineReadings {
	private readonly clausesOf = new Map<string, readonly TLineReading[]>();
	private readonly joinedOf = new Map<string, readonly TLineReading[]>();
	private readonly divisionsOf = new Map<string, readonly (readonly string[])[]>();
	private unread: number;

	/** `stepsOf` returns each step whose pattern takes the whole of a text within `line`, and `connectives` holds each connective's step by its pattern, where a stepper declares it. */
	constructor(
		line: string,
		private readonly stepsOf: (text: string) => readonly TStepAction[],
		private readonly connectives: ReadonlyMap<string, TStepAction>,
	) {
		this.unread = MOST_CHARACTERS_READ + TIMES_READ * line.length;
	}

	/** The readings of `text` as a statement that holds together at least as tightly as `looseness` states: each step whose pattern takes the whole of it, and up to
	 *  `MOST_READINGS` ways its connectives join statements. The steps don't count towards the ways, since the domain of a term can refuse a step. */
	of(text: string, looseness: TLooseness): readonly TLineReading[] {
		return [...this.clauses(text), ...this.joined(text, looseness)];
	}

	/** The ways `connective` joins the statements of `text`, up to `MOST_READINGS`. */
	joinedBy(text: string, connective: Pick<TListConnective, "words" | "takes">): readonly (readonly string[])[] {
		return heldIn(this.divisionsOf, `${connective.words}${text}`, () => upTo(MOST_READINGS, this.divisions(text, connective)));
	}

	/** Whether `text` reads as a statement that holds together at least as tightly as `looseness` states. */
	reads(text: string, looseness: TLooseness): boolean {
		return this.clauses(text).some(({ action }) => isStatement(action)) || this.joined(text, looseness).length > 0;
	}

	/** Whether each statement the places of a step hold reads. */
	holds({ stepValuesMap }: TStepAction): boolean {
		return Object.values({ ...stepValuesMap }).every(({ domain, term }) => {
			const takes = takenBy(domain);
			return takes === undefined || this.reads(term, takes);
		});
	}

	/** Each step whose pattern takes the whole of `text`, where each statement its places hold reads. */
	private clauses(text: string): readonly TLineReading[] {
		return heldIn(this.clausesOf, text, () => {
			this.unread -= text.length;
			if (this.unread < 0) throw Error(TOO_MANY_JOINED_REFUSAL);
			return this.stepsOf(text)
				.filter((action) => this.holds(action))
				.map((action) => ({ action }));
		});
	}

	/** The ways the connectives of `text` join its statements, up to `MOST_READINGS`. */
	private joined(text: string, looseness: TLooseness): readonly TLineReading[] {
		return heldIn(this.joinedOf, `${looseness} ${text}`, () =>
			upTo(MOST_READINGS, text.startsWith(IMPLICATION_WORDS.if) ? this.implications(text, looseness) : this.lists(text, looseness)),
		);
	}

	// C-DECISION: both places of an implication take any statement, an implication among them, since `if A then if B then C` has one reading. `and` and `or` don't
	// join an implication, since a reader couldn't see where its action ends.
	/** Each reading of `text` as an implication: a condition and an action on the two sides of one `then`. */
	private *implications(text: string, looseness: TLooseness): Generator<TLineReading> {
		const connective = this.connectives.get(IMPLICATION_PATTERN);
		if (looseness < LOOSENESS.implication || connective === undefined) return;
		for (const at of placesOutside(text, IMPLICATION_WORDS.then)) {
			const condition = text.slice(IMPLICATION_WORDS.if.length, at).trim();
			const action = text.slice(at + IMPLICATION_WORDS.then.length).trim();
			if (!this.reads(condition, LOOSENESS.implication) || !this.reads(action, LOOSENESS.implication)) continue;
			const stated = (term: string) => ({ term, domain: DOMAIN_STATEMENT, origin: Origin.defined });
			yield {
				action: { ...connective, stepValuesMap: { condition: stated(condition), action: stated(action) }, options: [] },
				joined: { condition: [condition], action: [action] },
			};
		}
	}

	/** Each reading of `text` as statements that `or` or `and` joins. */
	private *lists(text: string, looseness: TLooseness): Generator<TLineReading> {
		for (const [domain, list] of LIST_CONNECTIVES) {
			const connective = this.connectives.get(list.pattern);
			if (looseness < list.looseness || connective === undefined) continue;
			const action = { ...connective, stepValuesMap: { [list.place]: { term: text, domain, origin: Origin.defined } }, options: [] };
			for (const statements of this.joinedBy(text, list)) yield { action, joined: { [list.place]: statements } };
		}
	}

	/** Each division of `text` at a connective's words into two statements or more, each of which holds together at least as tightly as `takes` states. The words after a place are
	 *  read before those ahead of it, so a list of values, whose last value isn't a statement, is read once from its end. */
	private *divisions(text: string, connective: Pick<TListConnective, "words" | "takes">): Generator<readonly string[]> {
		const { words, takes } = connective;
		for (const at of placesOutside(text, words)) {
			const rest = text.slice(at + words.length).trim();
			const after = [...(this.reads(rest, takes) ? [[rest]] : []), ...this.joinedBy(rest, connective)];
			const first = text.slice(0, at).trim();
			if (after.length > 0 && this.reads(first, takes)) yield* after.map((statements) => [first, ...statements]);
		}
	}
}

/** What `held` holds at `key`, which `read` states the first time. */
function heldIn<T>(held: Map<string, T>, key: string, read: () => T): T {
	const found = held.get(key);
	if (found !== undefined) return found;
	const stated = read();
	held.set(key, stated);
	return stated;
}

/** The first `most` of `values`, of which no more are derived. */
const upTo = <T>(most: number, values: Iterable<T>): T[] => Iterator.from(values).take(most).toArray();
