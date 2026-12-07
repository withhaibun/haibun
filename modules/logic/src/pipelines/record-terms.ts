/**
 * The N3 terms of the records of a set of declared domains, made from the served context and its processed term definitions, which the
 * jsonld processor resolves. The terms are held for each set of domains and each records' namespace.
 */
import { buildConcernCatalog, getJsonLdContext, type TConcernCatalog } from "@haibun/core/lib/domains/hypermedia.js";
import { HAIBUN_NS, type TRecordNamespace, type TRegisteredDomain } from "@haibun/core/lib/domains/resources.js";
import { resolveTermDefinitions } from "@haibun/core/lib/records/pipelines/term-definitions.js";
import { recordTerms, type TRecordTerms } from "../derivations/n3.js";

/** Returns the N3 terms of the records of the types a concern catalog states, under the served `context` and its processed definitions. */
export const recordTermsUnder = async (catalog: TConcernCatalog, context: Record<string, unknown>, records: TRecordNamespace): Promise<TRecordTerms> =>
	recordTerms(catalog, context, records, await resolveTermDefinitions(context, Object.keys(catalog.persisted)));

/** The terms of each set of declared domains: the domains they were made of, and the terms by the prefix and namespace of the
 *  records they name. */
const termsHeld = new WeakMap<Readonly<Record<string, TRegisteredDomain>>, { declared: string; byNamespace: Map<string, Promise<TRecordTerms>> }>();

/** Returns the N3 terms of the records of the types `domains` declares, under the served context: made once for the domains the
 *  set holds and its records' namespace, and made again where a feature declared a type since. */
export function recordTermsOf(domains: Readonly<Record<string, TRegisteredDomain>>, records: TRecordNamespace): Promise<TRecordTerms> {
	const declared = Object.keys(domains).join("\n");
	const held = termsHeld.get(domains);
	const byNamespace = held !== undefined && held.declared === declared ? held.byNamespace : new Map<string, Promise<TRecordTerms>>();
	if (held === undefined || held.byNamespace !== byNamespace) termsHeld.set(domains, { declared, byNamespace });
	const key = `${records.prefix} ${records.namespace}`;
	const made = byNamespace.get(key);
	if (made !== undefined) return made;
	const terms = recordTermsUnder(buildConcernCatalog(domains, []), getJsonLdContext(domains, HAIBUN_NS, records)["@context"], records);
	byNamespace.set(key, terms);
	return terms;
}
