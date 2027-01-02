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
	visitor: { said: "Visitor", means: "Nobody has signed in, and this browser's key has no permission. Only what this instance allows everyone is available." },
	browserKey: {
		said: "This browser's key",
		means: "This browser has been given access. Its key identifies the browser and not the person who uses it, so work done here is recorded as done by software.",
		term: PROV_SOFTWARE_AGENT,
	},
	person: { said: "Signed in", means: "A passkey has shown who is using this browser. Work done here is recorded as that person's.", term: PROV_PERSON },
	ended: { said: "Access ended", means: "The access had a time limit, which has passed. Only what this instance allows everyone is available." },
	unchecked: { said: "No access control", means: "This instance doesn't check who uses it. Everyone who opens it can do the same things." },
	signIn: { said: "Sign in", means: "Use a passkey, with a fingerprint, a face or a PIN. The passkey must already have access to this instance." },
	askForAccess: {
		said: "Ask for access",
		means: "The person who runs this instance can give this browser access. Send them this browser's key, which isn't a secret, and reload the page once they have added it.",
	},
	addPasskey: {
		said: "Add a passkey",
		means:
			"A browser that has access can add its user's passkey. The browser's own access then ends, and that person signs in with the passkey, here or in any browser that has it.",
		term: SEC_VERIFICATION_METHOD,
	},
	approveCall: {
		said: "Approve one action",
		means: "A few important actions, such as approving a change or giving access, ask for a passkey each time. The page shows exactly what is being approved.",
		term: SEC_CAPABILITY_INVOCATION_METHOD,
	},
	permissionGraph: {
		said: "Graph of permissions",
		means: "Shows who gave each permission to whom, back to the instance's own key, and what each one allows. Only permissions that this browser may read are shown.",
		term: PROV_DELEGATION,
	},
	agentPermission: {
		said: "Permission for the agent",
		means:
			"In a conversation, the agent is the model that receives the question. The first question of a conversation also gives the agent a permission, signed by this browser's key. It lists the steps the agent may use and the records it may read while it responds in that conversation, and nothing else. Later questions there use the same permission. To withdraw it, open its record.",
		term: PROV_DELEGATION,
	},
	turnConversation: {
		said: "this conversation",
		means: "The questions, replies and records of one conversation, including confidential ones. This permission doesn't include other conversations.",
		term: AS_COLLECTION,
	},
	agentInstructions: {
		said: "its own instructions",
		means:
			"Instructions that someone wrote for this model on this instance. They are a confidential record. Apart from this conversation, the host is sent no confidential records, so this permission lets it receive this one.",
		term: PROV_DELEGATION,
	},
	allowingAgent: {
		said: "Allow a step",
		means:
			"Signs a permission for this one step and this one agent, for the chosen time. No other model can use it. The agent can use it from its next call, even while it is responding. The agent's settings list every permission in force. To withdraw one, open its record.",
		term: PROV_DELEGATION,
	},
	notAllowable: {
		said: "can't be allowed here",
		means:
			"A person can give an agent only a permission that their own permissions include. The page names the missing one. Open it to see who has it and to ask for it, or open the graph of permissions to see where the permissions here come from.",
		term: PROV_DELEGATION,
	},
	unreadInTurn: {
		said: "isn't available to this model",
		means:
			"The step reads confidential records of the whole instance, and the host of this model is sent only the confidential records that a permission names. A model whose host is sent confidential records can use the step.",
	},
	contextLimit: {
		said: "Context limit (tokens)",
		means: "The most tokens that one question and its reply may use, including the conversation, its records and what the page shows. Leave it empty to use the model's own limit.",
	},
	toolRounds: {
		said: "Tool call rounds",
		means: "How many times the model may ask for tool calls before it must reply. If it uses every round without replying, the question fails. With 0, the model has no tools.",
	},
	paneAccess: { said: "Permissions for this pane", means: "The permissions that the steps of this pane need. Missing ones are first. Open one to see who has it." },
	openInApp: {
		said: "Open in the app",
		means: "This address shows a record, a list or a source file as plain text. The app also shows its links, its graph and the steps that use it.",
	},
	recordLists: {
		said: "Records by type",
		means:
			"The types of record on this instance, each with a list of the records that may be read. The lists have addresses that open without signing in when the instance lets everyone read unrestricted records.",
		term: AS_COLLECTION,
	},
	sharedCaches: {
		said: "Shared caches",
		means:
			"Servers in front of this instance that keep copies of what everyone may read. When a record changes, the instance has them delete their copies. They never keep a confidential record.",
	},
	copiesElsewhere: {
		said: "Copies elsewhere remain",
		means:
			"Making a record confidential stops this instance and its shared caches from serving it to everyone. A person, site or search engine that already has a copy still has it.",
	},
	timeWindow: {
		said: "Time window",
		means: "The span of time that the page shows. Every list, search, count and graph uses it, so past records can be seen as they were recorded.",
		term: TIME_INTERVAL,
	},
	validTime: { said: "Valid time", means: "When the recorded event happened, such as when an email was sent. A record without such a time is placed by when it was created." },
	deviceCopy: {
		said: "Kept on this device",
		means: "This browser keeps a copy of what it has read, so that it can show an actuality that has ended. Deleting the copy deletes nothing from the instance.",
	},
	sharedText: {
		said: "Shared editing",
		means: "Everyone who edits a text sees each change as it is typed. The record changes when someone saves, and its earlier text is kept as a revision.",
	},
	unsentWords: {
		said: "Unsent changes",
		means:
			"Changes typed while the instance doesn't respond are kept on this device and sent when it responds. If the instance refuses a change, the text stays here to be copied. When several people use this browser, each person's unsent changes are kept apart, and are shown and sent only when that person signs in.",
	},
	fork: { said: "Fork", means: "A message that was sent doesn't change. Editing it creates a new message, which replies to the same one as the original." },
	identities: { said: "Identities and groups", means: "The names and keys that the signed-in person is recorded under, and the groups they belong to." },
	records: { said: "Readable records", means: "Records that can be read with the permissions available here, at the chosen access level." },
	openWork: { said: "Open work", means: "Records open in this page, and tasks and decisions that aren't finished." },
	needsChecking: { said: "Needs checking", means: "Records with no settled verdict, for example because something they depend on changed after the last check." },
	ready: { said: "Ready to run", means: "Steps whose inputs and permissions are available. Open a step to run it." },
	reachable: { said: "Reachable results", means: "Results that one step, or a few steps in order, would produce. The nearest are first. Nothing has been run yet." },
	watchedStatement: { said: "Watched statements", means: "Statements that are checked again each time a record they depend on changes.", term: EARL_TEST_CASE },
	claim: { said: "Claims", means: "Statements that someone recorded, each checked against the facts on this instance.", term: EARL_TEST_CASE },
	check: {
		said: "Checks",
		means: "Results that a tool or a person reported, such as whether a page meets an accessibility rule. Tests are run by the instance itself.",
		term: EARL_TEST_CASE,
	},
	lacking: {
		said: "Results that need a permission",
		means: "Results whose steps need a permission that is missing, or a change request that someone else must grant. Open one to see which, and to ask for it.",
	},
} as const satisfies Record<string, TPhrase>;
export type TPhraseKey = keyof typeof PHRASE;

