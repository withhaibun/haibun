/**
 * How the index shows a type's records: the layout it opens in, the tallies a card counts, and the calls each record offers. A
 * stepper adds these to a type another package declares through a domain augmentation.
 */
import * as z from "zod";
import { waypointPlaceholders } from "../steps/domains/waypoint-call.js";

/** The layouts in which the index shows a type's records: rows of fields, a card for each record, or the cards threaded under the
 *  records to which they reply. */
export const INDEX_LAYOUTS = ["table", "cards", "thread"] as const;
export const IndexLayoutSchema = z.enum(INDEX_LAYOUTS);
export type TIndexLayout = z.infer<typeof IndexLayoutSchema>;
/** The layouts of the index, by name. */
export const INDEX_LAYOUT = IndexLayoutSchema.enum;
/** The layout of a type's index where the type doesn't declare one. */
export const DEFAULT_INDEX_LAYOUT: TIndexLayout = INDEX_LAYOUT.table;
/** The most of a record's body a card shows, and the share it shows where the type doesn't state one. */
export const MAX_CARD_PREVIEW_CHARS = 800;
export const DEFAULT_CARD_PREVIEW_CHARS = 400;

/** The records of `type` whose edge `edge` reaches a record, as its pane lists them: under `title`, such as the groups of a collection, and, where `whole` is set,
 *  before the others and each with its text, such as the note that summarizes it. */
const LinkedFromSchema = z.object({ type: z.string().min(1), edge: z.string().min(1), title: z.string().min(1), whole: z.literal(true).optional() }).strict();
export type TLinkedFrom = z.infer<typeof LinkedFromSchema>;

/** The statement that the waypoint that starts a record takes the one value a reader fills above the index. */
export const STARTS_WITH_ONE_INPUT = "a waypoint that starts a record names one placeholder, which a reader fills above the index";
/** The library waypoint that creates a record of a type from one value, such as a collection from its name, and what it does. */
const StartsSchema = z
	.object({ waypoint: z.string().min(1), summary: z.string().min(1) })
	.strict()
	.refine(({ waypoint }) => waypointPlaceholders(waypoint).length === 1, { message: STARTS_WITH_ONE_INPUT, path: ["waypoint"] });

/** How the index shows a type's records (`THypermediaTopology.index`): the layout it opens in, the edges that thread a record under
 *  another record of its type, the characters of a body a card shows, the field each slot of a card's header takes, the fields a
 *  record pane shows first, in order, the links from other records it lists first, and whether the index opens on the type. A catalog refuses `landing` on two types. */
export const IndexViewSchema = z
	.object({
		defaultLayout: IndexLayoutSchema.optional(),
		/** The properties and edges a record pane shows first, in this order. A type that doesn't state them shows its fields in
		 *  declaration order (`primaryFieldsOf`). */
		record: z.array(z.string().min(1)).min(1).readonly().optional(),
		/** Set where the index opens on this type. A type that doesn't state it leaves the choice to `landingTypeOf`. */
		landing: z.literal(true).optional(),
		threadEdges: z.array(z.string().min(1)).min(1).optional(),
		/** The links from other records that a record pane lists first, in this order, each under the title that says what its records are to this one. An edge that
		 *  reaches any resource is listed only where a type states it here. */
		linkedFrom: z.array(LinkedFromSchema).min(1).optional(),
		/** How a reader creates a record of the type from its index, so an index without records offers the first one. */
		starts: StartsSchema.optional(),
		bodyPreviewChars: z.number().int().positive().max(MAX_CARD_PREVIEW_CHARS).optional(),
		cardSlots: z
			.object({ actor: z.string().min(1).optional(), scope: z.string().min(1).optional(), headline: z.string().min(1).optional() })
			.strict()
			.optional(),
	})
	.strict();
export type TIndexView = z.infer<typeof IndexViewSchema>;

/** Who a tally's own record is attributed to: the key the caller proved (`ACTOR_BY_CALLER`), or the actor a stepper's resolver of
 *  that name resolves from the caller (`IStepperConcerns.actorResolvers`). */
export const ACTOR_BY_CALLER = "caller";

/** The statement that a tally with a groupBy takes its group's value when it acts, so it names no actValue. */
export const ACT_VALUE_WITH_GROUP_BY = "a tally with groupBy sends its group's value when it acts, so it can't also have actValue";

/** The statement that a tally with an actor edge names no actorBy, which the caller or a resolver supplies. */
export const ACTOR_EDGE_NEEDS_ACTOR_BY = `a tally with actorEdgeRel also needs actorBy: "${ACTOR_BY_CALLER}", or the name of a resolver that a stepper registers`;

/** The statement that a tally with an actorBy names no actor edge, which says whose records the actor is. */
export const ACTOR_BY_NEEDS_ACTOR_EDGE = "a tally with actorBy also needs actorEdgeRel, the edge to its records' actor";

