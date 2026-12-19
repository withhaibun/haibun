/** The row of `PAGE_LOCATORS` a page target's domain selects, which names the Playwright method that finds it. */
import { DOMAIN_STRING, domainParts } from "@haibun/core/lib/domains/domains.js";
import type { TStepValue } from "@haibun/core/lib/domains/protocol.js";
import {
	DOMAIN_PAGE_TARGET,
	literalLocatorRow,
	isDomainLocator,
	PAGE_LOCATORS,
	type TDomainLocator,
	type TFindWay,
	type TWayLocator,
	WAY_LOCATORS,
} from "../domains/web-playwright.js";

/** The refusal for parts of a domain key that name no locator domain. */
export const noLocatorDomainRefusal = (parts: string[]): string => `none of ${parts.join(", ")} is a locator domain. A page target takes a value of ${DOMAIN_PAGE_TARGET}.`;

/** Selects the first row of `PAGE_LOCATORS` whose domain the parts of a domain key contain. Page text comes first, since a
 *  literal's domain is the whole page-target union and a literal is text the page shows. */
export function pickLocator(parts: string[]): TDomainLocator {
	const row = PAGE_LOCATORS.filter(isDomainLocator).find(({ domain }) => parts.includes(domain));
	if (row === undefined) throw new Error(noLocatorDomainRefusal(parts));
	return row;
}

/** The row of `PAGE_LOCATORS` that locates a page target. A literal, or a value of a string variable, that is a concern's CURIE
 *  (`shu:actions-bar`) names the element of that concern; any other is page text. */
export function locatorOf(target: TStepValue): TDomainLocator {
	const literal = target.domain === DOMAIN_STRING || target.domain === DOMAIN_PAGE_TARGET;
	return literal ? literalLocatorRow(String(target.value)) : pickLocator(domainParts(target.domain));
}

/** The row of `PAGE_LOCATORS` a click by way names. */
export function wayLocator(way: TFindWay): TWayLocator {
	const row = WAY_LOCATORS.find((locator) => locator.way === way);
	if (row === undefined) throw new Error(`${way} isn't a way to find the element to click. Use one of ${WAY_LOCATORS.map((locator) => locator.way).join(", ")}.`);
	return row;
}
