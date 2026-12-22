/** The choice of the format a response is written in, from the request's `Accept` (RFC 9110 §12.5.1), which each route that serves a
 *  resource in several formats makes. */
import { parseAccept } from "hono/utils/accept";

/** The range of a request that doesn't state what it accepts, which accepts every media type. */
const ANY_TYPE = { type: "*/*", params: {}, q: 1 };

/** How specifically `range` names `mediaType`: 2 as the type itself, 1 as its family, 0 as any type, and undefined where it doesn't. */
function specificity(range: string, mediaType: string): number | undefined {
	const stated = range.toLowerCase();
	if (stated === mediaType) return 2;
	if (stated === `${mediaType.slice(0, mediaType.indexOf("/"))}/*`) return 1;
	return stated === ANY_TYPE.type ? 0 : undefined;
}

/** Returns the one of `formats` the request prefers, or undefined where it accepts none. The most specific range that names a format gives
 *  the format its quality, and a quality of 0 refuses it. Of the formats of the highest quality, the one a range names most specifically is
 *  preferred, and then the first of `formats`. */
export function negotiated<T extends { readonly mediaType: string }>(accept: string | undefined, formats: readonly T[]): T | undefined {
	const stated = accept === undefined ? [] : parseAccept(accept);
	const ranges = stated.length === 0 ? [ANY_TYPE] : stated;
	const accepted = formats.flatMap((format) => {
		const naming = ranges.flatMap(({ type, q }) => {
			const named = specificity(type, format.mediaType);
			return named === undefined ? [] : [{ named, q }];
		});
		const [closest] = naming.sort((one, other) => other.named - one.named);
		return closest === undefined || closest.q <= 0 ? [] : [{ format, ...closest }];
	});
	return accepted.sort((one, other) => other.q - one.q || other.named - one.named)[0]?.format;
}
