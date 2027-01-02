/**
 * The glossary: every term haibun uses in a sense of its own, each with one meaning in plain words and the term of a standard vocabulary it stands for. It is one closed list. The guide
 * states it, a view links a term where a text uses it (`termParts`), and a document names a term as it is here. A type's own description stays with its declaration, so a term is listed
 * here only where a person needs it to understand the page, a feature or a refusal.
 */
import { Access } from "./access-levels.js";
import { readAction } from "./actions.js";
import { TEST_REQUIREMENT_HOLDS } from "./earl.js";
import { GOAL_HOLDS } from "./goal-resolution.js";
import {
	AS_DOCUMENT,
	AS_GROUP,
	AS_NOTE,
	AS_PAGE,
	AS_SERVICE,
	CRED_VERIFIABLE_CREDENTIAL,
	EARL_OUTCOME_PROPERTY,
	EARL_TEST_CASE,
	EARL_TEST_CRITERION,
	EARL_TEST_REQUIREMENT,
	LOG_IMPLIES,
	LOG_IMPLIED_BY,
	NAMESPACE,
	OA_ANNOTATION,
	PROV_ACTIVITY,
	PROV_AGENT,
	PROV_PLAN,
	RDF_PROPERTY,
	RDF_STATEMENT,
	R_INFERENCE,
	R_PROOF,
	RDFS_CLASS,
	RDFS_DATATYPE,
	RDFS_RESOURCE,
	SCHEMA_SOFTWARE_SOURCE_CODE,
	SEC_ALLOWED_ACTION,
	PROV_DELEGATION,
	SEC_VERIFICATION_METHOD,
	SKOS_CONCEPT,
	termPage,
} from "./vocabularies.js";

/** A term: its name, the other words a text names it by, its meaning, and the compact IRI of the standard term it stands for. */
export type TTerm = { readonly said: string; readonly also?: readonly string[]; readonly means: string; readonly term: string };

/** The terms, by what each one names. */
export const TERM = {
	actuality: {
		said: "Actuality",
		means: "One start of an instance, from its first step until it ends, and the record of everything it did. A second start is another actuality.",
		term: PROV_ACTIVITY,
	},
	agent: { said: "Agent", means: "A person, a group or a program that does something and is recorded as having done it.", term: PROV_AGENT },
	annotation: { said: "Annotation", means: "A note attached to a passage of a record. It quotes the passage and doesn't change the record.", term: OA_ANNOTATION },
	artifact: { said: "Artifact", means: "A file that a step produced, such as an image, a recording or a page.", term: AS_DOCUMENT },
	backwardChaining: {
		said: "Backward chaining",
		means: "Starts from a wanted result and finds what would lead to it: each requirement, test and goal, whether it is met, and what would meet it.",
		term: LOG_IMPLIED_BY,
	},
	background: { said: "Background", means: "A document of declarations that several features share, such as the addresses they open and the waypoints they use.", term: PROV_PLAN },
	credentials: {
		said: "Credentials",
		also: ["credential"],
		means: "Signed statements about a person or an organization that can be shown to someone else, such as a membership.",
		term: CRED_VERIFIABLE_CREDENTIAL,
	},
	delegation: {
		said: "Delegation",
		means: "The signed record of a permission. It says who gave it, to which key, what it allows, and when it ends. It can be withdrawn at any time.",
		term: PROV_DELEGATION,
	},
	domain: {
		said: "Domain",
		means: "A kind of value that a step takes or returns, such as a date or the address of a record, with the rule that each value must meet.",
		term: RDFS_DATATYPE,
	},
	fact: { said: "Fact", means: "Something the instance has recorded as true, such as a value a step returned.", term: RDF_STATEMENT },
	feature: {
		said: "Feature",
		means: "A document that explains, in plain language, what a system does, with the steps that show it. Running a feature tests what it says.",
		term: EARL_TEST_CASE,
	},
	forwardChaining: {
		said: "Forward chaining",
		means: "Starts from what is available and finds what it leads to: the steps that can run now, and their results.",
		term: LOG_IMPLIES,
	},
	goal: { said: "Goals", also: ["goal"], means: GOAL_HOLDS, term: EARL_TEST_CRITERION },
	group: { said: "Group", means: "People and programs that share records and messages, named together.", term: AS_GROUP },
	instance: { said: "Instance", means: "A running haibun system at its own address, with its own records, key and permissions.", term: AS_SERVICE },
	kaname: {
		said: "Kaname",
		means: "A step that a record's view lists first, because people use it most with that type of record. The word is Japanese for the pivot of a fan.",
		term: PROV_PLAN,
	},
	key: { said: "Key", means: "A pair of codes. The secret one signs, and the public one lets anyone check who signed.", term: SEC_VERIFICATION_METHOD },
	level: {
		said: "Access level",
		means: `Who may read a record. Anyone who can open the instance can read an ${Access.unrestricted} record. Reading a ${Access.confidential} one needs the permission ${readAction(Access.confidential)}. A ${Access.disclosed} record was confidential before, and is now read like an unrestricted one.`,
		term: SEC_ALLOWED_ACTION,
	},
	link: { said: "Link", means: "A named relation from one record to another, such as from a reply to the note it answers.", term: RDF_PROPERTY },
	note: { said: "Note", means: "A text someone wrote about a record. Notes that reply to each other make a discussion.", term: AS_NOTE },
	pane: { said: "Pane", also: ["column"], means: "A part of the page that shows one record, list or view. A link opens its pane beside the current one.", term: AS_PAGE },
	passkey: {
		said: "Passkey",
		means: "A key that a phone, a computer or a security key keeps for a person. It signs only after a fingerprint, a face or a PIN, so it shows who is signing.",
		term: SEC_VERIFICATION_METHOD,
	},
	permission: {
		said: "Permissions",
		also: ["permission"],
		means: "What a person, a browser or an agent is allowed to do. Each step requires at least one, and so does reading.",
		term: SEC_ALLOWED_ACTION,
	},
	proof: { said: "Proof", means: "The statements that are checked to decide whether a waypoint has been reached.", term: R_PROOF },
	quorum: { said: "Quorum", means: "A rule for how many approvals a decision needs, and whose approvals count.", term: EARL_TEST_REQUIREMENT },
	record: {
		said: "Record",
		means: "One thing the instance has stored, such as a note, an email or a step that ran. It has an address and a type, and it can link to other records.",
		term: RDFS_RESOURCE,
	},
	requirement: { said: "Requirements", also: ["requirement"], means: TEST_REQUIREMENT_HOLDS, term: EARL_TEST_REQUIREMENT },
	scenario: { said: "Scenario", means: "A part of a feature that shows one situation, by steps that run in order.", term: PROV_ACTIVITY },
	step: {
		said: "Step",
		means:
			"One thing the instance can do, such as reading a record or sending a message. A feature, a person and a program all call the same steps, and each step that runs is recorded.",
		term: PROV_ACTIVITY,
	},
	stepper: { said: "Stepper", means: "A module that provides related steps, such as those that work with files.", term: SCHEMA_SOFTWARE_SOURCE_CODE },
	tag: { said: "Tag", means: "A word or a short name that sorts records. The same tag can be put on any record.", term: SKOS_CONCEPT },
	test: {
		said: "Tests",
		also: ["test"],
		means: "Checks that decide whether something is true. Each says what it checks, and has the verdict of its last check.",
		term: EARL_TEST_CASE,
	},
	type: { said: "Type", means: "What kind of thing a record is. The type states which fields and links its records have.", term: RDFS_CLASS },
	unification: {
		said: "Unification",
		means: "Matches what is available with what steps need and return. It shows which steps can run now, and which steps would lead to a goal.",
		term: R_INFERENCE,
	},
	urakata: {
		said: "Urakata",
		means: "A task that the instance repeats in the background, such as checking for new mail. The word is Japanese for a stage crew.",
		term: PROV_ACTIVITY,
	},
	verdict: {
		said: "Verdict",
		means: "The result of a check: proved, refuted, unknown when nothing has settled it, or a contradiction when checks disagree.",
		term: EARL_OUTCOME_PROPERTY,
	},
	view: { said: "View", means: "A way to show records, such as a table, a graph or a globe. Every view shows the same records.", term: AS_PAGE },
	wayfare: { said: "Wayfare", means: "The steps that reach a waypoint. They run only when its proof shows that it hasn't been reached.", term: PROV_PLAN },
	waypoint: {
		said: "Waypoint",
		means:
			"A named result, such as a mailbox being connected, with a proof that shows whether it has been reached. A feature asks for the waypoint, and the instance runs the steps that are still needed.",
		term: EARL_TEST_CASE,
	},
} as const satisfies Record<string, TTerm>;
export type TTermKey = keyof typeof TERM;

