/**
 * The claim each axiom line evaluates (L3). An individual's frame claims that its record is a member of the class it asserts and of
 * each class the ontology entails for it. A class's frame claims that every member of the class is a member of each class the ontology
 * entails above it. A property's frame states a domain and a range, which the claim steps don't check, and a class that the ontology
 * entails under zero classes states a subsumption of itself alone, so the line offers evaluate for an individual or a class above
 * others alone.
 */
import { FRAME_KIND, type TFrame } from "@haibun/core/lib/records/domains/axioms.js";
import { KEYWORD } from "@haibun/core/lib/records/domains/class-expression.js";
import { RPC_METHOD } from "../../../domains/elements.js";

/** A claim as a call of its step: the step's method and its parameters, which read as the claim's line. */
export type TFrameClaim = { method: string; params: Record<string, unknown> };

/** The class a class frame states, from the frame's name. */
export const classOfFrame = (name: string): string => name.slice(FRAME_KIND.class.length + 1);

/** Every one of the classes `names`, in Manchester syntax. */
const conjunction = (names: readonly string[]): string => names.join(` ${KEYWORD.and} `);

/** Returns the claim `frame` evaluates, or undefined for a frame of a property or of a class the ontology entails under zero classes. */
export function frameClaim({ kind, name, assertedBy, entailed }: TFrame): TFrameClaim | undefined {
	const above = entailed === undefined ? [] : entailed;
	if (kind === FRAME_KIND.individual && assertedBy !== undefined)
		return { method: RPC_METHOD.INDIVIDUAL_IS_A, params: { address: assertedBy, expression: conjunction([assertedBy.persistedAs, ...above]) } };
	if (kind === FRAME_KIND.class && above.length > 0) return { method: RPC_METHOD.EVERY_IS_A, params: { sub: classOfFrame(name), sup: conjunction(above) } };
	return undefined;
}
