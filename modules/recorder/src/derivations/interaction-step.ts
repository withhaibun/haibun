/**
 * The lines of web-playwright's steps that reproduce a page's interaction. An element is located by the first way it offers: its
 * aria-label or label, its placeholder, the text it shows, its id, then its name, where a line states the text it offers. A click on
 * shown text states the text, and any other located element is named in place, as a value of its locator domain.
 */
import { literalTerm, statesText } from "@haibun/core/lib/steps/derivations/named-vars.js";
import { typedTerm } from "@haibun/core/lib/steps/domains/binding.js";
import { templateOf } from "@haibun/core/lib/steps/domains/names.js";
import { LINE_COMMENT_MARK } from "@haibun/core/lib/domains/domains.js";
import { DOMAIN_PAGE_LABEL, DOMAIN_PAGE_LOCATOR, DOMAIN_PAGE_PLACEHOLDER, DOMAIN_PAGE_TEXT } from "@haibun/web-playwright/domains.js";
import type { TInteraction, TClickInteraction, TInputInteraction, TSecretInputInteraction } from "../domains/interaction.js";

/** An element as a line locates it: the locator domain, the value the domain locates by, and the text the element offers. */
type TLocated = { domain: string; value: string; offered: string };
/** A way to locate an element: its locator domain, the attribute it reads, and the locator's value from that attribute. */
type TWay = [domain: string, offered: string | undefined, locator: (offered: string) => string];

/** The comment a recording writes for an element that offers no way to locate it, since a line that guesses would act on another element. */
export const UNLOCATED_ELEMENT = "the recording captured an element that offers no aria-label, label, placeholder, text, id or name that a line locates it by";
const UNLOCATED_LINES = [`${LINE_COMMENT_MARK} ${UNLOCATED_ELEMENT}`];
/** The comment a recording writes for a text that no line states: a run ends a line at a line break and leaves out what follows a comment mark, and it reads a name in
 *  braces as a variable, so a page could state the name of a secret to have its value entered. */
export const UNSTATED_TEXT = "the recording captured a text that no line states: one with a line break or a comment mark, or a name in braces";

const isStated = (text: string, written = false): boolean => statesText(text, { written }) && !text.includes(LINE_COMMENT_MARK);
const quoted = (text: string): string => literalTerm(text, undefined);
/** The lines that `stating` returns for the term of `text`, or the comment for a text that no line states. */
const linesStating = (text: string, stating: (term: string) => string[]): string[] => (isStated(text) ? stating(quoted(text)) : [`${LINE_COMMENT_MARK} ${UNSTATED_TEXT}`]);
const asOffered = (offered: string): string => offered;
/** An id as a CSS id selector, with each character outside a CSS identifier escaped. */
const idSelector = (id: string): string => `#${id.replace(/[^\w-]/g, (character) => `\\${character}`)}`;
const nameSelector = (name: string): string => `[name=${JSON.stringify(name)}]`;
/** The way a line locates the element of `interaction`, or undefined where the element offers none. A click on shown text states the text as a term of its own, which a run reads as
 *  a variable where it is one name in braces. */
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
		if (offered && isStated(locator(offered), domain !== DOMAIN_PAGE_TEXT)) return { domain, value: locator(offered), offered };
	}
	return undefined;
};

/** The term by which a line names `element`: the text it shows, or a value of its locator domain, whose braces a run reads as text. */
const termOf = ({ domain, value }: TLocated): string => (domain === DOMAIN_PAGE_TEXT ? quoted(value) : typedTerm(domain, templateOf(value)));

const clickLines = (interaction: TClickInteraction): string[] => {
	const element = locatedBy(interaction);
	return element === undefined ? UNLOCATED_LINES : [`click ${termOf(element)}`];
};

const inputLines = (interaction: TInputInteraction): string[] => {
	const element = locatedBy(interaction);
	return element === undefined ? UNLOCATED_LINES : linesStating(interaction.value, (value) => [`enter ${value} into ${termOf(element)}`]);
};

/** The name of the variable an entry into a field that takes a password reads, which `isSecretName` marks, so its value is obscured wherever
 *  a line's values are stated. */
const secretVariableOf = (offered: string): string =>
	`SECRET_${offered
		.toUpperCase()
		.replace(/[^\p{L}\p{N}]+/gu, " ")
		.trim()
		.replaceAll(" ", "_")}`;
/** The comment that says where the value of a password's field is stated, since a recording doesn't hold it. */
export const secretNotRecorded = (variable: string): string => `the recording doesn't hold the value of a password's field: set ${variable} in the environment`;

const secretInputLines = (interaction: TSecretInputInteraction): string[] => {
	const element = locatedBy(interaction);
	if (element === undefined) return UNLOCATED_LINES;
	const secret = secretVariableOf(element.offered);
	return [`${LINE_COMMENT_MARK} ${secretNotRecorded(secret)}`, `enter ${secret} into ${termOf(element)}`];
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
			return linesStating(interaction.url, (url) => [`go to the ${url} webpage`]);
		case "keypress":
			return linesStating(interaction.key, (key) => [`press ${key}`]);
	}
};
