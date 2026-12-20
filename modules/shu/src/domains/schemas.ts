/**
 * SPA-side schemas for graph query results and shared UI components.
 */
import * as z from "zod";
import { ariaOnControl } from "./aria.js";
import { SortOrderSchema } from "@haibun/core/lib/quad-types.js";
import { AccessLevelSchema, AccessQueryLevelSchema } from "@haibun/core/lib/domains/resources.js";
import { EarlOutcomeSchema } from "@haibun/core/lib/domains/earl.js";
import { CRITERION_FACETS } from "@haibun/core/lib/domains/goal-resolution.js";
import { CountedSchema } from "@haibun/core/lib/domains/hypermedia.js";
import { ChatStatusSchema } from "@haibun/core/lib/conversation/domains/turn-status.js";
import { ContextQuerySchema } from "@haibun/core/lib/conversation/domains/context-patterns.js";
import { CLIENT_CACHE_SECTION } from "./elements.js";
import { aria } from "./aria.js";
import { PageRefusalSchema } from "../page/domains/refusal.js";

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

// --- Entity column ---

export const EntityColumnSchema = z.object({
	individualId: z.string(),
	persistedAs: z.string(),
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

export const BreadcrumbSchema = z.object({ queryLabel: z.string(), columns: z.array(z.string()), activeIndex: z.number(), hasSync: z.boolean() });

// --- Permissions ---

/** The permissions view's open sections. */
export const PermissionsSchema = z.object({ principalsOpen: z.boolean(), actionsOpen: z.boolean() });

export const DomainChainViewSchema = z.object({ findingsOpen: z.boolean().describe("Whether the findings of the unification's lint show") });
export const ChatMessageViewSchema = z.object({ contextOpen: z.boolean(), callsOpen: z.boolean() });
export const ClientCacheColumnSchema = z.object({ openSections: z.array(z.enum(CLIENT_CACHE_SECTION)) });
export const UnificationViewSchema = z.object({
	openGoal: z.string().optional().describe("The goal whose steps show").meta(ariaOnControl("expanded")),
	openWaypoint: z.string().optional(),
	goalsOpen: z.boolean().describe("Whether a reader opened the section of goals, which stays closed unless a goal is addressed"),
	addressed: z.string().optional().describe("The criterion the address names, by its address"),
	openFacets: z.array(z.enum(CRITERION_FACETS)).describe("The sections of criteria a reader opened"),
	closedFacets: z.array(z.enum(CRITERION_FACETS)).describe("The sections of criteria a reader closed"),
	closedBindings: z.array(z.string()),
	openProofs: z.array(z.string()).describe("The waypoints whose proof shows"),
	openGroups: z.array(z.string()).describe("The groups of criteria a reader opened: a requirement's parts by its address, a config's features by its config"),
	closedGroups: z.array(z.string()).describe("The groups of criteria a reader closed, by the same keys"),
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

/** A step a view requests the actions bar to open with `STEP_CHOOSE`: its method, the arguments it fixes, and whether the
 *  step runs as soon as its caller mounts. */
export const StepChoiceSchema = z.object({ method: z.string().min(1), args: z.record(z.string(), z.unknown()).optional(), auto: z.boolean().optional() });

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

/** The outcome of a step run in place beside a record. */
const RecordStepOutcomeSchema = z.object({ method: z.string().min(1), summary: z.string(), path: z.array(z.number()).optional(), refusal: PageRefusalSchema.optional() });

/** What `<shu-record-steps>` holds of its record and the step it runs in place. */
export const RecordStepsStateSchema = z.object({
	label: z.string(),
	recordId: z.string(),
	compact: z.boolean(),
	moreOpen: z.boolean(),
	/** The step whose form is open, by the link it follows where it follows one, else by its method (`stepKeyOf`). */
	activeStep: z.string().optional(),
	outcome: RecordStepOutcomeSchema.optional(),
});
