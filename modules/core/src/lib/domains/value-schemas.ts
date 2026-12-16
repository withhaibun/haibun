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
/** Why an action is taken: one line of text that isn't empty. */
export const ReasonSchema = z.string().regex(/^[^\r\n]*\S[^\r\n]*$/, "a reason is one line of text, and isn't empty");
/** When what an action grants ends: an ISO 8601 date and time with its offset, the form a stored delegation's `expires` has. A date
 *  alone, a time without an offset and a length of time are each refused. */
export const ExpirySchema = z.iso.datetime({ offset: true, error: "an expiry is an ISO 8601 date and time with its offset, such as 2027-01-01T00:00:00Z" });
/** The media type a result is written in, as IANA registers one: a type and a subtype, without a parameter or a wildcard. */
export const ResultFormatSchema = z.string().regex(/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i, "a result's format is a media type, such as text/turtle");
/** The origin of an instance, as `URL.origin` writes it: a scheme and a host, a port only where it isn't the scheme's own, and no path. */
export const InstanceAddressSchema = z
	.string()
	.refine((value) => URL.canParse(value) && new URL(value).origin === value, "an instance's address is its origin, such as https://a.example or http://localhost:8123");
/** Reads a length of time in milliseconds from seconds or milliseconds, such as `2s` or `30 ms`, or from a number of milliseconds. */
export const DurationSchema = z.preprocess(
	(value, ctx) => {
		if (typeof value !== "string") return value;
		const match = DURATION_TERM.exec(value.trim());
		if (!match) ctx.addIssue({ code: "custom", message: `${JSON.stringify(value)} isn't a length of time: give seconds or milliseconds, such as 2s or 30 ms` });
		return match ? Number(match[1]) * (match[2] === "s" ? 1000 : 1) : value;
	},
	z.number().nonnegative().max(300_000, { message: "a length of time for one call reaches at most 5 minutes; a longer span is held as a retention window, not a duration" }),
);

/** Reads a step's place from its dot-joined sequence path, or from an id that begins with one. */
export const StepPathSchema = z.preprocess((value, ctx) => {
	if (typeof value !== "string") return value;
	const prefix = extractSeqPathPrefix(value);
	const path = prefix === null ? null : parseSeqPath(prefix);
	if (path === null) ctx.addIssue({ code: "custom", message: `${JSON.stringify(value)} doesn't name a step: a step's place is dot-joined integers, such as 0.1.5.3` });
	return path ?? value;
}, z.array(z.number().int()).min(1));
