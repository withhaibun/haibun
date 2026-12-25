/**
 * The members of a class expression among the records a graph's facts state, read from those facts alone: a record is a member of a
 * value or a literal restriction where a fact states it, under the property's name or that of one beneath it, of `some` where a fact links it to a member of the filler, and of an inverse
 * `some` where a member of the filler links to it. A graph that holds facts without axioms entails these members and no others, so
 * a page that holds what a site served reads the members the site's reasoner returns for the records the page holds. A named class
 * other than the type, and a datatype range inside a restriction, need axioms or comparisons the facts don't state, so they throw.
 */
import type { TQuad } from "../../steps/domains/quad-types.js";
import { manchesterOf, type TClassExpression } from "../domains/class-expression.js";
import { curieOf } from "../domains/unit.js";
import { namesStating } from "./filter-targets.js";

/** Returns the fields of the type `label`, its properties and its edges, by the relation that classifies each. */
export type TRelsOf = (label: string) => Readonly<Record<string, string>>;
/** The refusal of a class other than the type being read, whose membership needs the reasoner. */
export const notTheTypeBeingReadRefusal = (named: string, type: string): string =>
	`\`${named}\` isn't the type being read (${type}). Membership of any other class needs the reasoner and can't be read from a graph's facts alone.`;
/** The refusal of a field the type doesn't declare, naming the class expression that uses it. */
export const undeclaredFieldRefusal = (type: string, property: string, manchester: string): string =>
	`the type ${type} has no field named ${property}, which \`${manchester}\` uses`;

/** Returns the ids a query of an entailed expression reads: its members, or, where the query names its records in `named`, those of them that are members, in the order it names them. */
export const membersNamed = (members: ReadonlySet<string>, named: readonly string[] | undefined): string[] =>
	named === undefined ? [...members] : named.filter((id) => members.has(id));

/** Returns the ids of the records of `label` that `quads` state are members of `expression`, each field classified as `relsOf` states.
 *  Throws where a part needs more than the facts state. */
export function heldMembers(expression: TClassExpression, label: string, quads: readonly TQuad[], relsOf: TRelsOf): Set<string> {
	const ofType = Map.groupBy(quads, (q) => q.namedGraph);
	const pointing = Map.groupBy(
		quads.filter((q) => q.objectType !== undefined),
		(q) => q.objectType,
	);
	const subjectsOf = (type: string): Set<string> => new Set(ofType.get(type)?.map((q) => q.subject));
	const names = new Map<string, ReadonlySet<string>>();
	/** The predicates of the facts of the type `type` that state `property`. */
	const stating = (type: string, property: string): ReadonlySet<string> => {
		const field = `${type} ${property}`;
		const held = names.get(field) ?? new Set(namesStating(property, relsOf(type)));
		names.set(field, held);
		return held;
	};
	const declared = (type: string, property: string): ReadonlySet<string> => {
		const predicates = stating(type, property);
		if (predicates.size === 0) throw new Error(undeclaredFieldRefusal(type, property, manchesterOf(expression)));
		return predicates;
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
		if ("oneOf" in part) return new Set([...subjectsOf(type)].filter((id) => part.oneOf.includes(curieOf({ label: type, id }))));
		if ("range" in part)
			throw new Error(
				`\`${manchesterOf(part)}\` compares a field with a range, which can't be evaluated from a graph's facts alone. A store's index evaluates a range on the type it reads.`,
			);
		if (part.inverse) {
			// A link from a type that doesn't declare the field isn't the field's link.
			const linked = (pointing.get(type) ?? []).filter((q) => stating(q.namedGraph, part.property).has(q.predicate));
			if ("some" in part) return new Set(linked.filter((q) => members(part.some, q.namedGraph).has(q.subject)).map((q) => String(q.object)));
			if ("value" in part) return new Set(linked.filter((q) => curieOf({ label: q.namedGraph, id: q.subject }) === part.value).map((q) => String(q.object)));
			throw new Error(`\`${manchesterOf(part)}\` uses the inverse of a property with a literal value. An inverse follows a link back from a record, and a literal isn't a record.`);
		}
		const predicates = declared(type, part.property);
		const stated = (ofType.get(type) ?? []).filter((q) => predicates.has(q.predicate));
		if ("literal" in part) return new Set(stated.filter((q) => String(q.object) === part.literal.lexical).map((q) => q.subject));
		if ("value" in part)
			return new Set(stated.filter((q) => q.objectType !== undefined && curieOf({ label: q.objectType, id: String(q.object) }) === part.value).map((q) => q.subject));
		return new Set(stated.filter((q) => q.objectType !== undefined && members(part.some, q.objectType).has(String(q.object))).map((q) => q.subject));
	};
	return members(expression, label);
}
