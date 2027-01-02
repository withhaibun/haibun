/**
 * The guide: how an instance works, for a person who is new to it, as the phrases the page uses. A phrase is its words and what they mean, and names the term of the vocabulary it
 * stands for where a standard has one. The guide states each phrase with its meaning, in the order a new person needs them, and the page, its sign-in page and the tests read the
 * same constants, so one thing is said one way. The page shows a phrase as a link to its paragraph (`phraseTpl`).
 */
import { EVERY_ACTION } from "@haibun/core/lib/domains/actions.js";
import { headingAnchor } from "@haibun/core/lib/domains/document-content.js";
import { Access, type Visibility } from "@haibun/core/lib/domains/access-levels.js";
import { TERM } from "@haibun/core/lib/domains/glossary.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import {
	AS_COLLECTION,
	EARL_TEST_CASE,
	PROV_PERSON,
	PROV_SOFTWARE_AGENT,
	PROV_DELEGATION,
	SEC_CAPABILITY_INVOCATION_METHOD,
	SEC_VERIFICATION_METHOD,
	TIME_INTERVAL,
} from "@haibun/core/lib/domains/vocabularies.js";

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
	addPasskey: {
		said: "Add your passkey",
		means: "A browser that was given access can add your passkey. After that, the browser's own access ends, and you sign in with the passkey, here or in any browser that has it.",
		term: SEC_VERIFICATION_METHOD,
	},
	approveCall: {
		said: "Approve one action",
		means: "A few important actions ask for your passkey each time you run them. The page shows you exactly what you're approving.",
		term: SEC_CAPABILITY_INVOCATION_METHOD,
	},
	permissionGraph: {
		said: "Graph of permissions",
		means:
			"Each delegation as a link from the one it was made from, back to the instance's own key, with who holds it, who gave it, and what it allows less than the one before it. It shows only the delegations that you can read.",
		term: PROV_DELEGATION,
	},
	agentPermission: {
		said: "Sending permits the agent",
		means:
			"The agent is the model that you ask. The first question that you send it in a conversation gives it a permission there, which your key signs: the steps it may use and the records it may read while it responds in that conversation. Your later questions there use the same permission. The agent does nothing else in your name, and the permission's own record withdraws it.",
		term: PROV_DELEGATION,
	},
	turnConversation: {
		said: "this conversation",
		means:
			"The questions, the responses and the records that a conversation's turns made, confidential ones too. A turn reads those of its own conversation and no confidential record of another.",
		term: AS_COLLECTION,
	},
	agentInstructions: {
		said: "its own instructions",
		means:
			"The record that this instance keeps of the model, with the instructions that someone wrote for it, where someone did. It is confidential, and the model works on a host that isn't sent confidential records. Your permission names this one record, so that host is sent it.",
		term: PROV_DELEGATION,
	},
	allowingAgent: {
		said: "Allow a step",
		means:
			"Your key signs a permission for that one step, to that one agent, for as long as you choose. An agent that is responding can use it from its next call, and no other model gets it. Each permission in force is listed in the agent's settings. Its own record withdraws it, and the agent's next step then goes without it.",
		term: PROV_DELEGATION,
	},
	contextLimit: {
		said: "Context limit (tokens)",
		means:
			"The most tokens of the model's window that a question, with its conversation, its records and what the page shows, and its response use together. Empty, a question may fill the model's window.",
	},
	toolRounds: {
		said: "Tool calls",
		means:
			"The most rounds of tool calls a turn makes. A round is one reply from the model with the calls it requests. A turn that uses every round without a response fails. With 0, the model is offered no tools.",
	},
	paneAccess: {
		said: "What this pane needs",
		means: "The permissions that the steps of this pane require, those you lack first. A permission that a call here was refused for is listed too. Open one to see who has it.",
	},
	openInApp: {
		said: "Open in the app",
		means:
			"The address of a record, a list or a source shows what it names as plain text, without a key and without scripts. The app shows it with its links, its graph and what you can do with it. A browser that has opened the app shows it there from then on.",
	},
	recordLists: {
		said: "Records by type",
		means:
			"The types this instance holds records of, each with the list of those you can read. It lists them to everyone only where whoever runs it lets everyone read its unrestricted records. A list and each of its records have addresses, which open without a key and without scripts.",
		term: AS_COLLECTION,
	},
	sharedCaches: {
		said: "Shared caches",
		means:
			"A shared cache in front of this instance keeps copies of what everyone may read, and serves them without asking the instance. When a record changes, the instance has the caches drop their copies. A cache never keeps a confidential record.",
	},
	copiesElsewhere: {
		said: "Copies elsewhere aren't recalled",
		means:
			"When you make a record confidential, this instance stops serving it to everyone, and has its shared caches drop it before it reports the change as done. A copy that another person, site or search engine already has stays where it is.",
	},
	timeWindow: {
		said: "Window of time",
		means: "The span of time whose records the page shows. Every list, search, count and graph of the page keeps to it, so you can look back at what was recorded then.",
		term: TIME_INTERVAL,
	},
	validTime: {
		said: "valid time",
		means: "When what a record records happened, as its type declares, such as when an email was sent. A record that states no such time is placed by when it was generated.",
	},
	deviceCopy: {
		said: "Kept on this device",
		means: "This browser keeps a copy of what it reads of an actuality, so it can show one that has ended. Deleting the copy deletes nothing from the instance.",
	},
	sharedText: {
		said: "Editing a text together",
		means: "Everyone who edits a text sees each change as it is typed. The record keeps its text until someone saves, and a save keeps the text it replaces as a revision.",
	},
	unsentWords: {
		said: "Words the instance doesn't hold yet",
		means:
			"While the instance doesn't respond, this device keeps what you type, and sends it once the instance responds. If the instance refuses a change, your words stay here, and you can copy them. Words that another person typed in this browser are shown and sent once that person signs in here again and opens the text.",
	},
	fork: { said: "Fork", means: "A record that was sent stays as it was sent. Your edit of it is sent as a new record, which replies where that one did." },
	identities: { said: "Your identities and groups", means: "The names and keys this instance records you under, and the groups you belong to." },
	records: { said: "Records you can read", means: "Facts and other records at the access level you chose." },
	openWork: { said: "Open work", means: "What you have open in this page, and tasks and decisions that aren't finished." },
	needsChecking: { said: "Needs checking", means: "Records whose verdict isn't settled, for example because something they depend on changed after the last check." },
	ready: { said: "Steps you can run now", means: "You have what these need, and permission to run them. Open a step to run it." },
	reachable: { said: "Results you can reach", means: "Running one step, or a few in order, would produce these. The nearest come first. Nothing has been run yet." },
	watchedStatement: { said: "Watched statements", means: "Statements that someone is watching. Each is checked again when a record it depends on changes.", term: EARL_TEST_CASE },
	claim: { said: "Claims", means: "Statements made by records. Each is judged from the facts this instance has.", term: EARL_TEST_CASE },
	check: { said: "Checks", means: "Results that a tool or a person reported, such as whether a page meets an accessibility rule.", term: EARL_TEST_CASE },
	lacking: {
		said: "Results that need permission",
		means: "Each of these needs one permission that you don't have, or a change request that others grant. Open one to see which, and to ask for it.",
	},
} as const satisfies Record<string, TPhrase>;
export type TPhraseKey = keyof typeof PHRASE;

