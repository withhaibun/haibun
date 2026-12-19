/**
 * What a recording relay holds: each exchange that crossed it, a request and the response to it, with every header and each body
 * decoded from its content encoding, so a value that crossed reads in the exchange whatever form it took. A relay listens on its own
 * port as the origin an instance serves, so the exchanges a feature reads from its relays are a complete list of what crossed between
 * the instances behind them, read from outside the instances.
 */
import { SELF_PORT, selfPortOffset } from "@haibun/core/lib/domains/self-port.js";
import * as z from "zod";

/** The domain of the exchanges every relay of this process holds, whose members a quantifier ranges over. */
export const RELAYED_EXCHANGES = "relayed exchanges";
/** A relay a config states, after any `self` or `self+<offset>` ports resolve: the listening port and target origin. */
export type TRelayed = { readonly port: number; readonly target: string };
/** A parsed relay entry before `self` / `self+<offset>` resolution. */
export type TRelayedSpec = { readonly port: string; readonly target: string };
/** The parse error for a port that more than one relay names. */
export const portReusedRefusal = (port: string): string => `more than one relay uses the port ${port}. Give each relay its own port`;

/** How a config states its relays: `port=origin` pairs, separated by commas. A port or a target may name a port relative to this process's
 *  web server, as `self` or `self+<offset>`. */
export const RELAYS_FORMAT = `port=origin (or ${SELF_PORT}[+<offset>]) pairs separated by commas, such as 8411=http://127.0.0.1:8401`;

/** Parses the relays a config states, or returns why the text isn't relays. */
export function parsedRelays(text: string): { result: TRelayedSpec[] } | { parseError: string } {
	const relays: TRelayedSpec[] = [];
	const seenPorts = new Set<string>();
	for (const pair of text.split(",").map((part) => part.trim())) {
		const [port, target, ...rest] = pair.split("=");
		const listening = Number(port);
		const validPort = port !== undefined && (selfPortOffset(port) !== undefined || (Number.isInteger(listening) && listening > 0));
		const validTarget = target !== undefined && (selfPortOffset(target) !== undefined || URL.canParse(target));
		if (rest.length > 0 || !validPort || !validTarget) return { parseError: `"${pair}" isn't a valid relay. Write the relays as ${RELAYS_FORMAT}` };
		if (seenPorts.has(port)) return { parseError: portReusedRefusal(port) };
		seenPorts.add(port);
		relays.push({ port, target });
	}
	return { result: relays };
}

/** Resolves `self` and `self+<offset>` relay specs against `selfPort` (when a web server is present). */
export function resolveRelays(specs: readonly TRelayedSpec[], selfPort: number | undefined): TRelayed[] {
	const resolved = specs.map(({ port, target }) => {
		const portOffset = selfPortOffset(port);
		const targetOffset = selfPortOffset(target);
		if ((portOffset !== undefined || targetOffset !== undefined) && selfPort === undefined)
			throw new Error(`the relay ${port}=${target} uses the web server's own port (${SELF_PORT}), which needs WebServerStepper. Add WebServerStepper to the configuration.`);
		const resolvedPort = portOffset !== undefined ? (selfPort as number) + portOffset : Number(port);
		const resolvedTarget = targetOffset !== undefined ? `http://127.0.0.1:${(selfPort as number) + targetOffset}` : target;
		return { port: resolvedPort, target: resolvedTarget };
	});
	const ports = resolved.map(({ port }) => port);
	if (new Set(ports).size !== ports.length) throw new Error(`more than one relay uses the same port: ${ports.join(", ")}. Give each relay its own port`);
	return resolved;
}

const HeadersSchema = z.record(z.string(), z.string());
/** One exchange a relay held: the relay's origin, the request and the response, each body as text. `text` holds every part of
 *  the exchange as one text, so a statement that a value didn't cross reads one field. */
export const RelayedExchangeSchema = z.object({
	id: z.string(),
	relay: z.string(),
	method: z.string(),
	path: z.string(),
	requestHeaders: HeadersSchema,
	requestBody: z.string(),
	status: z.number(),
	responseHeaders: HeadersSchema,
	responseBody: z.string(),
	at: z.number(),
	text: z.string(),
});
export type TRelayedExchange = z.infer<typeof RelayedExchangeSchema>;

/** An exchange's parts, before its id and its text. */
export type TExchangeParts = Omit<TRelayedExchange, "id" | "text">;

/** The text of an exchange: each of its parts, headers by name, so a value anywhere in it reads in one field. */
export function exchangeText({ relay, method, path, requestHeaders, requestBody, status, responseHeaders, responseBody }: TExchangeParts): string {
	const headers = (held: Record<string, string>) => Object.entries(held).map(([name, value]) => `${name}: ${value}`);
	return [`${method} ${relay}${path}`, ...headers(requestHeaders), "", requestBody, "", `${status}`, ...headers(responseHeaders), "", responseBody].join("\n");
}

/** An exchange as a relay holds it: its parts, its id by its position among the relay's exchanges, and its text. */
export const heldExchange = (parts: TExchangeParts, position: number): TRelayedExchange => ({ ...parts, id: `${parts.relay}#${position}`, text: exchangeText(parts) });

/** The most bytes of a body a relay holds, as received and as decoded: about four times the largest page asset a relayed instance serves,
 *  shu's graph view at about 2 MiB, since a page reached through a relay loads its assets through it. A larger message isn't relayed,
 *  since a value past the bound wouldn't read in its exchange. */
export const RELAY_BODY_BYTES = 8 * 1_048_576;
/** The most exchanges a relay holds. Past it, the oldest is dropped. */
export const RELAY_EXCHANGES = 500;
/** How long a relay holds an exchange, from the moment it relayed it. */
export const RELAY_HOLD_MS = 10 * 60 * 1000;

/** Returns the exchanges a relay holds once it relays `next` at `now`: those it held that are younger than `RELAY_HOLD_MS`, and `next`,
 *  at most `RELAY_EXCHANGES` of them, the newest kept. */
export const heldExchanges = (held: readonly TRelayedExchange[], next: TRelayedExchange, now: number): TRelayedExchange[] =>
	[...held.filter(({ at }) => now - at < RELAY_HOLD_MS), next].slice(-RELAY_EXCHANGES);
