/**
 * SPA-side schemas for graph query results and shared UI components.
 */
import * as z from "zod";
import { SortOrderSchema } from "@haibun/core/lib/quad-types.js";
import { AccessLevelSchema, AccessQueryLevelSchema } from "@haibun/core/lib/domains/resources.js";
import { HOLDINGS_IN_ORDER } from "@haibun/core/lib/domains/holding.js";
import { EarlOutcomeSchema } from "@haibun/core/lib/domains/earl.js";
import { CountedSchema } from "@haibun/core/lib/domains/hypermedia.js";
import { ChatStatusSchema } from "@haibun/core/lib/conversation/domains/turn-status.js";
import { ContextQuerySchema } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { CalledSchema } from "@haibun/core/lib/domains/called.js";
import { CLIENT_CACHE_SECTION } from "./elements.js";
import { aria } from "./aria.js";

// --- Combobox ---

const ComboboxOptionSchema = z.object({
	value: z.string(),
	label: z.string(),
	/**
	 * Optional secondary line shown below the label as smaller, dimmer text.
	 * Carries the "what does this represent" detail, input/output domain
	 * summary for a step option, the type or distinguishing field for a
	 * persisted-ref option. Filter matches on label OR secondary so either the
	 * visible label or a contextual hint can be typed.
	 */
	secondary: z.string().optional(),
	/**
	 * Optional expanded-detail block shown when the option is focused
	 * (keyboard) or hovered (mouse). Multiple lines welcome, full step gwta
	 * with inputs / outputs, or every persisted field of a node. Rendered in a
	 * panel adjacent to the dropdown to show what an option holds before it is
	 * picked.
	 */
	details: z.string().optional(),
	/**
	 * Optional section heading. Consecutive options sharing a `group` are
	 * rendered under one non-selectable header in the dropdown, e.g.
	 * "Declared" vs "Built-in" types in the type selector.
	 */
	group: z.string().optional(),
	/** A mark shown before the label, such as the mark of a step offered for the selected type. It isn't part of the label
	 *  a reader types, so a typed label matches without it. */
	mark: z.string().optional(),
});
export type TComboboxOption = z.infer<typeof ComboboxOptionSchema>;

/** The status of the page's turn: idle before the first question, else the status of the turn asked last. */
const TurnStatusSchema = z.enum(["idle", ...ChatStatusSchema.options]);
export type TTurnStatus = z.infer<typeof TurnStatusSchema>;

export const ComboboxSchema = z.object({
	value: z.string(),
	options: z.array(ComboboxOptionSchema),
	placeholder: z.string(),
	/** The control's accessible name, which a reader's assistive technology states in place of the placeholder. Empty, the
	 *  control states its placeholder alone. */
	label: z.string(),
	/** The words the holder found the options for, empty where they are the first of what it offers. */
	found: z.string(),
	/** How many records match what the holder offers, which may be more than its options. */
	matched: z.number().int().nonnegative(),
	/** What the control shows for the value it holds, where its holder states it: the page strip shows the search and
	 *  what it found. Empty, the control shows the chosen option's label. */
	shown: z.string(),
	/** Whether the control takes text that doesn't name an option as a value of its own, offered first as a new entry. */
	accepts: z.boolean(),
});

// --- Query view schema (for shu-graph-query component state) ---

export const QueryViewSchema = z.object({
	label: z.string().optional(),
	textQuery: z.string().optional(),
	sortBy: z.string().optional(),
	sortOrder: SortOrderSchema,
	showControls: z.boolean(),
});

// --- Context patterns (for LLM / actions bar) ---

// --- Column pane ---

export const ColumnPaneSchema = z.object({
	label: z.string().meta(aria("label")),
	active: z.boolean().meta(aria("current")),
	// The pane's share of the strip (0..1), not pixels: a width kept from one window restores sensibly into another, and
	// can never exceed the strip. A stored pixel width fails this and is dropped on restore.
	width: z.number().gt(0).lte(1).optional(),
	// Docked, the pane's open height as a share of the app (0..1), for the same reason its width is a share of the strip.
	height: z.number().gt(0).lte(1).optional(),
	// User-minimized: a persisted choice, distinct from the strip's transient accordion auto-collapse.
	minimized: z.boolean(),
	maximized: z.boolean(),
	docked: z.boolean(),
	closable: z.boolean(),
	pinned: z.boolean(),
	// The pane shows its details: its declaration, and what its view states of its subject beyond its reading.
	details: z.boolean(),
	// Whether the details' Schema disclosure is open, which the pane keeps across a reload.
	schemaOpen: z.boolean(),
	// Free-form: the pane strip writes the component tag for component panes; CSS only matches the well-known values.
	columnType: z.string(),
});