/** A section of the guide: its heading, what it says of the terms it is about, and the phrases it explains in their order, each with what its meaning alone leaves out. */
export type TGuideSection = { readonly heading: string; readonly says?: string; readonly phrases: readonly { readonly key: TPhraseKey; readonly more?: string }[] };

/** The heading over the ways to get access, in the guide and in the page's panel. */
export const MORE_ACCESS_SAID = "How to get more access";
/** The heading of what a question to a model gives its turn. */
const ASKING_SAID = "What you give a model when you ask";
/** What a turn reads beside its conversation: the records its page reads, or the unrestricted ones alone. */
export const TURN_READS: Readonly<Record<Visibility, string>> = { [Access.confidential]: "every record you can read", [Access.unrestricted]: "unrestricted records" };
/** What the line beside Send says of the host, after its name. */
export const HOST_IS_SENT = "is sent what the turn reads";
/** The title of the guide. */
export const GUIDE_TITLE = "How this works";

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
			{ key: "addPasskey" },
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
			{ key: "paneAccess" },
			{ key: "permissionGraph", more: "It opens from each place that uses a permission, and shows the delegations of that place alone." },
		],
	},
	{
		heading: "What is checked",
		says: "Each requirement is checked by tests, and each test has a verdict. The verdict of a waypoint comes from the last time its steps ran, and that of a feature from its last run. A quorum is met once enough of its approvals have been given.",
		phrases: [{ key: "watchedStatement" }, { key: "claim" }, { key: "check" }],
	},
	{
		heading: ASKING_SAID,
		says: "A question is sent to a model by its host, which can be this computer or another company's service. The line beside Send names the host, and says what the question's turn may do and read, before you send it.",
		phrases: [
			{ key: "agentPermission" },
			{ key: "turnConversation", more: "A host that isn't sent confidential records is still sent this conversation, since your question is in it." },
			{ key: "agentInstructions" },
			{ key: "allowingAgent", more: "A permission that you don't set a time for ends at the latest when what this browser was given ends." },
			{ key: "contextLimit" },
			{ key: "toolRounds" },
		],
	},
	{
		heading: "What you have here",
		says: "What the instance keeps for you are records. You can open each one in a pane, follow its links, and write an annotation or a note on it, this guide included.",
		phrases: [
			{ key: "identities" },
			{ key: "records" },
			{ key: "recordLists" },
			{ key: "openInApp" },
			{ key: "sharedCaches" },
			{ key: "copiesElsewhere" },
			{ key: "openWork" },
			{ key: "needsChecking" },
		],
	},
	{
		heading: "What the page shows, and when",
		phrases: [
			{ key: "timeWindow" },
			{ key: "validTime" },
			{
				key: "deviceCopy",
				more: "The copy of a graph has a bound, and its oldest statements are deleted once it is passed. A copy that an earlier build wrote in another format is deleted when this one opens it.",
			},
		],
	},
	{ heading: "Writing with others", phrases: [{ key: "sharedText" }, { key: "unsentWords" }, { key: "fork" }] },
	{
		heading: "Glossary",
		says: "The words this system uses in a sense of its own. Each names the term of a published standard that it stands for.",
		phrases: (Object.keys(TERM) as (keyof typeof TERM)[]).sort((one, other) => TERM[one].said.localeCompare(TERM[other].said)).map((key) => ({ key })),
	},
];

