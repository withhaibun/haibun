/**
 * A page target's value, read once into what it states: its position among the elements its value finds, the role it names, and
 * the text it matches with how it matches it. A feature writes a target as text (`last of checkbox named exactly Note`); a locator
 * reads this typed target, so each qualifier is read in one place.
 */
import {
	DOMAIN_PAGE_ROLE,
	DOMAIN_PAGE_TEXT,
	locateRow,
	NTH_OF,
	ROLE_NAMED,
	TARGET_EXACTLY,
	TARGET_MATCHING,
	TARGET_ORDINAL,
	type TLocatorMode,
} from "../domains/web-playwright.js";

/** The way a step locates a value, with the qualifiers its row takes. */
export type TQualifiedMode = Pick<TLocatorMode, "method" | "prefix" | "suffix" | "exactly" | "matching">;

/** How a target's text matches an element's text or name: holding its words, being it whole, or by a glob with `*` wildcards. */
export const MATCH_BY = { words: "words", whole: "whole", glob: "glob" } as const;
export type TMatchBy = (typeof MATCH_BY)[keyof typeof MATCH_BY];
export type TTargetMatch = { text: string; by: TMatchBy };

/** The element a target picks among those its value finds, the nth counted from 0. */
export type TTargetPosition = { at: "first" } | { at: "last" } | { at: "nth"; index: number };

/** What a target finds: elements of a role, by the name it matches where it states one, or elements by the text it matches. */
export type TTargetFinds = { role: string; name?: TTargetMatch } | { match: TTargetMatch };

/** A page target as its value states it: what it finds, and the one it picks where it states a position. */
export type TPageTarget = { finds: TTargetFinds; position?: TTargetPosition };

/** The methods that locate a page's text, whose value doesn't state a position, and an element by its role. */
const TEXT_METHOD = locateRow(DOMAIN_PAGE_TEXT).method;
const ROLE_METHOD = locateRow(DOMAIN_PAGE_ROLE).method;

/** Returns the target `value` states, located by `mode`, matching whole where `exact` holds and the value doesn't qualify its text.
 *  A page's text can open with the words of an ordinal, so a text target is its text alone. */
export function pageTargetOf(mode: TQualifiedMode, value: string, exact: boolean): TPageTarget {
	if (mode.method === TEXT_METHOD) return { finds: { match: matchOf(mode, value, exact) } };
	const { rest, position } = positionOf(value);
	const at = rest.indexOf(ROLE_NAMED);
	const finds: TTargetFinds =
		mode.method !== ROLE_METHOD
			? { match: matchOf(mode, rest, exact) }
			: at === -1
				? { role: rest }
				: { role: rest.slice(0, at), name: matchOf(mode, rest.slice(at + ROLE_NAMED.length), false) };
	return position === undefined ? { finds } : { finds, position };
}

/** The position a value opens with, `first of`, `last of` or `<n> of` counted from 1, and the rest of the value. */
function positionOf(value: string): { rest: string; position?: TTargetPosition } {
	if (value.startsWith(TARGET_ORDINAL.first)) return { rest: value.slice(TARGET_ORDINAL.first.length), position: { at: "first" } };
	if (value.startsWith(TARGET_ORDINAL.last)) return { rest: value.slice(TARGET_ORDINAL.last.length), position: { at: "last" } };
	const nth = NTH_OF.exec(value);
	return nth === null ? { rest: value } : { rest: value.slice(nth[0].length), position: { at: "nth", index: Number(nth[1]) - 1 } };
}

/** How a text matches: by a glob where it states `TARGET_MATCHING`, whole where it states `TARGET_EXACTLY`, each in a way that
 *  takes it, and otherwise whole where `exact` holds and by its words where it doesn't. */
function matchOf({ exactly, matching }: TQualifiedMode, text: string, exact: boolean): TTargetMatch {
	if (matching && text.startsWith(TARGET_MATCHING)) return { text: text.slice(TARGET_MATCHING.length), by: MATCH_BY.glob };
	if (exactly && text.startsWith(TARGET_EXACTLY)) return { text: text.slice(TARGET_EXACTLY.length), by: MATCH_BY.whole };
	return { text, by: exact ? MATCH_BY.whole : MATCH_BY.words };
}