/** What a view shows by name, a type or a record: absent until the view opens on one, and where what it shows has none. A view holds no empty name,
 *  which a lookup would take for a name nothing has. */
export const ShownNameSchema = z.string().min(1).optional();

// --- Entity column ---

export const EntityColumnSchema = z.object({
	individualId: ShownNameSchema,
	persistedAs: ShownNameSchema,
	loading: z.boolean(),
	/** How this individual was served: from the in-memory session cache or the persisted browser store (offline), vs a
	 *  live fetch (undefined). Surfaced as a badge so a reader knows the view may be a stored copy, not freshly fetched. */
	fromStore: z.enum(["cache", "offline"]).optional(),
	/** Show annotations anchored in this body inline (on by default). When the body has annotations this renders the
	 *  inline annotated view; off returns to the plain body iframe. Kept per column via persistFields. */
	showAnnotations: z.boolean(),
	/** Enter the inline annotated view to author the first annotation on a body that doesn't have one yet (transient). */
	annotateMode: z.boolean(),
	showControls: z.boolean(),
	openDisclosures: z.array(z.string()),
});

/** The state of the editor of a text: whether a save of it is under way. */
export const TextEditorSchema = z.object({ saving: z.boolean() });
export const AnnotatedBodySchema = z.object({ hiddenKinds: z.array(z.string()) });

// --- Filter column ---

/** A filter column's listing: the records of a type whose property holds a value, or whose edges reach the record
 *  `incoming` names, as the `filter-incoming` pane addresses it. */
export const FilterColumnSchema = z.object({
	persistedAs: z.string().optional(),
	property: z.string().optional(),
	value: z.string().optional(),
	incoming: z.string().optional(),
	expression: z.string().optional(),
});

// --- Breadcrumb ---

export const BreadcrumbSchema = z.object({ queryLabel: z.string(), columns: z.array(z.string()), activeIndex: z.number() });

// --- Permissions ---

/** The permissions view's open sections. */
export const PermissionsSchema = z.object({ opened: z.array(z.enum(HOLDINGS_IN_ORDER)).describe("The categories of what the page holds that a reader opened") });

/** The changes a reader makes to what a turn's page allows its later turns. */
export const PERMISSION_CHANGE = { allow: "allow", deny: "deny", withdraw: "withdraw" } as const;

/** A reader's decision on a turn's authority, as it was made: the turn it was made on, the actions and the step the turn requested. */
export const PermissionDecisionSchema = z.object({
	turn: z.string(),
	change: z.enum(PERMISSION_CHANGE),
	actions: z.array(ActionSchema).min(1),
	request: z.object({ step: StepMethodSchema, reason: z.string() }).optional(),
	decidedAtTime: z.iso.datetime(),
});
export type TPermissionDecision = z.infer<typeof PermissionDecisionSchema>;

/** A signed delegation the page sent with a turn: the id of its `Capability` record, the turn's key it delegates to, what it states
 *  and when it expires. */
export const TurnDelegationSchema = z.object({
	turn: z.string(),
	capability: z.string(),
	controller: z.string(),
	actions: z.array(ActionSchema),
	expires: z.iso.datetime(),
	sentAtTime: z.iso.datetime(),
});
export type TTurnDelegation = z.infer<typeof TurnDelegationSchema>;

/** A decision with the evidence of it: the delegations that state its actions, and for each the turns that carried it and the agents
 *  that acted in them. For an allow, those sent after it. For a withdrawal, those sent before it that hadn't expired. */
export const DecisionEvidenceSchema = PermissionDecisionSchema.extend({
	delegations: z.array(z.object({ capability: z.string(), signedAtTime: z.iso.datetime(), expires: z.iso.datetime(), agents: z.array(CalledSchema.shape.performer) })),
});
export type TDecisionEvidence = z.infer<typeof DecisionEvidenceSchema>;

/** The part of a response a reader has open: the context it sent, the calls it made, its authority, or none. One is open at a time. */
export const ChatMessageViewSchema = z.object({ openPart: z.enum(["context", "calls", "authority", ""]) });
export type TTurnPart = z.infer<typeof ChatMessageViewSchema>["openPart"];
export const ClientCacheColumnSchema = z.object({ openSections: z.array(z.enum(CLIENT_CACHE_SECTION)) });
export const UnificationViewSchema = z.object({
	opened: z.array(z.string()).describe("The sections and the groups a reader opened, each by its key"),
	closed: z.array(z.string()).describe("The sections and the groups a reader closed, each by its key"),
});

export const PageKeySchema = z.object({
	/** The page's key as a did:key: the key to which a holder delegates. */
	controller: z.string(),
});

// --- Result table ---

