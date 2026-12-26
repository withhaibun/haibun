/**
 * Compiles a class expression to the filters a store's index runs: a named class that is a type the store holds is the type it
 * reads, a field's or a relation's `value` is `eq`, an `or` of one property's values is `in`, a facet is a comparison, and a
 * `pattern` of plain text is `contains`, or `startsWith` where it is anchored at the start. A relation's filter names the relations
 * beneath it too, since a link of one of them is a link of it. The rest, a subclass, `some` over a relation, `inverse`, a field the
 * type doesn't declare or a pattern that isn't plain text, needs entailment, so the reasoner reads it. The result states each part in
 * Manchester syntax, so a page and a proof name where it ran.
 */
import { itemAt } from "../../domains/item-at.js";
import { MAX_BOX_CELLS, startsWithOneOf, type TRan, type TSearchCondition } from "../../steps/domains/quad-types.js";
import { allOf, FACET, idOfAddress, manchesterOf, textComparison, type TClassExpression, type TFacet } from "../domains/class-expression.js";
import { relationsBeneath } from "./filter-targets.js";

/** A compiled expression: the type it reads, the filters the index runs, the part the reasoner entails, and where each ran. */
export type TCompiledExpression = { label?: string; filters: TSearchCondition[]; entailed?: TClassExpression; ran: TRan };
/** The types a store holds, the fields and relations a filter of each names, and the shared vocabulary's relation that classifies each of its relations. */
export type TFilterable = { types: readonly string[]; fieldsOf: (label: string) => readonly string[]; relsOf: (label: string) => Readonly<Record<string, string>> };
/** What a filter of one type names: its fields and relations, and what classifies each relation. */
type TNamed = { fields: readonly string[]; rels: Readonly<Record<string, string>> };

/** The comparison each ordering facet runs as. */
const COMPARED: Record<Exclude<TFacet, typeof FACET.pattern>, TSearchCondition["operator"]> = {
	[FACET.atLeast]: "gte",
	[FACET.above]: "gt",
	[FACET.atMost]: "lte",
	[FACET.below]: "lt",
};

/** Returns the condition that a record links to `address` through `relation` or a relation beneath it, or, where `relation` is a field and not a relation, holds its id. */
function linkedTo(relation: string, address: string, { rels }: TNamed): TSearchCondition {
	if (!(relation in rels)) return { predicate: relation, operator: "eq", value: idOfAddress(address) };
	const beneath = relationsBeneath(relation, rels);
	return { predicate: relation, operator: "eq", value: address, ...(beneath.length === 0 ? {} : { beneath }) };
}

/** Returns the filters of a restriction the index runs on what a filter of the type names, or undefined where it needs entailment. */
function filtersOf(part: TClassExpression, named: TNamed): TSearchCondition[] | undefined {
	if ("or" in part) {
		const each = part.or.map((alternative) => filtersOf(alternative, named));
		const single = each.flatMap((held) => (held?.length === 1 ? held : []));
		if (single.length !== each.length || single.length === 0) return undefined;
		const { predicate, operator, beneath } = itemAt(single, 0);
		if (single.some((held) => held.predicate !== predicate)) return undefined;
		if (single.length === 2) {
			const lower = single.find((held) => held.operator === "lte");
			const upper = single.find((held) => held.operator === "gte");
			if (lower !== undefined && upper !== undefined) return [{ predicate, operator: "outside", value: lower.value, value2: upper.value }];
		}
		if (single.some((held) => held.operator !== operator)) return undefined;
		const values = single.map(({ value }) => value);
		if (operator === "eq") return [{ predicate, operator: "in", value: itemAt(values, 0), values, ...(beneath === undefined ? {} : { beneath }) }];
		if (operator === "startsWith" && values.length <= MAX_BOX_CELLS) return [startsWithOneOf(predicate, values)];
		return undefined;
	}
	if (!("property" in part) || part.inverse || !named.fields.includes(part.property)) return undefined;
	if ("literal" in part) return [{ predicate: part.property, operator: "eq", value: part.literal.lexical }];
	if ("value" in part) return [linkedTo(part.property, part.value, named)];
	if (!("range" in part)) return undefined;
	const facets = part.range.facets.map(({ facet, literal }) => {
		if (facet !== FACET.pattern) return { predicate: part.property, operator: COMPARED[facet], value: literal.lexical };
		const text = textComparison(literal.lexical);
		return text === undefined ? undefined : { predicate: part.property, ...text };
	});
	return facets.every((facet) => facet !== undefined) ? facets : undefined;
}

/** Returns the read `expression` states within `label`, where a read names one: the type, the filters of the index, and the
 *  part the reasoner entails. */
export function compiledExpression(expression: TClassExpression, label: string | undefined, filterable: TFilterable): TCompiledExpression {
	const parts = "and" in expression ? expression.and : [expression];
	const typed = parts.flatMap((part) => ("named" in part && filterable.types.includes(part.named) && (label === undefined || label === part.named) ? [part.named] : []));
	const read = label === undefined ? typed[0] : label;
	const names: TNamed = read === undefined ? { fields: [], rels: {} } : { fields: filterable.fieldsOf(read), rels: filterable.relsOf(read) };
	const indexed: TClassExpression[] = [];
	const entailed: TClassExpression[] = [];
	const filters: TSearchCondition[] = [];
	for (const part of parts) {
		const held = "named" in part ? (part.named === read ? [] : undefined) : filtersOf(part, names);
		if (held === undefined) entailed.push(part);
		else {
			indexed.push(part);
			filters.push(...held);
		}
	}
	const ran: TRan = { ...(indexed.length === 0 ? {} : { index: manchesterOf(allOf(indexed)) }), ...(entailed.length === 0 ? {} : { reasoner: manchesterOf(allOf(entailed)) }) };
	return { ...(read === undefined ? {} : { label: read }), filters, ...(entailed.length === 0 ? {} : { entailed: allOf(entailed) }), ran };
}

/** The refusal of a read narrowed by `expression`, which needs the reasoner, that names no type of record to return. */
export const unlabelledEntailmentRefusal = (expression: string): string =>
	`\`${expression}\` needs the reasoner, and this read doesn't say which type of record to return. Name the type of the records in label, or read them with \`individuals of\`.`;

/** Returns `expression` compiled within `label` for a read that runs a store's index alone, which `reader` names: a part that
 *  needs entailment throws, naming the part and the reader. */
export function indexCompiled(expression: TClassExpression, label: string | undefined, filterable: TFilterable, reader: string): TCompiledExpression {
	const compiled = compiledExpression(expression, label, filterable);
	if (compiled.entailed !== undefined) throw new Error(`${reader} reads only the store's index and can't use the reasoner, which \`${compiled.ran.reasoner}\` needs`);
	return compiled;
}
