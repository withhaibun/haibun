/**
 * The guide: how an instance works, for a person who is new to it, as the phrases the page uses. A phrase is its words and what they mean, and names the term of the vocabulary it
 * stands for where a standard has one. The guide states each phrase with its meaning, in the order a new person needs them, and the page, its sign-in page and the tests read the
 * same constants, so one thing is said one way. The page shows a phrase as a link to its paragraph (`phraseTpl`).
 */
import { TEST_REQUIREMENT_HOLDS } from "@haibun/core/lib/domains/earl.js";
import { GOAL_HOLDS } from "@haibun/core/lib/domains/goal-resolution.js";
import {
	CRED_VERIFIABLE_CREDENTIAL,
	EARL_TEST_CASE,
	EARL_TEST_REQUIREMENT,
	PROV_ACTIVITY,
	PROV_PERSON,
	PROV_SOFTWARE_AGENT,
	SEC_ALLOWED_ACTION,
	SEC_CAPABILITY,
	SEC_CAPABILITY_INVOCATION,
} from "@haibun/core/lib/domains/vocabularies.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";

/** A phrase of the page: its words, what they mean to the person who reads them, and the compact IRI of the standard term it stands for. */
export type TPhrase = { readonly said: string; readonly means: string; readonly term?: string };

/** The phrases of the page, by what each one names. */
export const PHRASE = {
	visitor: { said: "Visitor", means: "You haven't shown who you are. You can do only what this instance allows everyone." },
	browserKey: {
		said: "This browser's key",
		means: "This browser has been given access. Its key shows which browser this is, but not who is using it, so your work is recorded as done by software.",
		term: PROV_SOFTWARE_AGENT,
	},
	person: { said: "Signed in as you", means: "Your passkey showed that it's you. Your work is recorded as yours.", term: PROV_PERSON },
	ended: { said: "Sign-in ended", means: "Your access had a time limit, and it passed. You can do only what this instance allows everyone." },
	unchecked: { said: "No sign-in here", means: "This instance doesn't check who anyone is. Everyone who opens it can do the same things." },
	signIn: { said: "Sign in", means: "Your passkey shows that it's you, by your fingerprint, your face or a PIN. It must have been given access to this instance." },
	askForAccess: {
		said: "Ask for access",
		means: "Send this browser's key to the person who runs this instance. The key isn't a secret. Once they have given it access, reload the page.",
	},
	approveCall: {
		said: "Approve one action",
		means: "A few important actions ask for your passkey each time, even after you sign in. The page shows you exactly what you're approving.",
		term: SEC_CAPABILITY_INVOCATION,
	},
	step: { said: "Step", means: "One thing the instance can do, such as reading a record or sending a message. Each step that runs is recorded.", term: PROV_ACTIVITY },
	permission: { said: "Permissions", means: "What you're allowed to do. Each step requires one or more, and reading requires one too.", term: SEC_ALLOWED_ACTION },
	delegation: { said: "Delegation", means: "The signed record that gave you a permission. It states who gave it, to which key, for what, and when it ends.", term: SEC_CAPABILITY },
	level: { said: "Access level", means: "Who may read a record. Choosing a level filters the records you see. It never gives you more access." },
	identities: { said: "Your identities and groups", means: "The names and keys this instance records you under, and the groups you belong to." },
	credentials: { said: "Credentials", means: "Signed statements about you that you can show to someone else, such as a membership.", term: CRED_VERIFIABLE_CREDENTIAL },
	records: { said: "Records you can read", means: "Facts and other records at the access level you chose." },
	openWork: { said: "Open work", means: "What you have open in this page, and tasks and decisions that aren't finished." },
	needsChecking: { said: "Needs checking", means: "Records whose verdict isn't settled, for example because something they depend on changed after the last check." },
	verdict: {
		said: "Verdict",
		means: "The result of checking a statement. It is proved, refuted, unknown because nothing has settled it, or a contradiction because checks disagree.",
	},
	requirement: { said: "Requirements", means: TEST_REQUIREMENT_HOLDS, term: EARL_TEST_REQUIREMENT },
	test: { said: "Tests", means: "The checks that decide whether something is true. Each states what it checks and its last verdict.", term: EARL_TEST_CASE },
	goal: { said: "Goals", means: GOAL_HOLDS },
	fromGoals: { said: "Work back from goals", means: "Start from what you want: each requirement, test and goal, whether it is met, and what would meet it." },
	fromHere: { said: "Work forward from here", means: "Start from what you have: the steps you can run now, and the results they lead to." },
	ready: { said: "Steps you can run now", means: "You have what these need, and permission to run them. Open a step to run it." },
	reachable: { said: "Results you can reach", means: "Running one step, or a few in order, would produce these. The nearest come first. Nothing has been run yet." },
	lacking: { said: "Results that need one more permission", means: "Each of these needs one permission that you don't have. Open one to see which, and to ask for it." },
} as const satisfies Record<string, TPhrase>;
export type TPhraseKey = keyof typeof PHRASE;

/** A section of the guide: its heading, and the phrases it explains in their order, each with what its meaning alone leaves out. */
export type TGuideSection = { readonly heading: string; readonly phrases: readonly { readonly key: TPhraseKey; readonly more?: string }[] };

/** The heading over the ways to get access, in the guide and in the page's panel. */
export const MORE_ACCESS_SAID = "How to get more access";
/** The title of the guide. */
export const GUIDE_TITLE = "How this works";
/** The path an instance serves the guide at, for every reader. */
export const GUIDE_ROUTE = "/guide";

/** The guide, in the order a new person needs it. */
export const GUIDE: readonly TGuideSection[] = [
	{
		heading: "Who you are here",
		phrases: [
			{ key: "visitor" },
			{
				key: "browserKey",
				more: "The page made the key and keeps its secret part in this browser. Another browser, another browser profile or another address of this instance has a different key, and that key starts without access.",
			},
			{ key: "person", more: "Some actions, such as approving a change, need this." },
			{ key: "ended" },
			{ key: "unchecked" },
		],
	},
	{
		heading: MORE_ACCESS_SAID,
		phrases: [
			{ key: "signIn", more: "You can sign in from any browser that has the passkey. A sign-in lasts for one session." },
			{ key: "askForAccess", more: "They can add it to the instance's list of owners, for example, and start the instance again." },
			{ key: "approveCall", more: "You don't need to prepare anything." },
		],
	},
	{
		heading: "What you can do",
		phrases: [
			{ key: "step" },
			{ key: "permission", more: "If you don't have a permission, the page names it and tells you how to ask for it." },
			{ key: "delegation", more: "It can be withdrawn at any time." },
			{
				key: "level",
				more: `A ${Access.public} record can be read by everyone the instance lets in, and a ${Access.private} one only by someone with the permission ${readAction(Access.private)}.`,
			},
		],
	},
	{ heading: "What you have here", phrases: [{ key: "identities" }, { key: "credentials" }, { key: "records" }, { key: "openWork" }, { key: "needsChecking" }] },
	{
		heading: "What leads to what",
		phrases: [
			{ key: "verdict" },
			{ key: "requirement" },
			{ key: "test" },
			{ key: "goal" },
			{ key: "fromGoals", more: "This is called backward chaining." },
			{ key: "fromHere", more: "This is called forward chaining." },
			{ key: "ready" },
			{ key: "reachable" },
			{ key: "lacking" },
		],
	},
];

/** Returns the address of the paragraph that explains the phrase of `key`, under the prefix that serves the page. */
export const guideAddress = (under: string, key: TPhraseKey): string => `${under}${GUIDE_ROUTE}#${key}`;
