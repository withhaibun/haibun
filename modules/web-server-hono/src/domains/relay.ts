/**
 * What a recording relay holds: each exchange that crossed it, a request and the response to it, with every header and each body
 * decoded from its content encoding, so a value that crossed reads in the exchange whatever form it took. A relay listens on its own
 * port as the origin an instance serves, so the exchanges a feature reads from its relays are a complete list of what crossed between
 * the instances behind them, read from outside the instances.
 */
import { z } from "zod";

/** The domain of the exchanges every relay of this process holds, whose members a quantifier ranges over. */
export const RELAYED_EXCHANGES = "relayed exchanges";
/** A relay a config states: the port it listens on, and the origin that receives each request it forwards. */
export type TRelayed = { readonly port: number; readonly target: string };
/** How a config states its relays: `port=origin` pairs, separated by commas. */
export const RELAYS_FORMAT = "port=origin pairs separated by commas, such as 8411=http://127.0.0.1:8401";

/** Parses the relays a config states, or returns why the text isn't relays. */
export function parsedRelays(text: string): { result: TRelayed[] } | { parseError: string } {
	const relays: TRelayed[] = [];
	for (const pair of text.split(",").map((part) => part.trim())) {
		const [port, target, ...rest] = pair.split("=");
		const listening = Number(port);
		if (rest.length > 0 || target === undefined || !Number.isInteger(listening) || listening <= 0 || !URL.canParse(target))
			return { parseError: `"${pair}" isn't a relay. State the relays as ${RELAYS_FORMAT}` };
		relays.push({ port: listening, target });
	}
	const ports = relays.map(({ port }) => port);
	if (new Set(ports).size !== ports.length) return { parseError: `the relays state a port twice: ${ports.join(", ")}. Give each relay its own port` };
	return { result: relays };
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
