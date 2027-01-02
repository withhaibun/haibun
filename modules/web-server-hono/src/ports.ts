/**
 * The ports of the web server: the server where other steppers mount routes and `/rpc` method families, and the
 * authority that each of its requests presents. Other packages read the server through this module, as
 * `@haibun/web-server-hono/defs.js`, and the values it states through `domains/web-server.ts`.
 */
import type { Context, MiddlewareHandler, Hono } from "hono";
import type { IRouteRegistry } from "@haibun/core/lib/actuality.js";
import type { TRpcMethod } from "@haibun/core/lib/transport/ports.js";
import type { TRestsOn, TSignedRequest } from "@haibun/core/lib/domains/authority-types.js";
import type { TRouteReads, TRouteTypes } from "./domains/web-server.js";
import type { TCallContext } from "@haibun/core/lib/domains/capability-context.js";
import type { TOpeningCaveat } from "@haibun/core/lib/domains/caveats.js";
import type { TCausedRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import type { TNamedRecord } from "@haibun/core/lib/domains/readable.js";

export type { Context, MiddlewareHandler, Hono };

export type TRouteMap = { [K in TRouteTypes]: { [path: string]: string } };
export type TRequestHandler = (c: Context) => Response | Promise<Response>;

/** The purpose of a route, stated as it is mounted. A route without a purpose isn't mounted, since the graph's endpoints
 *  and the show endpoints view render from it. */
export type TRoutePurpose = {
	/** The purpose in words, such as "OID4VCI issuer metadata". */
	description: string;
	/** Set on a service route of the app (/rpc, /sse), which its endpoint records as a service rather than a page route. */
	service?: true;
	/** Set on a route whose handler runs each call within the model's turn its request states (TURN_HEADER). A request of a turn that reads above unrestricted
	 *  is refused by each other route unless its method is safe, since the handler acts outside the turn. */
	holdsTurn?: true;
} & (
	| {
			/** Set on a route that serves records. `unrestricted` serves what every reader may read, such as a DID document: its handler runs as an
			 *  unrestricted reader. `proved` serves what the request's own reader may read, such as a record at its address: its handler runs as whoever
			 *  the request's proof states, or as an unrestricted reader where it has none. `called` serves what that
			 *  reader may call a step for, such as a list of records. A request otherwise holds only what its route states. */
			reads?: TRouteReads;
			component?: never;
	  }
	| {
			/** The component whose calls the route runs, such as a status list a verifier reads: its handler runs under the delegation the
			 *  instance recorded to that component, which the route's Endpoint names. */
			component: string;
			reads?: never;
	  }
);

/** The call each route's handler runs in where its purpose states one: a component's, or the reader's who sent the request. */
export type TRouteCalls = {
	/** Returns the call of a route of `component`, which the authority holds while the component's delegation lasts. */
	component: (component: string) => TCallContext;
	/** Returns the call of the reader who sent a request, or the response that refuses a proof that doesn't verify. */
	proved: (c: Context) => Promise<TCallContext | Response>;
	/** Returns the same call without the unrestricted read that `proved` adds. */
	called: (c: Context) => Promise<TCallContext | Response>;
	/** Returns the response that refuses a request whose large body isn't read, since the proof its headers present doesn't verify, or
	 *  undefined where it does. */
	largeBody: (c: Context) => Promise<Response | undefined>;
};

/** Returns the fields that state what a cache keeps of a response made from the records and types of `groups`, or from what no groups name. */
export type TKeeps = (groups: readonly string[] | undefined) => Readonly<Record<string, string>>;
/** Asks the cache at the origin `cache` to drop what it holds in the groups `field` lists. Returns why it didn't confirm, or undefined where it did. */
export type TSendsDrop = (cache: string, field: string) => Promise<string | undefined>;
/** What decides which responses a shared cache may keep. */
export type TSharedCaches = {
	/** Whether the deployment names any. */
	readonly named: boolean;
	/** Runs `respond`, which makes the response of a request, with what states the fields of that response. `sent` resolves once the response is sent. */
	serving(c: Context, sent: (c: Context) => Promise<void>, respond: (keeps: TKeeps) => Promise<Response>): Promise<Response>;
};

/** Returns what finds the file to open for a name in the folder at `folder`, or undefined where the instance doesn't open one by that name. */
export type TFindsWithin = (folder: string) => (name: string) => string | undefined;

export interface IWebServer extends IRouteRegistry {
	/** Serve the entries of the folder at the path `folder` at `mountAt`, those the instance opens within it (`HostFiles.within`), each request for a file it holds passing `before` first, such as a middleware that
	 *  requires an action. */
	addFolder(folder: string, mountAt: string, purpose: TRoutePurpose, ...before: MiddlewareHandler[]): void;
	/** Listens on `port` at the interface `hostname`. */
	listen(why: string, port: number, hostname: string): Promise<void>;
	close(): Promise<void>;
	readonly mounted: TRouteMap;
	/** When the server last served a request from outside, apart from a handshake, or null before it serves one. */
	readonly lastRequestAt: string | null;
	/** How many requests from outside the server is serving now, apart from a handshake: each whose response hasn't ended, a live stream
	 *  it holds open among them. A supervisor reads it through the handshake so it stops no server that is serving. */
	readonly requestsInFlight: number;
	addRoute(type: TRouteTypes, path: string, purpose: TRoutePurpose, handler: TRequestHandler): void;
	addRouteIfAbsent(type: TRouteTypes, path: string, purpose: TRoutePurpose, handler: TRequestHandler): void;
	addAll(path: string, purpose: TRoutePurpose, handler: TRequestHandler): void;
	/** Serve a family of `/rpc` methods under `prefix`, which ends in ".", each gated by the action it declares as a step is
	 *  by its capability. A family doesn't add a route: its methods are called over `/rpc`. */
	addRpcMethods(prefix: string, purpose: TRoutePurpose, methods: Record<string, TRpcMethod>): void;
	/** The method of a served family that an `/rpc` call names, if any. */
	rpcMethod(method: string): TRpcMethod | undefined;
	/** Whether the deployment names shared caches, which keep copies of what every reader may read. */
	readonly hasSharedCaches: boolean;
	/** Runs `respond`, which makes a response from records, with the one decision of which cache may keep it. */
	keeping(c: Context, respond: (keeps: TKeeps) => Promise<Response>): Promise<Response>;
	clearMounted(): void;
	/** The actions every caller may take without a delegation now, beside what it proves: an empty list, unless the site lets visitors read its unrestricted records. */
	readonly allowedWithoutDelegation: readonly string[];
	/** Aborts once what every caller may do now without a delegation is withdrawn. */
	readonly withdrawn: AbortSignal;
	/** The origins the server is reached at, each with its scheme: the hosts it serves beside loopback names in development. */
	readonly origins: readonly string[];
	/** The shared secret verifying a trusted proxy's original-address header, or undefined when unset. */
	readonly originalUrlSecret: string | undefined;
	/** The address of the connection a request arrived on, which the sender doesn't write, as a header could, or undefined where the
	 *  connection doesn't state one. A limit by address reads it. */
	remoteAddressOf(c: Context): string | undefined;
	readonly port: number | undefined;
}

/** A request's headers by name, each as it arrived. */
export type TRequestHeaders = Record<string, string | undefined>;

/** What a request carries about itself: a signed presentation covers the method and the address as well as the headers,
 *  and the body as its digest. */
export type TAuthorizedRequest = { method?: string; url?: string; headers?: TRequestHeaders; body?: string };

/** What a server states about its callers: what each may do without a delegation, the origins of its own pages, and the
 * shared secret verifying a trusted proxy's original-address header. */
export type TServed = Pick<IWebServer, "allowedWithoutDelegation" | "withdrawn" | "origins" | "originalUrlSecret">;

/** What a request is authorized for, `allowedAction`, and what its caller holds, `held`, which bounds what it reads and is shown.
 *  A proof states who made it, `principal`, and what it rests on, `restsOn`. A presented proof that fails, or that the
 *  runtime can't check, is `refused`, and a refused request doesn't run a step. */
export type TRequestAuthority = {
	allowedAction: string[];
	held: string[];
	principal?: string;
	restsOn?: TRestsOn;
	/** Set where a part of `held` rests on what every visitor may do alone: aborts once that is withdrawn. */
	untilWithdrawn?: AbortSignal;
	refused?: string;
	/** The cause and remedy of a refused proof, where the verifier states them as data, such as a person's assertion that doesn't bind the
	 *  request it arrived with. */
	cause?: TCausedRefusal;
	audience?: string;
	/** The records that the target of the capability the proof rests on names, where it is a record's address, which confine the caller's confidential reads on every path. */
	records?: readonly TNamedRecord[];
	/** The caveats of the capability the proof rests on, which narrow what a step of the request opens (review C2). */
	caveats?: TOpeningCaveat[];
	/** The request whose signature the verifier verified, as its proof covers it, which an attestation stores as its proof. */
	signedRequest?: TSignedRequest;
};

/** What of a request's authority can end while a call it allowed is open. */
export type TLapsing = Pick<TRequestAuthority, "restsOn" | "untilWithdrawn">;

/**
 * The verifier of the authority each request presents to a server: what the request may do and who proved it, a route's
 * refusal of a request whose authority doesn't allow an action, and the watch that ends a call held open once the
 * authority it rests on lapses.
 */
export type TCapabilityVerifier = {
	/** What a request may do, verified over the whole request where it presents a proof. */
	authorityOf(request: TAuthorizedRequest | undefined): Promise<TRequestAuthority>;
	/** A request's authority where it allows `action`, or else the response that refuses it, 403 whether its proof fails or
	 *  its authority doesn't allow the action. */
	allowing(c: Context, action: string): Promise<TRequestAuthority | Response>;
	/** Who a refusal names the lacked action to: a caller whose proof holds a delegation, which can request what it lacks. */
	delegateOf(authority: Pick<TRequestAuthority, "held" | "principal">): string | undefined;
	/** Ends a call held open, through `end`, once a capability what it rests on names is revoked or expires, or what every visitor may do, which it rests on, is
	 *  withdrawn; watching stops when `signal` aborts. */
	endWhenLapsed(authority: TLapsing, signal: AbortSignal, end: (reason: string) => void): void;
};

/** Reads the response an address gives a request without a sign-in. */
export type TUnsignedRequest = (address: string) => Promise<Response>;
