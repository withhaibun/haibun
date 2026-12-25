/** The link grammar's vocabulary as a page's catalog states it: each rel's range, each type, its id field and the field each term maps to. */
import { LinkRelations } from "@haibun/core/lib/domains/link-relations.js";
import { locatedAtOf, type TLinkVocabulary } from "@haibun/core/lib/mdld/domains/typed-links.js";
import type { ConcernCatalogModel } from "@haibun/core/lib/records/derivations/concern-type.js";

/** The vocabulary of `catalog`: a declared rel's range, and an edge a type declares is a link to a record. A type maps a term to the field
 *  that declares it, and a page reads each level a type holds, so a type states no levels here. */
export function catalogVocabulary(catalog: ConcernCatalogModel): TLinkVocabulary {
	const ranges = new Map<string, string>(Object.values(LinkRelations).flatMap((entry) => ((entry as { abstract?: boolean }).abstract ? [] : [[entry.rel, entry.range]])));
	for (const edge of Object.keys(catalog.edgeRels)) ranges.set(edge, "iri");
	return {
		relRange: (rel) => ranges.get(rel) as ReturnType<TLinkVocabulary["relRange"]>,
		isType: (name) => catalog.type(name) !== undefined,
		types: () => catalog.labels,
		typeOf: (name) => {
			const type = catalog.type(name);
			if (type === undefined) return undefined;
			return {
				levels: [],
				id: type.idField,
				...(type.locatingField === undefined ? {} : { locatedBy: type.locatingField }),
				instrumentation: type.declared.instrumentation === true,
				fieldOf: (term) => Object.keys(type.fields).find((field) => type.fields[field] === term),
				rangeOf: () => undefined,
			};
		},
		locatedAt: locatedAtOf(catalog.types.flatMap(({ label, locatingField }) => (locatingField === undefined ? [] : [{ scheme: "", persistedAs: label }]))),
	};
}
