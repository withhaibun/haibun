/**
 * A port a setting states relative to the web server's own port: `self`, or `self+<offset>`. A setting that names a port this way follows
 * a port that a run passes, such as `HAIBUN_O_WEBSERVERSTEPPER_PORT`, so a group runs at its default ports or at any others.
 */

/** The word that names the web server's own port in a setting. */
export const SELF_PORT = "self";

/** A port after a colon, or after `%3A` in a DID, that names the web server's own port or an offset from it. */
const SELF_PORT_IN_TEXT = new RegExp(`(:|%3A)${SELF_PORT}(?:\\+(\\d+))?(?![\\w+])`, "g");

/** Returns the non-negative offset where `value` is `self` or `self+<n>`, or undefined where it names another port. */
export function selfPortOffset(value: string): number | undefined {
	if (value === SELF_PORT) return 0;
	if (!value.startsWith(`${SELF_PORT}+`)) return undefined;
	const raw = value.slice(SELF_PORT.length + 1);
	if (!/^\d+$/.test(raw)) return undefined;
	return Number(raw);
}

/** Whether `text` names a port relative to the web server's own. */
export const namesSelfPort = (text: string): boolean => new RegExp(SELF_PORT_IN_TEXT.source).test(text);

/** Returns `text` with each port it names relative to the web server's own resolved against `port`. */
export const withSelfPorts = (text: string, port: number): string =>
	text.replace(SELF_PORT_IN_TEXT, (_named, separator: string, offset: string | undefined) => `${separator}${offset === undefined ? port : port + Number(offset)}`);
