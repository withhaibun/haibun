/**
 * The guide: how an instance works, for a person who is new to it, as the phrases the page uses. A phrase is its words and what they mean, and names the term of the vocabulary it
 * stands for where a standard has one. The guide states each phrase with its meaning, in the order a new person needs them, and the page, its sign-in page and the tests read the
 * same constants, so one thing is said one way. The page shows a phrase as a link to its paragraph (`phraseTpl`).
 */
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";
import { headingAnchor } from "@haibun/core/lib/domains/document-content.js";
import { TERM } from "@haibun/core/lib/domains/glossary.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { PROV_PERSON, PROV_SOFTWARE_AGENT, SEC_CAPABILITY, SEC_CAPABILITY_INVOCATION } from "@haibun/core/lib/domains/vocabularies.js";

/** A phrase of the page: its words, what they mean to the person who reads them, and the compact IRI of the standard term it stands for. */
export type TPhrase = { readonly said: string; readonly means: string; readonly term?: string };

/** The phrases of the page, by what each one names. */
export const PHRASE = {
	...TERM,
	visitor: { said: "Visitor", means: "You haven't shown who you are. You can do only what this instance allows everyone." },
	browserKey: {
		said: "This browser's key",
		means: "This browser has been given access. Its key shows which browser this is, but not who is using it, so your work is recorded as done by software.",
		term: PROV_SOFTWARE_AGENT,
	},
	person: { said: "Signed in as you", means: "Your passkey showed that it's you. Your work is recorded as yours.", term: PROV_PERSON },
	ended: { said: "Access ended", means: "Your access had a time limit, and it passed. You can do only what this instance allows everyone." },
	unchecked: { said: "No access control", means: "This instance doesn't check who anyone is. Everyone who opens it can do the same things." },
	signIn: { said: "Sign in", means: "Your passkey shows that it's you, by your fingerprint, your face or a PIN. It must have been given access to this instance." },
	askForAccess: {
		said: "Ask for access",
		means: "The person who runs this instance can give this browser access. Send them its key, which isn't a secret. Once they have given it access, reload the page.",
	},
	approveCall: {
		said: "Approve one action",
		means: "A few important actions ask for your passkey each time you run them. The page shows you exactly what you're approving.",
		term: SEC_CAPABILITY_INVOCATION,
	},
	permissionGraph: {
		said: "Graph of permissions",
		means:
			"Each delegation as a link from the one it was made from, back to the instance's own key, with who holds it, who gave it, and what it allows less than the one before it. It shows only the delegations that you can read.",
		term: SEC_CAPABILITY,
	},
	identities: { said: "Your identities and groups", means: "The names and keys this instance records you under, and the groups you belong to." },
	records: { said: "Records you can read", means: "Facts and other records at the access level you chose." },
	openWork: { said: "Open work", means: "What you have open in this page, and tasks and decisions that aren't finished." },
	needsChecking: { said: "Needs checking", means: "Records whose verdict isn't settled, for example because something they depend on changed after the last check." },
	ready: { said: "Steps you can run now", means: "You have what these need, and permission to run them. Open a step to run it." },
	reachable: { said: "Results you can reach", means: "Running one step, or a few in order, would produce these. The nearest come first. Nothing has been run yet." },
	lacking: { said: "Results that need one more permission", means: "Each of these needs one permission that you don't have. Open one to see which, and to ask for it." },
} as const satisfies Record<string, TPhrase>;
export type TPhraseKey = keyof typeof PHRASE;

/** A section of the guide: its heading, what it says of the terms it is about, and the phrases it explains in their order, each with what its meaning alone leaves out. */
export type TGuideSection = { readonly heading: string; readonly says?: string; readonly phrases: readonly { readonly key: TPhraseKey; readonly more?: string }[] };

/** The heading over the ways to get access, in the guide and in the page's panel. */
export const MORE_ACCESS_SAID = "How to get more access";
/** The title of the guide. */
export const GUIDE_TITLE = "How this works";
/** The path an instance serves the guide at, for every reader. */
export const GUIDE_ROUTE = "/guide";

