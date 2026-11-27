/**
 * The post timeline as its view reads it: the reply tree of its posts, the tallies each post shows, the links its controls follow, a page
 * of older posts appended to the posts shown, and the timeline as linked data for a conversation's context.
 */
import type { TTurnContext } from "@haibun/core/lib/conversation/domains/conversation.js";
import type { TLinkedData } from "@haibun/core/lib/domains/hypermedia.js";
import { AS_ORDERED_COLLECTION } from "@haibun/core/lib/domains/vocabularies.js";
import type { AccessLevel } from "@haibun/core/lib/domains/resources.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/typed-links.js";
import { STANDING_TALLIES, type TPostTally, type TPostTimeline, type TPostTimelineControls, type TPostTimelineEntry } from "../../domains/post-timeline.js";
import { acts, reads, type TLink } from "../domains/links.js";
import { replyTree, type TReplyBranch } from "./reply-tree.js";

/** The fewest posts a read of the first page reads. A timeline opened with fewer posts reads this many, so a post a reader adds
 *  keeps the oldest post shown. */
export const FIRST_PAGE_AT_LEAST = 20;

/** The controls of a timeline, and the count of posts each read of a page reads. */
export type TTimelineReading = { controls: TPostTimelineControls; count: number };

/** Returns how a timeline opened as `timeline` reads its pages: by its controls, with at least {@link FIRST_PAGE_AT_LEAST} posts a page. */
export const readingOf = (timeline: TPostTimeline): TTimelineReading => ({ controls: timeline.controls, count: Math.max(timeline.entries.length, FIRST_PAGE_AT_LEAST) });

/** Returns the posts of a timeline as a reply tree: a post under the post it replies to, where that post is on the page. */
export const timelineTree = (entries: readonly TPostTimelineEntry[]): TReplyBranch<TPostTimelineEntry>[] =>
	replyTree(
		entries,
		(entry) => entry.id,
		(entry) => entry.inReplyTo,
	);

/** Returns the posts of a timeline flat, each a branch without replies, in the order of the page. */
export const timelineFlat = (entries: readonly TPostTimelineEntry[]): TReplyBranch<TPostTimelineEntry>[] => entries.map((item) => ({ item, replies: [] }));

/** Returns the tallies a post shows: each standing tally, as the post holds it or at zero, then the post's other tallies. */
export function shownTallies(tallies: readonly TPostTally[]): TPostTally[] {
	const standing = STANDING_TALLIES.map(({ kind, label }) => {
		const held = tallies.find((tally) => tally.kind === kind);
		return held === undefined ? { kind, label, count: 0 } : held;
	});
	return [...standing, ...tallies.filter((tally) => !STANDING_TALLIES.some(({ kind }) => kind === tally.kind))];
}

/** The header of a post as its view shows it: the post's record, its author's record where the application holds one, its group's
 *  record where the post is in a group, and its access level. */
export type TPostHeader = {
	post: TIndividualAddress;
	author: TIndividualAddress | undefined;
	group: { address: TIndividualAddress; name: string } | undefined;
	level: AccessLevel;
};

/** Returns the header of `entry`, each record named by the type the timeline states for it. */
export const postHeaderOf = ({ id, persistedAs, author, group, accessLevel }: TPostTimelineEntry): TPostHeader => ({
	post: { persistedAs, id },
	author: author.persistedAs === undefined ? undefined : { persistedAs: author.persistedAs, id: author.id },
	group: group === undefined ? undefined : { address: { persistedAs: group.persistedAs, id: group.id }, name: group.name },
	level: accessLevel,
});

/** Returns the link that reads a page of the timeline: the first page, or the page before `before`. */
export const pageLink = ({ controls, count }: TTimelineReading, before: string | undefined): TLink => reads(controls.read, before === undefined ? { count } : { count, before });

/** Returns the link a press of a tally follows: the undo of the reader's own reaction where the tally names it, and a reaction of the
 *  tally's kind to the post where it doesn't. */
export const tallyLink = (controls: TPostTimelineControls, entry: TPostTimelineEntry, tally: Pick<TPostTally, "kind" | "mine">): TLink =>
	tally.mine === undefined ? acts(controls.react, { note: entry.id, kind: tally.kind }) : acts(controls.undo, { reaction: tally.mine });

/** Returns the link a reply to `entry` follows: `prompt`, sent where the post's reply target names, in reply to the post. */
export function replyLink(controls: TPostTimelineControls, entry: TPostTimelineEntry, prompt: string): TLink {
	if (entry.replyTo === undefined) throw new Error(`the post ${entry.id} doesn't name where a reply to it is sent`);
	// A turn that replies names the session it replies in, and the post's thread is that session, as the post step's own tests name it.
	const context: TTurnContext = { patterns: [], viewLd: [], session: entry.id, inReplyTo: entry.id };
	return acts(controls.reply, { prompt, target: entry.replyTo.target, accessLevel: entry.replyTo.accessLevel, context });
}

/** Returns the timeline `shown` with the posts of the older page `older` after its own, and the cursor and controls of `older`. A post
 *  of both pages is shown once. */
export function olderAppended(shown: TPostTimeline, older: TPostTimeline): TPostTimeline {
	const ids = new Set(shown.entries.map((entry) => entry.id));
	return { ...older, entries: [...shown.entries, ...older.entries.filter((entry) => !ids.has(entry.id))] };
}

/** Returns the timeline as an ordered collection of its posts, newest first, each with its author, its text and its parent post. */
export function timelineCollection(entries: readonly TPostTimelineEntry[]): TLinkedData {
	const items = entries.map(({ id, author, published, text, inReplyTo }) => ({
		"@id": id,
		attributedTo: author.id,
		published,
		content: text,
		...(inReplyTo === undefined ? {} : { inReplyTo }),
	}));
	return { "@id": "view:post-timeline", "@type": AS_ORDERED_COLLECTION, name: `a timeline of ${items.length} posts`, totalItems: items.length, orderedItems: items };
}
