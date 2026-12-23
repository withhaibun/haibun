/** The link grammar's vocabulary as a page's catalog states it: each rel's range, each type, its id field and the field each term maps to. */
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { locatedAtOf, type TLinkVocabulary } from "@haibun/core/lib/mdld/domains/typed-links.js";
import type { TCatalog } from "./catalog.js";

/** The vocabulary of `catalog`: a declared rel's range, and an edge a type declares is a link to a record. A type maps a term to the field
 *  that declares it, and a page reads each level a type holds, so a type states no levels here. */
export function catalogVocabulary(catalog: Pick<TCatalog, "types" | "idFields" | "fieldRels" | "edgeRels" | "instrumentationTypes" | "locatingFields">): TLinkVocabulary {
	const ranges = new Map<string, string>(Object.values(LinkRelations).flatMap((entry) => ((entry as { abstract?: boolean }).abstract ? [] : [[entry.rel, entry.range]])));
	for (const edge of Object.keys(catalog.edgeRels)) ranges.set(edge, "iri");
	const types = new Set(catalog.types);
	return {
		relRange: (rel) => ranges.get(rel) as ReturnType<TLinkVocabulary["relRange"]>,
		isType: (name) => types.has(name),
		types: () => [...types],
		typeOf: (name) => {
			const id = catalog.idFields[name];
			if (!types.has(name) || id === undefined) return undefined;
			const fields = Object.entries(catalog.fieldRels[name] ?? {});
			const locatedBy = catalog.locatingFields[name];
			return {
				levels: [],
				id,
				...(locatedBy === undefined ? {} : { locatedBy }),
				instrumentation: catalog.instrumentationTypes.has(name),
				fieldOf: (term) => fields.find(([, rel]) => rel === term)?.[0],
				rangeOf: () => undefined,
			};
		},
		locatedAt: locatedAtOf(Object.keys(catalog.locatingFields).map((persistedAs) => ({ scheme: "", persistedAs }))),
	};
}