// C-DECISION: an undo is a link of the counted record and not of the record the card shows, so a record offers calls on itself alone, and a count, the
// record's own card and a passage's chip follow one link.
/**
 * The records of type `fromLabel` whose `edgeRel` edges reach a record, which a card counts: grouped where `groupBy` names a property
 * of `fromLabel`, by its values, or a functional edge of it, by the id of the record the edge reaches, each group up to
 * `MAX_TALLY_BUCKETS`. Where `actorEdgeRel` names the edge that attributes a record to its actor, the tally states the caller's own
 * record, by the actor `actorBy` resolves from the verified caller. `actLink` names the type's link that adds the caller's record, whose
 * open input takes `actValue`, or the group's value where the tally groups. `undoLink` names the link of `fromLabel`'s type that removes
 * the caller's record, which that record offers as it offers its other calls. `assertTallies` holds each link to the type that offers it.
 */
export const IncomingTallySchema = /* @__PURE__ */ z
	.object({
		id: z.string().min(1),
		fromLabel: z.string().min(1),
		edgeRel: z.string().min(1),
		// U-DECISION: a tally groups by a property or by a functional edge's target, so a Tagging groups by its concept (`hasBody`),
		// which the store holds as an edge.
		groupBy: z.string().min(1).optional(),
		actorEdgeRel: z.string().min(1).optional(),
		actorBy: z.string().min(1).optional(),
		label: z.string().min(1),
		glyph: z.string().min(1).max(4).optional(),
		actLink: z.string().min(1).optional(),
		/** The value the act link's open input takes, as a like's kind, where the act takes one; a grouped tally's act takes its group's value. */
		actValue: z.string().min(1).optional(),
		undoLink: z.string().min(1).optional(),
	})
	.strict()
	.refine((tally) => tally.actorEdgeRel === undefined || tally.actorBy !== undefined, { message: ACTOR_EDGE_NEEDS_ACTOR_BY, path: ["actorBy"] })
	.refine((tally) => tally.actorBy === undefined || tally.actorEdgeRel !== undefined, { message: ACTOR_BY_NEEDS_ACTOR_EDGE, path: ["actorEdgeRel"] })
	.refine((tally) => tally.actValue === undefined || tally.groupBy === undefined, { message: ACT_VALUE_WITH_GROUP_BY, path: ["actValue"] });
export type TIncomingTally = z.infer<typeof IncomingTallySchema>;

/** The types whose records a write beside a call changes what the call's results read back (`changedBy`). A client that shows those
 *  results reads them again where actuality's stream reports a write of a record of one of the types. Absent means only the call's own
 *  step changes them. */
const ChangedBySchema = z.array(z.string().min(1)).readonly().optional();

/** How a page runs a call a record offers: at once on a press (`direct`), with one field it fills in place (`inline`), or through the
 *  step's form (`form`). A read whose inputs the record fills runs at once without stating it. */
export const CALL_INVOKE = { direct: "direct", inline: "inline", form: "form" } as const;
export const CallInvokeSchema = z.enum([CALL_INVOKE.direct, CALL_INVOKE.inline, CALL_INVOKE.form]);
export type TCallInvoke = z.infer<typeof CallInvokeSchema>;

/** What an offered call states beside its step: which records offer it, how a page runs it, and whether a record's card shows it first. */
const OfferFields = {
	/** The field a record holds where it offers the call, such as the digest of the bytes a call sends, and the field a record holds where it no longer offers
	 *  it, such as the time a claim was recalled. Every record offers a call that names neither. */
	holding: z.string().min(1).optional(),
	lacking: z.string().min(1).optional(),
	invoke: CallInvokeSchema.optional(),
	primary: z.literal(true).optional(),
};

/** The parameters a call states with fixed values beside the ones the record fills, such as the type a typed delete takes. */
// U-DECISION: a call fixes a parameter the record doesn't hold, so the typed delete a Like offers states the Like's type, and the Like fills
// the id.
const FixedValuesSchema = z.record(z.string(), z.string()).readonly().optional();

/** The placeholders of a waypoint's outcome that take the record's type and its id, where the outcome names the record that offers the call. */
const WaypointRecordSchema = z.object({ label: z.string().min(1).optional(), id: z.string().min(1).optional() }).strict();

/** The placeholders of a waypoint's call that take a record, and those the record, the records it reaches and a reader's selection fill. */
type TWaypointRecord = { label?: string; id?: string };
type TFilledPlaceholders = { record?: TWaypointRecord; reached?: Readonly<Record<string, TWaypointRecord>>; selection?: string };

/** Returns the placeholders of a waypoint's call that the record, the records it reaches and a reader's selection fill. */
const filledPlaceholders = ({ record, reached, selection }: TFilledPlaceholders): string[] =>
	[...[record, ...Object.values(reached === undefined ? {} : reached)].flatMap((named) => [named?.label, named?.id]), selection].filter(
		(name): name is string => name !== undefined,
	);