/** The phrases that name something a person does, each with what the link that does it says. */
export const DEED = { signIn: "Sign in now", askForAccess: "Show this browser's key" } as const satisfies Partial<Record<TPhraseKey, string>>;
export type TDeed = keyof typeof DEED;

/** How long what a question permits lasts, which ends the sentence beside Send. */
export const WHILE_IT_RESPONDS_HERE = "while it responds here";
/** What each link to the graph of permissions says, by what the graph it opens is about. */
export const AUTHORITY_SAID = {
	key: "See where your permissions come from",
	delegation: "See who gave this permission",
	turn: "See what you gave this turn",
	delegator: "See what this key could give",
	record: "See who can read this",
} as const;
export type TAuthorityPlace = keyof typeof AUTHORITY_SAID;

/** The names a reader knows keys by, which title each such key wherever a page shows it: the instance's, this page's, and that of the person who signed in. */
export const HOLDER_SAID = { instance: "This instance", browser: PHRASE.browserKey.said, you: "You" } as const;
/** What a graph states of a permission: what it allows, and why it no longer holds. */
export const DELEGATION_SAID = { allows: "allows", withdrawn: "withdrawn", restsOnWithdrawn: "a permission it was made from was withdrawn" } as const;
/** Every action, in words beside the sign of it. */
export const everythingSaid = `everything (${EVERY_ACTION})`;
/** When a record ends or ended, before how far off that is. */
export const END_SAID = { ends: "ends", ended: "ended" } as const;
/** Whether a delegation that allows a read is known to hold: proved, or unknown where the page didn't read each delegation it rests on. */
export type TReaderVerdict = typeof VERDICT.proved | typeof VERDICT.unknown;
/** What the graph states on the link of a delegation to a record it allows reading. */
export const allowsSaid = (action: string, holds: TReaderVerdict = VERDICT.proved): string =>
	`${DELEGATION_SAID.allows} ${action === EVERY_ACTION ? everythingSaid : action}${holds === VERDICT.proved ? "" : ", unless a delegation it was made from was revoked, which this page can't read"}`;
/** What the graph of who may read a record states where it leaves delegations out, by why it does. */
export const READERS_LEFT_OUT = {
	access: "You can't read every delegation here, so others may also allow reading this record.",
	limit: "There are more delegations here than the graph reads, so others may also allow reading this record.",
} as const;
export type TReadersLeftOut = keyof typeof READERS_LEFT_OUT;

/** Returns the anchor of the paragraph that explains the phrase of `key`: the one its heading has in the guide's text. */
export const guideAnchor = (key: TPhraseKey): string => headingAnchor(PHRASE[key].said);
