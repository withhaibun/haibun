/**
 * The schemas of core's primitive domains: a string, a number, a date, a length of time, a step's place and the value of each modifier. core's domain
 * registration parses each value with them, and the DomainTypes entries of those domains state their output types.
 */
import * as z from "zod";
import { DURATION_TERM } from "./domains.js";
import { extractSeqPathPrefix, parseSeqPath } from "../actuality/domains/seq-path.js";

/** A string literal, or any value as its text. */
export const StringSchema = z.coerce.string({ error: "value is required" });
/** A finite number, or text that reads as one. */
export const NumberSchema = z.coerce.number({ error: "invalid number" }).refine((value) => Number.isFinite(value), "invalid number");
/** A Date, from an ISO timestamp, epoch milliseconds or a Date. */
export const DateSchema = z.coerce.date({ error: "invalid date" });
/** The most characters a reason holds, so a record, a refusal and a view each hold a reason whole. */
export const REASON_MAX_LENGTH = 500;
/** A character a reason doesn't hold: a control character, which ends a line or isn't text a reader sees; a character that reorders the text a reader
 *  sees; and a double quote, which ends a quoted value of a line, so no reason states words a line reads after it. */
const REFUSED_IN_REASON = /[\p{Cc}\p{Bidi_Control}"]/u;
/** Why an action is taken: one line of text that isn't blank, of at most `REASON_MAX_LENGTH` characters, each a character a reader sees in the order it is stored. */
export const ReasonSchema = z
	.string()
	.max(REASON_MAX_LENGTH, `a reason holds at most ${REASON_MAX_LENGTH} characters`)
	.refine(
		(text) => text.trim() !== "" && !REFUSED_IN_REASON.test(text),
		"a reason is one line of text that isn't blank, without a control character, a character that reorders text or a double quote",
	);
/** A time as a record or a line states it: an ISO 8601 date and time with its offset. */
export const TimeSchema = z.iso.datetime({ offset: true });
/** When what an action grants ends: an ISO 8601 date and time with its offset, the form a stored delegation's `expires` has. A date
 *  alone, a time without an offset and a length of time are each refused. */
export const ExpirySchema = z.iso.datetime({ offset: true, error: "an expiry is an ISO 8601 date and time with its offset, such as 2027-01-01T00:00:00Z" });
/** The media type a result is written in, as IANA registers one: a type and a subtype, without a parameter or a wildcard. */
export const ResultFormatSchema = z.string().regex(/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i, "a result's format is a media type, such as text/turtle");
/** The digest of a text, as `contentHash` writes it: a SHA-256 in base64url without padding. */
export const TextDigestSchema = z.string().regex(/^[\w-]{43}$/, "a text's digest is its SHA-256 in base64url, 43 characters without padding, as a read of the text states it");
/** The origin of an instance, as `URL.origin` writes it: a scheme and a host, a port only where it isn't the scheme's own, and no path. */
export const InstanceAddressSchema = z
	.string()
	.refine((value) => URL.canParse(value) && new URL(value).origin === value, "an instance's address is its origin, such as https://a.example or http://localhost:8123");
/** The refusal of text that isn't a length of time, which says the forms it takes. */
/** The message for a length of time longer than the one a call takes: a longer span is a retention window, which a duration doesn't state. */
export const LONGEST_DURATION_REFUSAL = "a length of time for one call can be at most 5 minutes. A longer span is a retention window, not a duration";

export const notLengthOfTimeRefusal = (value: string): string => `${JSON.stringify(value)} isn't a length of time: give seconds or milliseconds, such as 2s or 30 ms`;

/** The refusal of text that isn't a step's path, which says the form it takes. */
export const notStepPathRefusal = (value: string): string => `${JSON.stringify(value)} isn't a step's path. Write a step's path as integers joined by dots, such as 0.1.5.3`;

/** Reads a length of time in milliseconds from seconds or milliseconds, such as `2s` or `30 ms`, or from a number of milliseconds. */
export const DurationSchema = z.preprocess(
	(value, ctx) => {
		if (typeof value !== "string") return value;
		const match = DURATION_TERM.exec(value.trim());
		if (!match) ctx.addIssue({ code: "custom", message: notLengthOfTimeRefusal(value) });
		return match ? Number(match[1]) * (match[2] === "s" ? 1000 : 1) : value;
	},
	z.number().nonnegative().max(300_000, { message: LONGEST_DURATION_REFUSAL }),
);

/** Reads a step's place from its dot-joined sequence path, or from an id that begins with one. */
export const StepPathSchema = z.preprocess((value, ctx) => {
	if (typeof value !== "string") return value;
	const prefix = extractSeqPathPrefix(value);
	const path = prefix === null ? null : parseSeqPath(prefix);
	if (path === null) ctx.addIssue({ code: "custom", message: notStepPathRefusal(value) });
	return path ?? value;
}, z.array(z.number().int()).min(1));

/** The refusal of text that is neither a step's path nor a time, which says the form each takes. */
export const notAsOfRefusal = (value: string): string =>
	`${JSON.stringify(value)} is neither a step's path nor a time. Write a step's path as integers joined by dots, such as 0.1.5.3, or a time as an ISO 8601 date and time with its offset, such as 2027-01-01T00:00:00Z`;
/** What `as of` states: the step of actuality its reads read at, by its path, or the time its statement is verified at, with its offset. */
export const AsOfSchema = z.preprocess(
	(value, ctx) => {
		if (typeof value !== "string" || TimeSchema.safeParse(value).success) return value;
		const path = StepPathSchema.safeParse(value);
		if (!path.success) ctx.addIssue({ code: "custom", message: notAsOfRefusal(value) });
		return path.success ? path.data : value;
	},
	z.union([TimeSchema, z.array(z.number().int()).min(1)]),
);
export type TAsOf = z.output<typeof AsOfSchema>;
