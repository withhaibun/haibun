/**
 * A post timeline: the posts a reader reads, newest first, each with its author, its time, its text, the post it replies to, the group it
 * is posted in, and its tallies, such as the reactions a federation counts. A page of posts names the time the next page starts before.
 *
 * The timeline is generic: an application fills it from its own records, and names the steps a reader calls to reply, to react and to
 * undo a reaction, as the controls of the timeline. A post's tally names its own reaction where the reader made one, so the reader undoes
 * it from the post.
 */
import { z } from "zod";
import { AccessLevelSchema } from "@haibun/core/lib/domains/resources.js";

/** The author of a post: its id, the name a reader reads, the origin that serves it, and the record type a reader opens the author by,
 *  where the store holds the author's record. */
export const PostAuthorSchema = z.object({ id: z.string().min(1), name: z.string().min(1), origin: z.string().min(1), persistedAs: z.string().min(1).optional() });

/** A tally of a post: the kind a step reacts with, the text a reader reads, how many the post holds, and the id of the reader's own reaction
 *  of that kind, where the reader made one. */
export const PostTallySchema = z.object({ kind: z.string().min(1), label: z.string().min(1), count: z.number().int().nonnegative(), mine: z.string().min(1).optional() });
export type TPostTally = z.infer<typeof PostTallySchema>;

/** The reactions each post offers, by the kind a step reacts with: a Like, and an Announce, which Mastodon shows as a boost. A timeline shows
 *  each, at a count of zero where a post doesn't hold one. */
export const STANDING_TALLIES = [
	{ kind: "like", label: "Like" },
	{ kind: "announce", label: "Boost" },
] as const satisfies readonly Pick<TPostTally, "kind" | "label">[];

/** Where a reply to a post is sent: the actor the reply addresses, and the access level of the reply. */
export const PostReplyTargetSchema = z.object({ target: z.string().min(1), accessLevel: AccessLevelSchema });

/** One post of a timeline. */
export const PostTimelineEntrySchema = z.object({
	id: z.string().min(1),
	/** The record type of the post, which opens its record. */
	persistedAs: z.string().min(1),
	author: PostAuthorSchema,
	published: z.string().min(1),
	/** When the post was edited, where it was. */
	updated: z.string().min(1).optional(),
	text: z.string(),
	accessLevel: AccessLevelSchema,
	/** The post it replies to, by its id, where it replies to one. */
	inReplyTo: z.string().min(1).optional(),
	/** The group the post is posted in, where it is posted in one. */
	group: z.object({ id: z.string().min(1), name: z.string().min(1), persistedAs: z.string().min(1) }).optional(),
	/** How many posts reply to it. */
	replies: z.number().int().nonnegative(),
	tallies: z.array(PostTallySchema),
	/** Where a reply to the post is sent, where a reader replies to it. */
	replyTo: PostReplyTargetSchema.optional(),
});
export type TPostTimelineEntry = z.infer<typeof PostTimelineEntrySchema>;

/** The steps a reader calls from a timeline, by their methods: the read of a page, which takes `count` and `before`; a reply, which takes
 *  `prompt`, `target`, `accessLevel` and `context`; a reaction, which takes `note` and `kind`; and the undo of a reaction, which takes
 *  `reaction`. */
export const PostTimelineControlsSchema = z.object({ read: z.string().min(1), reply: z.string().min(1), react: z.string().min(1), undo: z.string().min(1) });
export type TPostTimelineControls = z.infer<typeof PostTimelineControlsSchema>;

/** A page of a timeline: its posts, newest first, the time the next page starts before where the timeline holds older posts, and its
 *  controls. */
export const PostTimelineSchema = z.object({ entries: z.array(PostTimelineEntrySchema), before: z.string().min(1).optional(), controls: PostTimelineControlsSchema });
export type TPostTimeline = z.infer<typeof PostTimelineSchema>;

/** The domain of a page of a timeline, which a step returns and the timeline view renders. */
export const DOMAIN_POST_TIMELINE = "post-timeline";