/** The refusal of a waypoint's call that states the type of an input it doesn't have. */
export const inputTypeWithoutInputRefusal = (waypoint: string, inputType: string): string =>
	`the call of "${waypoint}" states that its input names a ${inputType}, and leaves no placeholder open. Remove inputType`;

/** Returns why a waypoint's call is refused: it names a placeholder its outcome doesn't, names one placeholder twice, leaves more than
 *  one placeholder open, where a page fills one input, or states the type of an input it doesn't have. */
function waypointOfferRefusals(call: TFilledPlaceholders & { waypoint: string; inputType?: string }): string[] {
	const slots = waypointPlaceholders(call.waypoint);
	const named = filledPlaceholders(call);
	const unheld = named.filter((name) => !slots.includes(name));
	const open = slots.filter((name) => !named.includes(name));
	return [
		...(unheld.length > 0 ? [`the waypoint "${call.waypoint}" doesn't name ${unheld.join(", ")}; name its placeholders ${slots.join(", ")}`] : []),
		...(new Set(named).size < named.length ? [`the call of "${call.waypoint}" names one placeholder for two of the record, its id and the selection`] : []),
		...(open.length > 1 ? [`the call of "${call.waypoint}" leaves ${open.join(", ")} open, where a page fills one input; name the others in record, reached or selection`] : []),
		...(call.inputType !== undefined && open.length === 0 ? [inputTypeWithoutInputRefusal(call.waypoint, call.inputType)] : []),
	];
}

/** A call of a library waypoint (`WAYPOINT_ENSURE_METHOD`): its outcome, the outcome's placeholders that take the record, and the placeholder
 *  that takes a passage a reader selects. The outcome's one other placeholder, where it names one, is the call's open input. */
// U-DECISION: a waypoint's call names the outcome's placeholders that take the record, rather than reading `{label}` and `{id}` by their
// names, so an outcome names its placeholders as its sentence reads.
const WaypointOfferSchema = z
	.object({
		waypoint: z.string().min(1),
		record: WaypointRecordSchema.optional(),
		/** The placeholders that take the record at the end of each of these edges, as a tagging's move names the record it tags and the concept it tags it with.
		 *  A record that doesn't state one of the edges doesn't offer the call. */
		reached: z.record(z.string(), WaypointRecordSchema).optional(),
		/** The placeholder that takes the passage a reader selects in the record's text, where the call annotates a passage of it. */
		selection: z.string().min(1).optional(),
		/** The type of the record whose id the open input takes. A page suggests the records of that type, and a reader may state an id that no record has where the waypoint creates it. */
		inputType: z.string().min(1).optional(),
		summary: z.string(),
		changedBy: ChangedBySchema,
		...OfferFields,
	})
	.strict()
	.superRefine((call, ctx) => {
		for (const message of waypointOfferRefusals(call)) ctx.addIssue({ code: "custom", message });
	});
export type TWaypointOffer = z.infer<typeof WaypointOfferSchema>;

/** A call each record of a type offers: the step's method, and the parameter that takes the record by its id or the parameters
 *  whose values the record's fields of the same names hold, what the call does, and the types whose writes change its results. */
export const OfferedCallSchema = z.union([
	z.object({ method: z.string(), param: z.string(), summary: z.string(), changedBy: ChangedBySchema, ...OfferFields }).strict(),
	z.object({ method: z.string(), params: z.array(z.string()).readonly(), values: FixedValuesSchema, summary: z.string(), changedBy: ChangedBySchema, ...OfferFields }).strict(),
	WaypointOfferSchema,
]);
export type TOfferedCall = z.infer<typeof OfferedCallSchema>;

/** Whether the offered call `call` calls a library waypoint, rather than a step by its method. */
export const isWaypointOffer = (call: TOfferedCall): call is TWaypointOffer => "waypoint" in call;

/** Returns the open input of the waypoint call `call`: the outcome's placeholder that doesn't take the record or
 *  a reader's selection, or undefined where they fill every placeholder. */
export const waypointInputOf = (call: TWaypointOffer): string | undefined => {
	const filled = filledPlaceholders(call);
	return waypointPlaceholders(call.waypoint).find((name) => !filled.includes(name));
};

/** What a stepper adds to a type another package declares (`IStepperConcerns.augment`): the type's links, its tallies, and how its
 *  index shows it. Each is merged into the type's topology as actuality registers its domains. */
export const DomainAugmentationSchema = /* @__PURE__ */ z
	.object({ links: z.record(z.string(), OfferedCallSchema).optional(), incomingTallies: z.array(IncomingTallySchema).optional(), index: IndexViewSchema.optional() })
	.strict();
export type TDomainAugmentation = z.infer<typeof DomainAugmentationSchema>;