const NAMED = new Map((Object.entries(TERM) as [TTermKey, TTerm][]).flatMap(([key, { said, also = [] }]) => [said, ...also].map((name) => [name.toLowerCase(), key] as const)));
/** Matches each of `names` or its plural as a word of its own: a longer name before a shorter one, and not where the word is part of an address, a relation or a code. */
const matching = (names: Iterable<string>): RegExp => new RegExp(`(?<![\\w:/.#-])(${[...names].sort((one, other) => other.length - one.length).join("|")})(s?)(?![\\w:/-])`, "gi");
const NAMES = matching(NAMED.keys());

/** A part of a text: its words, and the key of what they name where they name something. */
export type TNamedPart<K extends string = TTermKey> = { readonly text: string; readonly key?: K };

function partsOf<K extends string>(text: string, names: ReadonlyMap<string, K>, matches: RegExp, within?: K): TNamedPart<K>[] {
	const marked = new Set(within === undefined ? [] : [within]);
	const parts: TNamedPart<K>[] = [];
	let at = 0;
	for (const found of text.matchAll(matches)) {
		const key = names.get((found[1] ?? "").toLowerCase());
		if (key === undefined || marked.has(key)) continue;
		marked.add(key);
		if (found.index > at) parts.push({ text: text.slice(at, found.index) });
		parts.push({ text: found[0], key });
		at = found.index + found[0].length;
	}
	return at < text.length ? [...parts, { text: text.slice(at) }] : parts;
}

/** Returns the parts of `text`, whose words join to it, with each term marked where the text first uses it. `within` is the term the text explains, which it doesn't mark. */
export const termParts = (text: string, within?: TTermKey): TNamedPart[] => partsOf(text, NAMED, NAMES, within);

/** Returns the parts of `text` as `termParts` does, with each of `names`, by its words in lower case, marked too. A name that is also a term is marked as the name. */
export const namedParts = <K extends string>(text: string, names: ReadonlyMap<string, K>): TNamedPart<K | TTermKey>[] => {
	const all = new Map<string, K | TTermKey>([...NAMED, ...names]);
	return partsOf(text, all, matching(all.keys()));
};

/** Returns the address at which a person reads what a standard term means, by its compact IRI. Throws for a prefix no vocabulary binds. */
export function termAddress(term: string): string {
	const [prefix = "", name = ""] = term.split(":");
	const namespace = (NAMESPACE as Readonly<Record<string, string>>)[prefix];
	if (namespace === undefined)
		throw new Error(`The guide links the term ${term}, and no vocabulary is bound to the prefix ${prefix}. Add the vocabulary to NAMESPACE, or name a term of one that is there.`);
	return termPage(`${namespace}${name}`);
}
