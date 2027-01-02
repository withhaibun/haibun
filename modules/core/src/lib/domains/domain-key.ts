/**
 * The grammar of a domain's key: a domain's name, or the names of a union's parts in order. The grammar of a step's phrase reads it,
 * and the declarations of a type's index read a phrase, so the module doesn't import the domains themselves.
 */

/** The domain of text a statement names, which a placeholder takes where it doesn't name a domain. */
export const DOMAIN_STRING = "string";

/** What separates the parts of a union domain's key. */
export const DOMAIN_UNION = " | ";

/** The domains a domain key names: itself, or each part of a union. */
export const domainParts = (domainKey: string): string[] => domainKey.split(DOMAIN_UNION);

/** Returns the key of the domains: their names in order, joined by DOMAIN_UNION. */
export const asDomainKey = (domains: string[]) => domains.sort().join(DOMAIN_UNION);

/** The key of a union of two or more domains: its parts joined by DOMAIN_UNION. A step's parameter of a union domain receives
 *  the resolved TStepValue, and `declareSteps` reads that from this type. */
type TUnionDomainKey = `${string}${typeof DOMAIN_UNION}${string}`;

/** The key of the union of the domains, in the order `asDomainKey` states them. Throws where fewer than two domains are given,
 *  since one domain's key is the domain's own. */
export function unionDomainKey(domains: readonly string[]): TUnionDomainKey {
	const [first, ...rest] = [...domains].sort();
	if (first === undefined || rest.length === 0)
		throw new Error(`a union domain needs two or more domains, and ${JSON.stringify(domains)} has fewer. For one domain, use the domain's own key`);
	return `${first}${DOMAIN_UNION}${rest.join(DOMAIN_UNION)}`;
}

/** Returns the key `domain`, or throws where its parts are out of order. */
export const normalizeDomainKey = (domain: string) => {
	// Split on the union separator, not on '/' which is used in variable names
	const parts = domain
		.split(DOMAIN_UNION)
		.map((selector) => selector.trim())
		.filter(Boolean);
	const normalized = asDomainKey(parts);
	if (domain !== normalized) {
		throw Error(`the domain key "${domain}" has its parts out of order. Write it as "${normalized}"`);
	}
	return normalized;
};

/** The domain key a step parameter takes: the domain its phrase names, with a union's parts in order. */
export const paramDomainKey = (declared: string): string => normalizeDomainKey(asDomainKey(domainParts(declared)));
