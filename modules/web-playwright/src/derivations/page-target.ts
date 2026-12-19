/**
 * A page target's value, read once into what it states: its position among the elements its value finds, the role it names, and
 * the text it matches with how it matches it. A feature writes a target as text (`last of checkbox named exactly Note`); a locator
 * reads this typed target, so each qualifier is read in one place.
 */
import { writtenTargetOf } from "@haibun/core/lib/domains/domain-definition.js";
import type { TConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import {
	CONCERN_METHOD,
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

/** What a target finds: elements of a role, by the name it matches where it states one, elements by the text it matches, or the
 *  elements of a concern, by the key it matches where the concern is a keyed page target. */
export type TTargetFinds = { role: string; name?: TTargetMatch } | { match: TTargetMatch } | { concern: string; key?: TTargetMatch };
/** The page targets the concern catalog declares, by each target's concern. */
export type TPageTargets = TConcernCatalog["targets"];

/** A page target as its value states it: what it finds, and the one it picks where it states a position. */
export type TPageTarget = { finds: TTargetFinds; position?: TTargetPosition };

/** The methods that locate a page's text, whose value doesn't state a position, and an element by its role. */
const TEXT_METHOD = locateRow(DOMAIN_PAGE_TEXT).method;
const ROLE_METHOD = locateRow(DOMAIN_PAGE_ROLE).method;

/** Returns the target `value` states, located by `mode`, matching whole where `exact` holds and the value doesn't qualify its text.
 *  A page's text can open with the words of an ordinal, so a text target is its text alone. A concern's target is read against
 *  `targets`, the page targets the concern catalog declares. */
export function pageTargetOf(mode: TQualifiedMode, value: string, exact: boolean, targets: TPageTargets): TPageTarget {
	if (mode.method === TEXT_METHOD) return { finds: { match: matchOf(mode, value, exact) } };
	const { rest, position } = positionOf(value);
	const at = rest.indexOf(ROLE_NAMED);
	const finds: TTargetFinds =
		mode.method === CONCERN_METHOD
			? concernFinds(mode, rest, targets)
			: mode.method !== ROLE_METHOD
				? { match: matchOf(mode, rest, exact) }
				: at === -1
					? { role: rest }
					: { role: rest.slice(0, at), name: matchOf(mode, rest.slice(at + ROLE_NAMED.length), false) };
	return position === undefined ? { finds } : { finds, position };
}

/** The refusal for a key given to a concern the catalog doesn't declare keyed, so the key can't be used with it. */
export const keyNotTakenRefusal = (concern: string, key: string): string =>
	`${concern} isn't a page target that takes a key, so the key ${JSON.stringify(key)} can't be used with it. Write ${concern} alone, or use a target the catalog declares as keyed`;

/** The elements a concern's target finds: the elements of its concern, and those of a keyed page target whose key is the key it
 *  states, or matches it as a glob with `*` wildcards where the value opens with `TARGET_MATCHING`. Throws for a value that isn't
 *  a concern's target, and for a key on a concern the catalog doesn't declare keyed. */
function concernFinds(mode: TQualifiedMode, value: string, targets: TPageTargets): TTargetFinds {
	const glob = mode.matching && value.startsWith(TARGET_MATCHING);
	const written = writtenTargetOf(glob ? value.slice(TARGET_MATCHING.length) : value);
	if (written === undefined)
		throw new Error(`${value} isn't a valid page target. Write a concern's CURIE, such as shu:chat-submit, followed by its key as a JSON string when the target takes a key`);
	if (written.key === undefined) return { concern: written.concern };
	if (targets[written.concern]?.keyed !== true) throw new Error(keyNotTakenRefusal(written.concern, written.key));
	return { concern: written.concern, key: { text: written.key, by: glob ? MATCH_BY.glob : MATCH_BY.whole } };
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
