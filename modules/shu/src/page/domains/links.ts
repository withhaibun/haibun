/**
 * A link a page follows: a step's method, its parameters, a summary, and whether the call reads actuality or acts in it.
 * Actuality doesn't record a read, and records what an act does. Actuality holds a link's `asks` to the step's own
 * declaration, and refuses a read of a step that doesn't declare itself one. `asks` is required, so a link is made only
 * through `reads` or `acts`, and a page can't read through a step whose call actuality records.
 */
import type { TStreamChunk } from "@haibun/core/lib/step-stream-context.js";
import { AccessQuery, type AccessQueryLevel, type Visibility, visibilityOf } from "@haibun/core/lib/domains/resources.js";

/** Whether a call reads actuality or acts in it. */
type TAsks = "read" | "act";

/** A link to a step: `method` is the full `Stepper-methodName` actuality dispatches, and actuality refuses a method it
 *  doesn't declare. `askedIn` names the question of a turn whose author is the caller, where its call replies to that question, so
 *  the step's record replies to it. `readingAt` states a level narrower than every level the caller reads, which bounds the call's reads. */
export type TLink = { method: string; params?: Record<string, unknown>; summary?: string; asks: TAsks; askedIn?: string; readingAt?: Visibility };

/** Returns a link that reads actuality. Actuality returns the step's products and doesn't record the read. */
export const reads = (method: string, params?: Record<string, unknown>, summary?: string): TLink => ({ method, params, summary, asks: "read" });

/** Returns `link` read at `level`, which its call's envelope states, or `link` itself where the level is every level its reader reads.
 *  Actuality bounds the call's reads to the narrower of that level and the level its caller holds. */
export const atLevel = (link: TLink, level: AccessQueryLevel): TLink => (level === AccessQuery.all ? link : { ...link, readingAt: visibilityOf(level) });

/** Returns a link that acts in actuality. Actuality records what the step does. */
export const acts = (method: string, params?: Record<string, unknown>, summary?: string): TLink => ({ method, params, summary, asks: "act" });

/** Returns a link that acts in actuality as a reply to the question `askedIn`, which the caller wrote, as a reader runs a call its
 *  turn was refused. Actuality records the step as a reply to that question, and doesn't run the call in the turn. */
export const actsInReplyTo = (method: string, params: Record<string, unknown>, askedIn: string): TLink => ({ ...acts(method, params), askedIn });

/** One chunk of a streamed call, as core's emitter writes it. */
export type { TStreamChunk };
