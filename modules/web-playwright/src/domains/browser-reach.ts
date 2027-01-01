/**
 * What a browser an instance launches reaches: this machine, and the origins the deployment states. A page a feature opens may hold what a person
 * keeps, and a library or a document in it may name another host, so the browser itself is held, whatever document its pages show.
 */
import { MODULE_OPTION_PREFIX } from "@haibun/core/lib/domains/protocol.js";
import { originList, servedOrigins, statedPageOrigins, statedPort } from "@haibun/web-server-hono/domains/web-server.js";
import type { TBrowserTypes } from "./web-playwright.js";

/** The option that states each origin on another host that a page of a launched browser may reach. */
export const PAGE_ORIGINS = "PAGE_ORIGINS";
const PAGE_ORIGINS_STATED = `${MODULE_OPTION_PREFIX}WEBPLAYWRIGHT_${PAGE_ORIGINS}`;
/** What that option holds, as its refusal states it. */
export const PAGE_ORIGINS_HOLD = `Set ${PAGE_ORIGINS_STATED} to each origin on another host that a page a feature opens may reach, separated by commas, such as https://www.example.org`;

/** The origins a browser launched under `moduleOptions` reaches beside this machine: those its own option states, those a page of the web server may
 *  read from, and those the web server is reached at, so an instance opens its own pages at its unrestricted name. */
export const reachedOrigins = (moduleOptions: Record<string, string | undefined>): string[] => [
	...originList(moduleOptions[PAGE_ORIGINS_STATED] ?? "", statedPort(moduleOptions), PAGE_ORIGINS_HOLD),
	...statedPageOrigins(moduleOptions),
	...servedOrigins(moduleOptions),
];

/** The names of this machine alone. A pattern of the addresses 127.0.0.0/8 would also match a name another host holds, such as 127.example.org. */
const THIS_MACHINE = ["127.0.0.1", "localhost", "[::1]"];
const LOCAL_NAME = ".localhost";

const hostOf = (address: string): string => new URL(address).hostname;
/** The hosts a browser held to `origins` reaches, as each of its kinds reads a pattern. */
const reachedHosts = (origins: readonly string[]): string[] => [...THIS_MACHINE, `*${LOCAL_NAME}`, ...origins.map(hostOf)];

/** Chromium's switch for the rules of its resolver, which Chromium asks for each host it connects to, a literal address too. */
export const RESOLVER_RULES = "--host-resolver-rules=";
/** Chromium's switch that reaches each host directly. The environment or the desktop's settings may name a proxy on this machine, which the resolver's rules let Chromium reach, and which would then look up
 *  each host itself. */
const NO_PROXY = "--proxy-server=direct://";
/** Chromium's switch that sends a peer connection's packets through a proxy alone. They don't ask the resolver for a literal address, and the launch uses no proxy. */
const PEERS_THROUGH_A_PROXY = "--force-webrtc-ip-handling-policy=disable_non_proxied_udp";
/** An address nothing listens on, since a port below 1024 is a system's to give: a proxy no connection goes through. */
const NO_PROXY_LISTENS = "http://127.0.0.1:1";

/** The options that hold a browser. Playwright takes both. */
export type THeldLaunch = { args?: string[]; proxy?: { server: string; bypass?: string } };

// C-DECISION: the browser is held at its launch and not page by page. The hold then covers what no page's route is asked about, a redirect, a socket, a
// service worker, a peer connection and a page's first request in a window it opens, a server that starts later on this machine is reached, and
// the browser keeps its cache. `PageHold` holds one page further, for a model's turn.
// C-DECISION: Chromium is held by its resolver and reaches each host directly, since a proxy would look up the name instead of it. Firefox and
// WebKit have no such rule, and are given a proxy that nothing listens on for every other host. A peer connection of WebKit to a literal address isn't held.
/** `options` with what holds a browser of `browserType` to this machine and `origins`. */
export function heldTo<O extends THeldLaunch>(browserType: TBrowserTypes, origins: readonly string[], options: O): O {
	const hosts = reachedHosts(origins);
	if (browserType !== "chromium") return { ...options, proxy: { server: NO_PROXY_LISTENS, bypass: hosts.join(",") } };
	const rules = ["MAP * ~NOTFOUND", ...hosts.map((host) => `EXCLUDE ${host}`)].join(", ");
	return { ...options, args: [...(options.args ?? []), `${RESOLVER_RULES}${rules}`, NO_PROXY, PEERS_THROUGH_A_PROXY] };
}

const REQUESTS = new Set(["http:", "https:", "ws:", "wss:"]);
/** The origin of `address` where a browser held to `origins` doesn't reach it, or undefined. An address without a host, such as `data:`, is no request of one. */
export function outsideOrigin(origins: readonly string[], address: string): string | undefined {
	const { protocol, hostname, host } = new URL(address);
	if (!REQUESTS.has(protocol) || hostname.endsWith(LOCAL_NAME) || reachedHosts(origins).includes(hostname)) return undefined;
	return `${protocol}//${host}`;
}

/** The failure of a line during which a page requested `origin`, which its browser doesn't reach. */
export const outsideRequestSaid = (origin: string): string => `a page requested ${origin}, another host, and the request was refused. ${PAGE_ORIGINS_HOLD}`;
/** The refusal of a launch argument that would replace the rules that hold the browser. */
export const RESOLVER_RULES_REFUSED = `the browser's arguments can't state ${RESOLVER_RULES.slice(0, -1)}, which holds the browser to this machine. ${PAGE_ORIGINS_HOLD}`;
