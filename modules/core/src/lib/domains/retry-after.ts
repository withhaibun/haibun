/** When a response states that a later request may pass: its Retry-After header (RFC 9110, section 10.2.3). */

/** The name of the header. */
export const RETRY_AFTER = "retry-after";

/** A Retry-After that states a count of seconds. */
const DELAY_SECONDS = /^\d+$/;

/** The time `header`, a response's Retry-After, states after `now`: a count of seconds after `now`, or an HTTP date. Undefined where
 *  the response doesn't state the header, or states another value or a time past the latest a Date holds. */
export function retryAfter(header: string | null, now: Date): Date | undefined {
	if (header === null) return undefined;
	const stated = header.trim();
	const at = new Date(DELAY_SECONDS.test(stated) ? now.getTime() + Number(stated) * 1000 : Date.parse(stated));
	return Number.isNaN(at.getTime()) ? undefined : at;
}