export const ResultTableSchema = z.object({
	sortBy: z.string().optional(),
	/** The field whose runs of one value the table heads, which the read orders by. */
	groupBy: z.string().optional(),
	/** How many records each group holds, by the group's value as `groupCountKeyOf` states it, where the read counted them. */
	groupCounts: z.record(z.string(), z.number().int().nonnegative()).optional(),
	sortOrder: SortOrderSchema,
	selectable: z.boolean(),
	displayMode: z.enum(["full", "objects", "pairs"]),
	fixedProperty: z.string().optional(),
	total: z.number(),
	limit: z.number(),
	offset: z.number(),
	paginated: z.boolean(),
});

/** What a view states it shows, as the page's actions read it: the patterns, the level at which they are read, and what the
 *  view holds of them. A view states it with `CONTEXT_CHANGE`, and the app checks it against this schema. */
export const PageContextSchema = z.object({
	patterns: ContextQuerySchema,
	readLevel: AccessQueryLevelSchema,
	label: z.string().optional(),
	total: CountedSchema.optional(),
	folder: z.string().optional(),
	textQuery: z.string().optional(),
	expression: z.string().optional(),
});
export type TPageContext = z.infer<typeof PageContextSchema>;

/** A step a view requests the actions bar to open with `STEP_CHOOSE`: its method, the arguments it fixes, the values its inputs start
 *  with, which a reader changes before the call, and whether the step runs as soon as its caller mounts. */
export const StepChoiceSchema = z.object({
	method: z.string().min(1),
	args: z.record(z.string(), z.unknown()).optional(),
	values: z.record(z.string(), z.string()).optional(),
	auto: z.boolean().optional(),
});
export type TStepChoice = z.infer<typeof StepChoiceSchema>;

/** The context that goes with an active record: the patterns an ask about the record carries, and the access level
 *  at which they are read. */
export const BundleSchema = z.object({ patterns: ContextQuerySchema, accessLevel: AccessQueryLevelSchema });

/** A question from the history sent again: its words, the records it was about, the turn it replied to, and whether it
 *  is sent as it was or put in the input to edit. Either way it replies where the question did, as a branch there. */
export const QuestionForkSchema = z.object({ prompt: z.string().min(1), patterns: ContextQuerySchema, inReplyTo: z.string().optional(), send: z.boolean() });
export type TQuestionFork = z.infer<typeof QuestionForkSchema>;
/** The assertion a badge's state rests on, as a held correction's badge states it: its record's id, its outcome and the level it is
 *  held at. A hypothesis states the other outcome of it, at that level. */
export const BadgeAssertionSchema = z.object({ assertion: z.string().min(1), outcome: EarlOutcomeSchema, accessLevel: AccessLevelSchema }).strict();
export type TBadgeAssertion = z.infer<typeof BadgeAssertionSchema>;
/** A discussion a badge's Discuss control requests: the records the next question is about, the badge's record and its derivation, the
 *  turn it replies to where the badge is inside a turn, as a branch there, and the assertion the badge's state rests on, where it rests
 *  on one. Without that turn, it replies where the next question does. */
export const DiscussionSchema = QuestionForkSchema.pick({ patterns: true, inReplyTo: true }).extend({ assertion: BadgeAssertionSchema.optional() });
export type TDiscussion = z.infer<typeof DiscussionSchema>;
/** A question cell sent again: the session that holds it, its question's record, which names its turn, and the record its turn was
 *  addressed to, by its conversation target type and its id, which is the model a turn names. The turn replies where the question did. */
export const QuestionAgainSchema = z.object({ session: z.string().min(1), question: z.string().min(1), targetType: z.string().min(1), target: z.string().min(1) }).strict();
export type TQuestionAgain = z.infer<typeof QuestionAgainSchema>;
/** The passage a reader selected in a column, which its offers send to the ask pane as a quoted question's start. */
export const PassageQuoteSchema = z.object({ quote: z.string().min(1) }).strict();
export type TPassageQuote = z.infer<typeof PassageQuoteSchema>;
export type TBundle = z.infer<typeof BundleSchema>;

// --- Actions bar ---

/** The actions bar's modes. search browses and filters the graph, and is the default. step runs a haibun step. The ask mode
 *  converses with a model, and the mode control offers it only where actuality registers an ask-capable step. */
export const BAR_MODES = ["search", "ask", "step"] as const;
export const ActionsBarSchema = z.object({ mode: z.enum(BAR_MODES).describe("Mode"), showControls: z.boolean() });

// --- Record steps ---

/** What `<shu-record-steps>` holds of its record, and whether its further steps are listed. */
export const RecordStepsStateSchema = z.object({ label: ShownNameSchema, recordId: ShownNameSchema, compact: z.boolean(), moreOpen: z.boolean() });
