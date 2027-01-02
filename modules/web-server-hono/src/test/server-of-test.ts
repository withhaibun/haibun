/** A server a test builds over its own store, which records the server's routes. It admits every visitor, and each setting the test doesn't
 *  state is the empty one. */
import { systemClock } from "@haibun/core/lib/actuality/adapters/system-clock.js";
import type { TClock } from "@haibun/core/lib/actuality/ports.js";
import { hostPaths } from "@haibun/core/lib/adapters/host-paths.js";
import { HostFiles } from "@haibun/core/lib/steps/domains/host-files.js";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { eventHubOfTest } from "@haibun/core/lib/test/lib.js";
import { ServerHono } from "../adapters/server-hono.js";
import { SharedCaches } from "../pipelines/shared-caches.js";
import type { TServing } from "../pipelines/server-settings.js";
import type { TRouteCalls } from "../ports.js";

/** The settings of a server that names no origin, allows nothing without a delegation and admits every visitor. */
export const OPEN_SERVING: TServing = {
	origins: [],
	pageOrigins: [],
	allowedWithoutDelegation: [],
	withdrawn: new AbortController().signal,
	admitted: [],
	originalUrlSecret: undefined,
};

/** The calls of a server whose test doesn't state them, each of which throws, so a test states every call its routes run in. */
const UNSTATED_CALLS: TRouteCalls = {
	component: (component) => {
		throw new Error(`the test's server doesn't state the call of a route of ${component}`);
	},
	proved: (c) => {
		throw new Error(`the test's server doesn't state the call of the reader of ${c.req.path}`);
	},
	called: (c) => {
		throw new Error(`the test's server doesn't state the call of the caller of ${c.req.path}`);
	},
	largeBody: (c) => {
		throw new Error(`the test's server doesn't state whether it reads a large body sent to ${c.req.path}`);
	},
};

/** The files of the host as an instance that keeps none of them opens them. */
const OPENS_ALL = new HostFiles(hostPaths, { read: [], write: [] }, [], new Set());

type TServerOfTest = { clock?: TClock; serving?: Partial<TServing>; calls?: Partial<TRouteCalls> };

/** Returns a server over `store`, with its clock, its settings and its routes' calls as the test states them. */
export const serverOfTest = (store: IQuadStore, { clock = systemClock, serving, calls }: TServerOfTest = {}): ServerHono =>
	new ServerHono(
		eventHubOfTest(),
		() => store,
		clock,
		{ ...OPEN_SERVING, ...serving },
		{ ...UNSTATED_CALLS, ...calls },
		(folder) => OPENS_ALL.within(folder),
		new SharedCaches([], () => Promise.resolve(undefined), clock, eventHubOfTest(), "http://localhost"),
	);
