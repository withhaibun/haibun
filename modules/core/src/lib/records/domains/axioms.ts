/**
 * The axioms of what a graph shows, in DL notation: one frame for each class, each property and each individual. A
 * frame states its Manchester syntax (W3C Note), which a source pane shows as text, and its axioms in DL notation, with the
 * statement behind it, the record that asserted it, and the nodes and edges of the graph it states.
 */
import * as z from "zod";
import { IndividualAddressSchema } from "../../domains/typed-links.js";
import { DeclarationOriginSchema, originSaid } from "../../domains/declared-at.js";
import { IndividualWithEdgesSchema } from "../../steps/domains/quad-types.js";

/** The symbols of DL notation the axioms and a claim's witness write, which a graph's labels draw: subsumption and its failure,
 *  the existential and universal restrictions, union, intersection, the top class, membership and its failure, and entailment. */
export const DL_SYMBOL = {
	subsumedBy: "⊑",
	notSubsumedBy: "⋢",
	some: "∃",
	all: "∀",
	union: "⊔",
	intersection: "⊓",
	top: "⊤",
	member: "∈",
	notMember: "∉",
	entails: "⊨",
	bottom: "⊥",
} as const;

/** What a claim of subsumption the records don't prove names as its witness: the subsumption in DL notation, the narrower and
 *  the wider class expression as the claim writes them, and the records the narrower holds and the wider doesn't. */
export const ClaimWitnessSchema = z.object({ subsumption: z.string(), sub: z.string(), sup: z.string(), members: z.array(IndividualAddressSchema) }).strict();
export type TClaimWitness = z.infer<typeof ClaimWitnessSchema>;
/** What states two classes disjoint: a vocabulary's axiom, by the vocabulary's title and version, or a type's declaration, by its origin. */
export const STATED_BY = { vocabulary: "vocabulary", declaration: "declaration" } as const;
export const StatedBySchema = z.discriminatedUnion("by", [
	z.object({ by: z.literal(STATED_BY.vocabulary), title: z.string().min(1), version: z.string().min(1) }).strict(),
	z.object({ by: z.literal(STATED_BY.declaration), origin: DeclarationOriginSchema }).strict(),
]);
export type TStatedBy = z.infer<typeof StatedBySchema>;
/** Returns what states a disjointness as text: the vocabulary's title and version, or where the declaration was made. */
export const statedBySaid = (statedBy: TStatedBy): string =>
	statedBy.by === STATED_BY.vocabulary ? `${statedBy.title} ${statedBy.version}` : `declared in ${originSaid(statedBy.origin)}`;
/** What a claim K contradicts names as its witness: the individual entailed a member of two classes, the two classes, and what
 *  states them disjoint. */
export const DisjointnessWitnessSchema = z.object({ individual: IndividualAddressSchema, disjoint: z.tuple([z.string(), z.string()]), statedBy: StatedBySchema }).strict();
export type TDisjointnessWitness = z.infer<typeof DisjointnessWitnessSchema>;

/** The kinds of frame, as Manchester syntax names them. */
export const FRAME_KIND = { class: "Class", property: "ObjectProperty", individual: "Individual" } as const;
const AssertedBySchema = z.object({ persistedAs: z.string(), id: z.string() }).strict();
const FrameSchema = z
	.object({
		/** The frame's kind and the term it describes, which names its line. */
		name: z.string(),
		kind: z.enum(FRAME_KIND),
		manchester: z.string(),
		dl: z.string(),
		statement: z.string(),
		assertedBy: AssertedBySchema.optional(),
		/** The fact an individual's frame states of a record, where it states a value of the record's: the record and the value, which
		 *  a passage of the record's source can quote. */
		fact: z.object({ of: AssertedBySchema, value: z.string() }).strict().optional(),
		/** The classes the ontology entails of the frame's term beside what its frame asserts: an individual's types beside the one its
		 *  record asserts, its type's superclasses, and a class's transitive superclasses. */
		entailed: z.array(z.string()).optional(),
		nodes: z.array(z.string()),
		edges: z.array(z.object({ from: z.string(), label: z.string(), to: z.string() }).strict()),
	})
	.strict();
export type TFrame = z.infer<typeof FrameSchema>;
/** A graph's axioms: their Manchester text, the count of its frames of each kind, and its frames. */
export const GraphAxiomsSchema = z
	.object({
		text: z.string(),
		summary: z.object({ classes: z.number().int(), properties: z.number().int(), individuals: z.number().int() }).strict(),
		frames: z.array(FrameSchema),
	})
	.strict();
export type TGraphAxioms = z.infer<typeof GraphAxiomsSchema>;
/** The logic view: the view of a graph's frames and axioms, which explains a record and evaluates a claim, and which each domain
 *  whose products hold axioms names as its component. */
export const LOGIC_VIEW_COMPONENT = "shu-graph-source";
/** The domain of the logic view's frames and axioms, which the step that returns them declares. */
export const DOMAIN_LOGIC_VIEW = "logic-view";

/** The frame that states a Class or Property record itself, as a graph's axioms state it: its axioms in DL notation, one to a
 *  line, and its Manchester syntax. */
export const RecordFrameSchema = z.object({ lines: z.array(z.string()), manchester: z.string() }).strict();
export type TRecordFrame = z.infer<typeof RecordFrameSchema>;

/** An individual as a site reads it: the record, the edges either way, how many edges point at it, and the frame of a Class or
 *  Property record. */
export const FramedIndividualSchema = IndividualWithEdgesSchema.extend({ frame: RecordFrameSchema.optional() });
