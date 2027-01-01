/**
 * Reactions to a record (reactions-and-tags.md, design 3): a Like, which Mastodon shows as a favourite, and LitePub's EmojiReact, whose
 * content states its emoji. A reaction is the ActivityStreams activity that makes it, named by its id: its actor reacts and its object is
 * the record that receives it. A reaction isn't read more widely than its object, so a confidential reaction to an unrestricted record stays on the
 * instance, and only its actor, or the instance acting as itself, removes it.
 *
 * A reaction another server sent states its activity's id in `sameAs`, which names the record, so the record keeps the id its Undo names.
 * A reaction made here is named by its object, its actor and what it states beside them, such as an EmojiReact's emoji, so an actor
 * reacts to a record once in each way, and a library waypoint writes it without naming an id.
 */
import { MAKER } from "./domain-topology.js";
import { ITSELF } from "./record-identity.js";
import * as z from "zod";
import { AS_ACTIVITY, AS_LIKE, LITEPUB_EMOJI_REACT, NAMESPACE } from "./vocabularies.js";
import { declareDomain } from "./declared-at.js";
import { ACCESS_BROADEST_FIRST } from "./access-levels.js";
import { OutsideIdentityPart, PersistedVertexSchema, RESOURCE_LABEL } from "./resource-identity.js";
import { EMOJI_REACT_LABEL, LIKE_LABEL } from "./record-labels.js";
import { LinkRelations } from "./link-relations.js";
import type { TCommonNoun, TDomainDefinition } from "./domain-definition.js";
import type { TRecordType } from "../steps/domains/quad-types.js";

/** The edges of a reaction: its actor, which reacts, and its object, the record that receives the reaction. */
export const REACTION_EDGE = { actor: LinkRelations.AS_ACTOR.rel, object: LinkRelations.AS_OBJECT.rel } as const;

export const ReactionSchema = PersistedVertexSchema.extend(OutsideIdentityPart.shape).extend({
	id: z.string().describe("The reaction's id: the activity's, which its Undo names, or the one its object, its actor and its content derive"),
	generatedAtTime: z.string(),
});
/** One emoji, as Unicode recommends it for general interchange: a single pictograph, or a sequence such as a family, a flag or a keycap. */
export const EMOJI = /^\p{RGI_Emoji}$/v;
/** A custom emoji, as another server names it by its shortcode, such as `:blobcat:`. */
const SHORTCODE = /^:[A-Za-z0-9_+-]{1,64}:$/;
/** The emoji of an EmojiReact: one emoji, or a custom emoji's shortcode. Any other text is refused, so a count of reactions shows emoji
 *  alone. */
export const EmojiSchema = z.string().refine((content) => EMOJI.test(content) || SHORTCODE.test(content), "an EmojiReact states one emoji, or a custom emoji's :shortcode:");
/** An EmojiReact, whose content states its emoji. */
export const EmojiReactSchema = ReactionSchema.extend({ content: EmojiSchema.describe("The emoji the reaction states") });

/** The type of the reaction `label`, which a surface calls `noun`, whose activity's type is `type` and whose properties `properties`
 *  adds to its id and its time and to the key that names a reaction made here. */
const reactionDomain = (label: string, noun: TCommonNoun, type: string, schema: z.ZodType, properties: Record<string, string>, description: string): TDomainDefinition =>
	declareDomain({
		noun,
		selectors: [`${label.toLowerCase()}-reaction`],
		schema,
		description,
		topology: {
			persistedAs: label,
			// An EmojiReact is titled by its emoji, and a Like, which states no text, by the record it likes.
			displayLabel: "content" in properties ? "content" : REACTION_EDGE.object,
			// LitePub's vocabulary names EmojiReact, so each reaction's served @context binds it.
			namespaces: { litepub: NAMESPACE.litepub },
			type,
			// ActivityStreams states a Like an activity, and LitePub doesn't publish the axioms of its vocabulary, so the declaration states it.
			subClassOf: AS_ACTIVITY,
			id: "id",
			accessLevel: ACCESS_BROADEST_FIRST,
			properties: { id: LinkRelations.IDENTIFIER.rel, generatedAtTime: LinkRelations.GENERATED_AT_TIME.rel, sameAs: LinkRelations.SAME_AS.rel, ...properties },
			identity: [{ named: LinkRelations.SAME_AS.rel, by: ITSELF }, { key: [REACTION_EDGE.object, REACTION_EDGE.actor, ...Object.keys(properties)] }],
			edges: {
				// The actor: a principal, or another server's actor, whose record the store may not hold, and who alone removes the reaction.
				[REACTION_EDGE.actor]: { rel: LinkRelations.AS_ACTOR.rel, range: RESOURCE_LABEL, reference: true, functional: true, maker: MAKER.writer, removedByMaker: true },
				// The record reacted to, which bounds the reaction's level.
				[REACTION_EDGE.object]: { rel: LinkRelations.AS_OBJECT.rel, range: RESOURCE_LABEL, functional: true, boundsLevel: true },
			},
		},
	});

export const likeDomainDefinition = reactionDomain(
	LIKE_LABEL,
	{ singular: "like", plural: "likes" },
	AS_LIKE,
	ReactionSchema,
	{},
	"A Like: an actor likes a record, which Mastodon shows as a favourite.",
);
export const emojiReactDomainDefinition = reactionDomain(
	EMOJI_REACT_LABEL,
	{ singular: "emoji reaction", plural: "emoji reactions" },
	LITEPUB_EMOJI_REACT,
	EmojiReactSchema,
	{ content: LinkRelations.CONTENT.rel },
	"An EmojiReact: an actor reacts to a record with the emoji its content states, as Pleroma and Misskey send it.",
);

/** A Like as a store reads it. */
export const LikeRecord = { label: LIKE_LABEL, schema: ReactionSchema } satisfies TRecordType<z.ZodType>;
/** An EmojiReact as a store reads it. */
export const EmojiReactRecord = { label: EMOJI_REACT_LABEL, schema: EmojiReactSchema } satisfies TRecordType<z.ZodType>;
