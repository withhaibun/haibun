/**
 * The members of a class expression among the records a graph's facts state, read from those facts alone: a record is a member of a
 * value or a literal restriction where a fact states it, of `some` where a fact links it to a member of the filler, and of an inverse
 * `some` where a member of the filler links to it. A graph that holds facts without axioms entails these members and no others, so
 * a page that holds what a site served reads the members the site's reasoner returns for the records the page holds. A named class
 * other than the type, and a datatype range inside a restriction, need axioms or comparisons the facts don't state, so they throw.
 */
import type { TQuad } from "../../steps/domains/quad-types.js";
import { idOfAddress, manchesterOf, type TClassExpression } from "../domains/class-expression.js";

/** Returns the relation the field `property` of the type `label` declares, or undefined where the type doesn't declare the field. */
export type TRelOf = (label: string, property: string) => string | undefined;
/** The refusal of a class other than the type being read, whose membership needs the reasoner. */
export const notTheTypeBeingReadRefusal = (named: string, type: string): string =>
	`\`${named}\` isn't the type being read (${type}). Membership of any other class needs the reasoner and can't be read from a graph's facts alone.`;
/** The refusal of a field the type doesn't declare, naming the class expression that uses it. */
export const undeclaredFieldRefusal = (type: string, property: string, manchester: string): string =>
	`the type ${type} has no field named ${property}, which \`${manchester}\` uses`;

/** Returns the ids of the records of `label` that `quads` state are members of `expression`, each field read as `relOf` declares it.
 *  Throws where a part needs more than the facts state. */
export function heldMembers(expression: TClassExpression, label: string, quads: readonly TQuad[], relOf: TRelOf): Set<string> {
	const ofType = Map.groupBy(quads, (q) => q.namedGraph);
	const pointing = Map.groupBy(
		quads.filter((q) => q.objectType !== undefined),
		(q) => q.objectType,
	);
	const subjectsOf = (type: string): Set<string> => new Set(ofType.get(type)?.map((q) => q.subject));
	const declared = (type: string, property: string): string => {
		const rel = relOf(type, property);
		if (rel === undefined) throw new Error(undeclaredFieldRefusal(type, property, manchesterOf(expression)));
		return rel;
	};
	const read = new Map<TClassExpression, Map<string, Set<string>>>();
	const members = (part: TClassExpression, type: string): Set<string> => {
		const byType = read.get(part) ?? new Map<string, Set<string>>();
		read.set(part, byType);
		const held = byType.get(type) ?? membersNow(part, type);
		byType.set(type, held);
		return held;
	};
	const membersNow = (part: TClassExpression, type: string): Set<string> => {
		if ("and" in part) return part.and.map((each) => members(each, type)).reduce((held, next) => held.intersection(next));
		if ("or" in part) return part.or.map((each) => members(each, type)).reduce((held, next) => held.union(next));
		if ("named" in part) {
			if (part.named !== type) throw new Error(notTheTypeBeingReadRefusal(part.named, type));
			return subjectsOf(type);
		}
		if ("oneOf" in part) return subjectsOf(type).intersection(new Set(part.oneOf.map(idOfAddress)));
		if ("range" in part)
			throw new Error(
				`\`${manchesterOf(part)}\` compares a field with a range, which can't be evaluated from a graph's facts alone. A store's index evaluates a range on the type it reads.`,
			);
		if (part.inverse) {
			// A link from a type that doesn't declare the field isn't the field's link.
			const linked = (pointing.get(type) ?? []).filter((q) => relOf(q.namedGraph, part.property) === q.predicate);
			if ("some" in part) return new Set(linked.filter((q) => members(part.some, q.namedGraph).has(q.subject)).map((q) => String(q.object)));
			if ("value" in part) return new Set(linked.filter((q) => q.subject === idOfAddress(part.value)).map((q) => String(q.object)));
			throw new Error(`\`${manchesterOf(part)}\` uses the inverse of a property with a literal value. An inverse follows a link back from a record, and a literal isn't a record.`);
		}
		const rel = declared(type, part.property);
		const stated = (ofType.get(type) ?? []).filter((q) => q.predicate === rel);
		if ("literal" in part) return new Set(stated.filter((q) => String(q.object) === part.literal.lexical).map((q) => q.subject));
		if ("value" in part) return new Set(stated.filter((q) => q.object === idOfAddress(part.value)).map((q) => q.subject));
		return new Set(stated.filter((q) => q.objectType !== undefined && members(part.some, q.objectType).has(String(q.object))).map((q) => q.subject));
	};
	return members(expression, label);
}
