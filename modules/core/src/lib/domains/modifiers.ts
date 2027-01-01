/**
 * The modifiers: a phrase and one slot that an action's pattern ends with, which state one argument of the action. Core declares each
 * once, with its phrase, its slot, the domain of its value and the vocabulary term of that value, so a step's pattern takes a modifier's
 * group from here and a line states each condition in one form. A modifier's value is a parameter of its step: its domain's schema
 * validates it, a call to another host sends it, and a line renders it, each as for every parameter. A qualifier differs: it opens a
 * line and states a value of the call's context, which each step of its statement reads (qualifiers.ts).
 */
import {
	DOMAIN_ACTIONS,
	DOMAIN_ALLOWED_ACTIONS,
	DOMAIN_DATE,
	DOMAIN_EXPIRY,
	DOMAIN_INSTANCE_ADDRESS,
	DOMAIN_LINK,
	DOMAIN_REASON,
	DOMAIN_RESULT_FORMAT,
	DOMAIN_STRING,
	DOMAIN_TEXT,
	DOMAIN_TEXT_DIGEST,
} from "./domains.js";
import { LinkRelations } from "./link-relations.js";
import { SCHEMA, SEC } from "./vocabularies.js";

/** A modifier: its `phrase` as a line writes it, the `slot` that holds its value, the `domain` of that value, the vocabulary `term` of the value, and the
 *  domain its own domain `narrows`, where core declares one: a slot of that domain after the phrase states the modifier's condition without its schema. */
export type TModifier = { phrase: string; slot: string; domain: string; term: string; narrows?: string };

export const MODIFIER = {
	// C-DECISION: an edit states the text it replaces by the text's digest, and not by the version of the record that holds it. A writer that merges a text
	// with the edits of others computes from that text alone, so a write that changes another field of the record between doesn't refuse the edit.
	replacing: { phrase: "replacing", slot: "digest", domain: DOMAIN_TEXT_DIGEST, term: SCHEMA.replacee, narrows: DOMAIN_STRING },
	because: { phrase: "because", slot: "reason", domain: DOMAIN_REASON, term: LinkRelations.OUTCOME_REASON.uri, narrows: DOMAIN_TEXT },
	allowing: { phrase: "allowing", slot: "actions", domain: DOMAIN_ALLOWED_ACTIONS, term: SEC.allowedAction, narrows: DOMAIN_ACTIONS },
	until: { phrase: "until", slot: "expires", domain: DOMAIN_EXPIRY, term: SEC.expiration, narrows: DOMAIN_DATE },
	// Core declares no domain of a format's name, so a step that states a format in another domain is read by its slot's name.
	as: { phrase: "as", slot: "format", domain: DOMAIN_RESULT_FORMAT, term: LinkRelations.MEDIA_TYPE.uri },
	at: { phrase: "at", slot: "instance", domain: DOMAIN_INSTANCE_ADDRESS, term: SEC.invocationTarget, narrows: DOMAIN_LINK },
} as const satisfies Record<string, TModifier>;

export type TModifierName = keyof typeof MODIFIER;

/** The order a pattern states its modifiers in, which is the registry's. An object's keys have no order as a type, so the pattern's type reads this. */
export const MODIFIER_ORDER = ["replacing", "because", "allowing", "until", "as", "at"] as const satisfies readonly TModifierName[];

/** How a pattern takes a modifier: every line states it, or a line may leave it out. No modifier has a default. */
export const MODIFIER_USE = { required: "required", optional: "optional" } as const;
export type TModifierUse = (typeof MODIFIER_USE)[keyof typeof MODIFIER_USE];
/** The modifiers a pattern takes, each with how it takes it. */
export type TTakenModifiers = { readonly [N in TModifierName]?: TModifierUse };

type TRequiredGroup<M extends TModifier> = ` ${M["phrase"]} {${M["slot"]}: ${M["domain"]}}`;
type TGroupOf<M extends TModifier, U> = U extends typeof MODIFIER_USE.required ? TRequiredGroup<M> : U extends typeof MODIFIER_USE.optional ? `(${TRequiredGroup<M>})?` : "";
type TTakenGroup<T, N extends TModifierName> = T extends { readonly [K in N]: infer U } ? TGroupOf<(typeof MODIFIER)[N], U> : "";
type TTakenGroups<T, Names extends readonly TModifierName[]> = Names extends readonly [infer N extends TModifierName, ...infer Rest extends readonly TModifierName[]]
	? `${TTakenGroup<T, N>}${TTakenGroups<T, Rest>}`
	: "";
/** A pattern that ends with the group of each modifier it takes, in the registry's order, so a step reads each argument's type from it. */
export type TWithModifiers<B extends string, T> = `${B}${TTakenGroups<T, typeof MODIFIER_ORDER>}`;

/** The modifiers every grant ends with: the actions it allows and when it ends, each required, so no step grants actions it doesn't state or without an end. */
export const GRANT_MODIFIERS = { allowing: MODIFIER_USE.required, until: MODIFIER_USE.required } as const;

/** A modifier's group as a pattern states it: its phrase and its slot in its domain, as an optional group where a line may leave it out. */
export const modifierGroup = ({ phrase, slot, domain }: TModifier, use: TModifierUse): string => {
	const group = ` ${phrase} {${slot}: ${domain}}`;
	return use === MODIFIER_USE.required ? group : `(${group})?`;
};

/** `base` followed by the group of each modifier `takes` names, in the registry's order whatever order `takes` names them in, so a call has one line. */
export const withModifiers = <const B extends string, const T extends TTakenModifiers>(base: B, takes: T): TWithModifiers<B, T> => {
	const groups = MODIFIER_ORDER.map((name) => {
		const use: TModifierUse | undefined = takes[name];
		return use === undefined ? "" : modifierGroup(MODIFIER[name], use);
	});
	return `${base}${groups.join("")}` as TWithModifiers<B, T>;
};
