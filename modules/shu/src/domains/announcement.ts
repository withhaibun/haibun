/**
 * What the page announces to a reader who doesn't watch where it changed (review A5): a text, politely after what the reader hears
 * now, or at once for a refusal. One live region of each politeness speaks the page's announcements.
 */
import * as z from "zod";

/** How an announcement interrupts the reader: after what they hear now, or at once. */
export const POLITENESS = { polite: "polite", assertive: "assertive" } as const;
export const PolitenessSchema = z.enum([POLITENESS.polite, POLITENESS.assertive]);
export type TPoliteness = z.infer<typeof PolitenessSchema>;

/** The role a live region of each politeness states. */
export const LIVE_ROLE: Readonly<Record<TPoliteness, string>> = { polite: "status", assertive: "alert" };

export const AnnouncementSchema = z.object({ text: z.string().min(1), politeness: PolitenessSchema }).strict();
export type TAnnouncement = z.infer<typeof AnnouncementSchema>;
