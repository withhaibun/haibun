/** The guide as one markdown text, which its record holds and its page shows: a heading for each phrase, whose anchor each link to the phrase names, and the first use of a term in a paragraph
 *  linked to the paragraph that explains it. */
import { TERM, termAddress, termParts, type TTermKey } from "@haibun/core/lib/domains/glossary.js";
import { SYMBOLS, type TSymbol } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../domains/symbols.js";
import { DEED, GUIDE, guideAnchor, PHRASE, type TDeed, type TGuideSection, type TPhrase } from "../domains/guide.js";

/** The address at which a person does each deed the guide names. An instance that offers no way to do one leaves the address out, and its guide doesn't name it. */
export type TDeedAddresses = Partial<Record<TDeed, string>>;

const isTerm = (key: string): key is TTermKey => Object.hasOwn(TERM, key);
const isDeed = (key: string): key is TDeed => Object.hasOwn(DEED, key);
const linked = (text: string, within?: TTermKey): string =>
	termParts(text, within)
		.map(({ text: said, key }) => (key === undefined ? said : `[${said}](#${guideAnchor(key)})`))
		.join("");

function phraseText({ key, more }: TGuideSection["phrases"][number], deeds: TDeedAddresses): string {
	const { said, means, term }: TPhrase = PHRASE[key];
	const deed = isDeed(key) ? deeds[key] : undefined;
	return [
		`### ${said}`,
		linked(more === undefined ? means : `${means} ${more}`, isTerm(key) ? key : undefined),
		...(deed === undefined || !isDeed(key) ? [] : [`[${DEED[key]}](${deed})`]),
		...(term === undefined ? [] : [`Standard term: [${term.replace(":", " ")}](${termAddress(term)})`]),
	].join("\n\n");
}

/** The heading of the symbols the page uses, which follow the glossary. */
export const SYMBOLS_SAID = "Symbols";
/** Every symbol of the page as a row: the symbol, its name and what it does or means, as its title states it where it is drawn. */
const symbolsText = (): string =>
	[
		"| Symbol | Name | What it does or means |",
		"| --- | --- | --- |",
		...Object.values<TSymbol>({ ...SYMBOLS, ...SHU_SYMBOLS }).map(({ glyph, label, title }) => `| ${glyph} | ${label} | ${title} |`),
	].join("\n");

/** Returns the guide's text, whose deeds are done at `deeds`. */
export const guideText = (deeds: TDeedAddresses): string =>
	[
		...GUIDE.flatMap(({ heading, says, phrases }) => [
			`## ${heading}`,
			...(says === undefined ? [] : [linked(says)]),
			...phrases.filter(({ key }) => !isDeed(key) || deeds[key] !== undefined).map((phrase) => phraseText(phrase, deeds)),
		]),
		`## ${SYMBOLS_SAID}`,
		symbolsText(),
	].join("\n\n");