/** A section of the guide: its heading, what it says of the terms it is about, and the phrases it explains in their order, each with what its meaning alone leaves out. */
export type TGuideSection = { readonly heading: string; readonly says?: string; readonly phrases: readonly { readonly key: TPhraseKey; readonly more?: string }[] };

/** The heading over the ways to get access, in the guide and in the page's panel. */
export const MORE_ACCESS_SAID = "Getting access";
/** The heading of what a question to a model gives its turn. */
const ASKING_SAID = "Asking a model";
/** What a turn reads beside its conversation: the records its page reads, or the unrestricted ones alone. */
export const TURN_READS: Readonly<Record<Visibility, string>> = { [Access.confidential]: "every readable record", [Access.unrestricted]: "unrestricted records" };
/** What the line beside Send says of the host, after its name. */
export const HOST_IS_SENT = "receives what the model reads";
/** The title of the guide. */
export const GUIDE_TITLE = "How this works";

/** The guide, in the order a new person needs it, and then its glossary, by name. */
export const GUIDE: readonly TGuideSection[] = [
	{
		heading: "Identity",
		phrases: [
			{ key: "visitor" },
			{
				key: "browserKey",
				more: "The secret part of the key never leaves this browser. Another browser, browser profile or address of this instance has its own key, which starts without access.",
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
			{ key: "askForAccess", more: "For example, they can add the key to the instance's list of owners and restart it." },
			{ key: "addPasskey" },
			{ key: "approveCall" },
		],
	},
	{
		heading: "Steps and permissions",
		says: "Everything an instance does is a step. When a permission for a step is missing, the page shows which one and offers to ask for it. A permission is given by a delegation. Unification shows which steps lead to a goal, by backward chaining from a wanted result or by forward chaining from what is available.",
		phrases: [
			{ key: "ready" },
			{ key: "reachable" },
			{ key: "lacking" },
			{ key: "paneAccess" },
			{ key: "permissionGraph", more: "It opens from each place that uses a permission, and shows only the permissions used there." },
		],
	},
	{
		heading: "Checks and verdicts",
		says: "Each requirement is checked by tests, and each test has a verdict. A waypoint and a feature have the verdict of the last time they were checked. A quorum is met when enough have approved.",
		phrases: [{ key: "watchedStatement" }, { key: "claim" }, { key: "check" }],
	},
	{
		heading: ASKING_SAID,
		says: "A model runs on a host, which can be this computer or another company's service. The line beside Send shows the host, and what the model may do and read.",
		phrases: [
			{ key: "agentPermission" },
			{ key: "turnConversation", more: "The host always receives this conversation, since the question is part of it." },
			{ key: "agentInstructions" },
			{ key: "allowingAgent", more: "A permission without a chosen time ends no later than this browser's own access." },
			{ key: "notAllowable" },
			{ key: "unreadInTurn" },
			{ key: "contextLimit" },
			{ key: "toolRounds" },
		],
	},
	{
		heading: "Records",
		says: "An instance keeps everything as records. Each record opens in a pane, has links to follow, and can be given an annotation or a note. This guide can too.",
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
		heading: "Time and copies",
		phrases: [
			{ key: "timeWindow" },
			{ key: "validTime" },
			{ key: "deviceCopy", more: "The copy has a size limit, and its oldest parts are deleted first. A copy in the format of an earlier version is deleted." },
		],
	},
	{ heading: "Writing together", phrases: [{ key: "sharedText" }, { key: "unsentWords" }, { key: "fork" }] },
	{
		heading: "Glossary",
		says: "The terms of this system, each with the matching term of a published standard.",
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
	key: "See where these permissions come from",
	delegation: "See who gave this permission",
	turn: "See what the model may do here",
	delegator: "See which permissions this key can give",
	record: "See who can read this",
} as const;
export type TAuthorityPlace = keyof typeof AUTHORITY_SAID;

/** The names that a page shows in place of a key: the instance's, this browser's, and that of the person signed in. */
export const HOLDER_SAID = { instance: "This instance", browser: PHRASE.browserKey.said, you: "The person signed in" } as const;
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
	`${DELEGATION_SAID.allows} ${action === EVERY_ACTION ? everythingSaid : action}${holds === VERDICT.proved ? "" : ", unless it was withdrawn further up, which this page can't read"}`;
/** What the graph of who may read a record states where it leaves delegations out, by why it does. */
export const READERS_LEFT_OUT = {
	access: "Some permissions here can't be read, so others may also be able to read this record.",
	limit: "There are more permissions than the graph shows, so others may also be able to read this record.",
} as const;
export type TReadersLeftOut = keyof typeof READERS_LEFT_OUT;

/** Returns the anchor of the paragraph that explains the phrase of `key`: the one its heading has in the guide's text. */
export const guideAnchor = (key: TPhraseKey): string => headingAnchor(PHRASE[key].said);
