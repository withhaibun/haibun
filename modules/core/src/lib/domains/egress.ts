/**
 * Where a connection this process opens leaves for (review C5, M4). Every connection leaves through one exit, which states its
 * destination, and the gate admits a connection inside the exit to that destination alone. A destination is one of three kinds:
 * - `party`: an address outside this deployment, which a step's argument states or a stored record holds, such as a credential's status list or a federation peer;
 * - `endpoint`: an address a deployment's option names, stated by that option, such as a model host or the port of an instance this
 *   process launched;
 * - `store`: the database connection a store's options name.
 */
import * as z from "zod";

export const DESTINATION_KIND = { party: "party", endpoint: "endpoint", store: "store" } as const;

/** The host and port of a connection. */
export const ConnectionSchema = z.object({ host: z.string().min(1), port: z.number().int().min(1).max(65_535) });
export type TConnection = z.infer<typeof ConnectionSchema>;

export const DestinationSchema = z.discriminatedUnion("kind", [
	ConnectionSchema.extend({ kind: z.literal(DESTINATION_KIND.party) }),
	ConnectionSchema.extend({ kind: z.literal(DESTINATION_KIND.endpoint), option: z.string().min(1) }),
	ConnectionSchema.extend({ kind: z.literal(DESTINATION_KIND.store) }),
]);
export type TDestination = z.infer<typeof DestinationSchema>;

/** The ports of HTTP, of HTTP over TLS and of Postgres, where an address doesn't state one. */
export const HTTP_PORT = 80;
export const HTTPS_PORT = 443;
const POSTGRES_PORT = 5432;
/** The port a DNS server listens on, where a resolver's server states none. */
export const DNS_PORT = 53;
/** The port of a connection whose address names a scheme alone. */
/** The refusal of an address that states no port under a scheme without a default port, which lists the schemes that have one. */
export const noPortRefusal = (href: string): string =>
	`${href} has no port, and its scheme isn't one of ${Object.keys(SCHEME_PORT).join(", ")}, which have a default port. Add the port to the address.`;

const SCHEME_PORT: Readonly<Record<string, number>> = {
	"http:": HTTP_PORT,
	"https:": HTTPS_PORT,
	"ws:": HTTP_PORT,
	"wss:": HTTPS_PORT,
	"postgres:": POSTGRES_PORT,
	"postgresql:": POSTGRES_PORT,
};

/** A host as a connection names it: in lower case, and an IPv6 address without its brackets. */
export const connectedHost = (host: string): string => host.replace(/^\[|\]$/g, "").toLowerCase();

/** Returns the host and port of a connection to `address`. An address that doesn't state a port, under a scheme that doesn't have one here,
 *  is refused, since the gate couldn't check its connection. */
export function connectionOf(address: string | URL): TConnection {
	const url = new URL(address);
	const port = url.port === "" ? SCHEME_PORT[url.protocol] : Number(url.port);
	if (port === undefined) throw new Error(noPortRefusal(url.href));
	return { host: connectedHost(url.hostname), port };
}

/** The schemes of an address that holds its own content, which a read of it takes from the process. */
const CONTENT_SCHEMES: ReadonlySet<string> = new Set(["data:", "blob:"]);
/** Whether an address holds its own content, as a `data:` address does, so that a read of it doesn't open a connection. */
export const holdsItsContent = (address: string | URL): boolean => CONTENT_SCHEMES.has(new URL(address).protocol);

/** The limits that a request to another host states: how long the request and the read of its response take together, and the most bytes read of the
 *  response's body. Both are numbers, so a record holds them. */
export type TRequestLimits = { readonly withinMs: number; readonly mostBytes: number };

/** The destination of an address outside this deployment, which a step's argument states or a stored record holds. */
export const partyAt = (address: string | URL): TDestination => ({ kind: DESTINATION_KIND.party, ...connectionOf(address) });
/** The destination of an address the deployment's option `option` names. */
export const endpointAt = (address: string | URL, option: string): TDestination => ({ kind: DESTINATION_KIND.endpoint, option, ...connectionOf(address) });
/** The destination of a host and port the deployment's option `option` names, where a client connects by them in place of an address. */
export const endpointOn = (connection: TConnection, option: string): TDestination => ({ kind: DESTINATION_KIND.endpoint, option, ...connection });
/** The destination of the database connection a store's address names. */
export const storeAt = (address: string | URL): TDestination => ({ kind: DESTINATION_KIND.store, ...connectionOf(address) });

/** Whether an exit for `destination` admits a connection: to the destination's host and port alone. */
export const admits = (destination: TDestination, { host, port }: TConnection): boolean => connectedHost(destination.host) === connectedHost(host) && destination.port === port;

/** A destination as a refusal names it. */
export const destinationText = (destination: TDestination): string =>
	`${destination.kind} ${destination.host}:${destination.port}${destination.kind === DESTINATION_KIND.endpoint ? ` (${destination.option})` : ""}`;