/** The guide, in the order a new person needs it, and then its glossary, by name. */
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
			{ key: "signIn", more: "It works from any browser that has the passkey, and lasts for one session." },
			{ key: "askForAccess", more: "They can add the key to the instance's list of owners, for example, and start the instance again." },
			{ key: "approveCall", more: "You don't need to prepare anything." },
		],
	},
	{
		heading: "What you can do",
		says: "Everything an instance does is a step. If you don't have a permission that a step requires, the page names it and offers to ask for it. A permission reaches you as a delegation. Unification shows which steps lead to a goal: by backward chaining from what you want, or by forward chaining from what you have.",
		phrases: [
			{ key: "ready" },
			{ key: "reachable" },
			{ key: "lacking" },
			{ key: "permissionGraph", more: "It opens from each place that uses a permission, and shows the delegations of that place alone." },
		],
	},
	{
		heading: "What you have here",
		says: "What the instance keeps for you are records. You can open each one in a pane, follow its links, and write an annotation or a note on it, this guide included.",
		phrases: [{ key: "identities" }, { key: "records" }, { key: "openWork" }, { key: "needsChecking" }],
	},
	{
		heading: "Glossary",
		says: "The words this system uses in a sense of its own. Each names the term of a published standard that it stands for.",
		phrases: (Object.keys(TERM) as (keyof typeof TERM)[]).sort((one, other) => TERM[one].said.localeCompare(TERM[other].said)).map((key) => ({ key })),
	},
];

/** The phrases that name something a person does, each with what the link that does it says. */
export const DEED = { signIn: "Sign in now", askForAccess: "Show this browser's key" } as const satisfies Partial<Record<TPhraseKey, string>>;
export type TDeed = keyof typeof DEED;

/** What each link to the graph of permissions says, by what the graph it opens is about. */
export const AUTHORITY_SAID = {
	key: "See where your permissions come from",
	delegation: "See who gave this permission",
	turn: "See what you gave this turn",
	delegator: "See what this key could give",
	record: "See who can read this",
} as const;
export type TAuthorityPlace = keyof typeof AUTHORITY_SAID;

/** Who holds a permission, as the title of its box in the graph of permissions: the instance, this page's key, the person who signed in, a program this page gave a part of its own
 *  permission to, and any other person or program. */
export const HOLDER_SAID = {
	instance: "This instance",
	browser: PHRASE.browserKey.said,
	you: "You",
	given: "A program you gave this to",
	person: "Another person",
	program: "Another key",
} as const;
/** What a box of the graph of permissions states: what the delegation allows, what the one before it allows and it doesn't, where, until when, and why it no longer holds. */
export const DELEGATION_SAID = {
	allows: "allows",
	narrowed: "no longer allows",
	target: "only at",
	until: "until",
	ends: "ends in",
	ended: "ended",
	ago: "ago",
	withdrawn: "withdrawn",
	restsOnWithdrawn: "a permission it was made from was withdrawn",
	everything: "everything",
} as const;
/** What a record a box names is to the permission. */
export const NAMED_SAID = { holder: "held by", giver: "given by" } as const;
/** Whether a delegation that allows a read is known to hold: proved, or unknown where the page didn't read each delegation it rests on. */
export type TReaderVerdict = typeof VERDICT.proved | typeof VERDICT.unknown;
/** What the graph states that a delegation allows, on its box and on its link to a record it allows reading: every action in words beside the sign of it. */
export const allowsSaid = (action: string, holds: TReaderVerdict = VERDICT.proved): string =>
	`${DELEGATION_SAID.allows} ${action === EVERY_ACTION ? `${DELEGATION_SAID.everything} (${action})` : action}${holds === VERDICT.proved ? "" : ", unless a delegation it was made from was revoked, which this page can't read"}`;
/** What the graph of who may read a record states where it leaves delegations out, by why it does. */
export const READERS_LEFT_OUT = {
	access: "You can't read every delegation here, so others may also allow reading this record.",
	limit: "There are more delegations here than the graph reads, so others may also allow reading this record.",
} as const;
export type TReadersLeftOut = keyof typeof READERS_LEFT_OUT;

/** Returns the anchor of the paragraph that explains the phrase of `key`: the one its heading has in the guide's text. */
export const guideAnchor = (key: TPhraseKey): string => headingAnchor(PHRASE[key].said);
/** Returns the address of that paragraph on the page of the guide, under the prefix that serves the page. */
export const guideAddress = (under: string, key: TPhraseKey): string => `${under}${GUIDE_ROUTE}#${guideAnchor(key)}`;
