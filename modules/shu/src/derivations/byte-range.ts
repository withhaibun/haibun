/** The bytes of a file a request's Range header asks for (RFC 9110, section 14). */
import type { TByteRange } from "@haibun/domain-storage/ports.js";

/** A header that asks for one range of bytes: from a first byte to a last, from a first byte on, or as many bytes as it states from the end. */
const ONE_RANGE = /^bytes=(?:(\d+)-(\d*)|-(\d+))$/i;

/** Returns the bytes `header` asks for of a file of `size` bytes, or "none" where the file holds none of them. Returns undefined where the whole
 *  file is served: the header is absent, doesn't state one range of bytes, or asks for a part of an empty file. */
export function requestedRange(header: string | undefined, size: number): TByteRange | "none" | undefined {
	const asked = ONE_RANGE.exec(header ?? "");
	if (asked === null || size === 0) return undefined;
	const [, first, last, fromEnd] = asked;
	const start = first === undefined ? Math.max(0, size - Number(fromEnd)) : Number(first);
	const end = last ? Number(last) : Number.POSITIVE_INFINITY;
	if (end < start) return undefined;
	return start < size ? { start, end: Math.min(end, size - 1) } : "none";
}
