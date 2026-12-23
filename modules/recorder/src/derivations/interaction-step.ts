/**
 * The lines of web-playwright's steps that reproduce a page's interaction. An element is located by the first way it offers: its
 * aria-label or label, its placeholder, the text it shows, its id, then its name. A click on shown text states the text, and any
 * other located element is named first as a variable of its locator domain, which the click or entry then reads.
 */
import { literalTerm } from "@haibun/core/lib/steps/derivations/named-vars.js";
import { LINE_COMMENT_MARK } from "@haibun/core/lib/domains/domains.js";
import { DOMAIN_PAGE_LABEL, DOMAIN_PAGE_LOCATOR, DOMAIN_PAGE_PLACEHOLDER, DOMAIN_PAGE_TEXT } from "@haibun/web-playwright/domains.js";
import type { TInteraction, TClickInteraction, TInputInteraction, TSecretInputInteraction } from "../domains/interaction.js";

/** An element as a line locates it: the locator domain, the value the domain locates by, and the variable a line names it as. */
type TLocated = { domain: string; value: string; variable: string };
/** A way to locate an element: its locator domain, the attribute it reads, and the locator's value from that attribute. */
type TWay = [domain: string, offered: string | undefined, locator: (offered: string) => string];

/** The comment a recording writes for an element that offers no way to locate it, since a line that guesses would act on another element. */
export const UNLOCATED_ELEMENT = "the recording captured an element that offers no aria-label, label, placeholder, text, id or name to locate it by";
const UNLOCATED_LINES = [`${LINE_COMMENT_MARK} ${UNLOCATED_ELEMENT}`];

const quoted = (text: string): string => literalTerm(text, undefined);
const asOffered = (offered: string): string => offered;
/** An id as a CSS id selector, with each character outside a CSS identifier escaped. */
const idSelector = (id: string): string => `#${id.replace(/[^\w-]/g, (character) => `\\${character}`)}`;
const nameSelector = (name: string): string => `[name=${JSON.stringify(name)}]`;
/** A variable's name for an element, in the words of what locates it. */
const variableOf = (offered: string): string =>
	offered
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim();

/** The way a line locates the element of `interaction`, or undefined where the element offers none. */
const locatedBy = (interaction: TClickInteraction | TInputInteraction | TSecretInputInteraction): TLocated | undefined => {
	const label = interaction.ariaLabel || ("label" in interaction ? interaction.label : undefined);
	const text = "text" in interaction ? interaction.text?.trim() : undefined;
	const ways: TWay[] = [
		[DOMAIN_PAGE_LABEL, label, asOffered],
		[DOMAIN_PAGE_PLACEHOLDER, interaction.placeholder, asOffered],
		[DOMAIN_PAGE_TEXT, text, asOffered],
		[DOMAIN_PAGE_LOCATOR, interaction.id, idSelector],
		[DOMAIN_PAGE_LOCATOR, interaction.name, nameSelector],
	];
	for (const [domain, offered, locator] of ways) {
		const variable = offered ? variableOf(offered) : "";
		if (offered && variable !== "") return { domain, value: locator(offered), variable };
	}
	return undefined;
};

/** The line that names `element` as its variable. */
const naming = (element: TLocated): string => `set ${element.variable} as ${element.domain} to ${quoted(element.value)}`;

const clickLines = (interaction: TClickInteraction): string[] => {
	const element = locatedBy(interaction);
	if (element === undefined) return UNLOCATED_LINES;
	return element.domain === DOMAIN_PAGE_TEXT ? [`click ${quoted(element.value)}`] : [naming(element), `click ${element.variable}`];
};

const inputLines = (interaction: TInputInteraction): string[] => {
	const element = locatedBy(interaction);
	return element === undefined ? UNLOCATED_LINES : [naming(element), `enter ${quoted(interaction.value)} into ${element.variable}`];
};

/** The name of the variable an entry into a field that takes a password reads, which `isSecretName` marks, so its value is obscured wherever
 *  a line's values are stated. */
const secretVariableOf = (variable: string): string => `SECRET_${variable.toUpperCase().replaceAll(" ", "_")}`;
/** The comment that says where the value of a password's field is stated, since a recording doesn't hold it. */
export const secretNotRecorded = (variable: string): string => `the recording doesn't hold the value of a password's field: set ${variable} in the environment`;

const secretInputLines = (interaction: TSecretInputInteraction): string[] => {
	const element = locatedBy(interaction);
	if (element === undefined) return UNLOCATED_LINES;
	const secret = secretVariableOf(element.variable);
	return [`${LINE_COMMENT_MARK} ${secretNotRecorded(secret)}`, naming(element), `enter ${secret} into ${element.variable}`];
};

/** The lines that reproduce `interaction`. */
export const interactionLines = (interaction: TInteraction): string[] => {
	switch (interaction.type) {
		case "click":
			return clickLines(interaction);
		case "input":
			return inputLines(interaction);
		case "secret input":
			return secretInputLines(interaction);
		case "navigation":
			return [`go to the ${quoted(interaction.url)} webpage`];
		case "keypress":
			return [`press ${quoted(interaction.key)}`];
	}
};
