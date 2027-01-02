/**
 * What a served folder's files carry (ZH9, RD18): the read they require, as every read of this instance does, and the
 * artifact policy a response carries where its server dispatches `/rpc` calls, so a page among the files doesn't run a
 * script on the origin that holds a page's key and its calls. Other packages read it as
 * `@haibun/web-server-hono/served-folder.js`.
 */
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { READS_A_SERVED_FOLDER } from "@haibun/core/lib/domains/actions.js";
import { POLICY_HEADER } from "@haibun/core/lib/domains/page-reach.js";
import { ARTIFACT_POLICY } from "@haibun/core/lib/domains/run-artifact.js";
import type { TRpcRefusal } from "@haibun/core/lib/rpc-wire.js";
import type { TRuntime } from "@haibun/core/lib/world.js";
import type { MiddlewareHandler, TServed } from "../ports.js";
import { VISITORS_READ, visitorsCanRead } from "../domains/web-server.js";
import { requiringElse } from "./capability-verifier.js";

/** A response's middleware that gives the response the artifact policy as it leaves, while `holds` returns true. */
const sandboxedWhile =
	(holds: () => boolean): MiddlewareHandler =>
	async (c, next) => {
		await next();
		if (holds()) c.res.headers.set(POLICY_HEADER, ARTIFACT_POLICY);
	};

/** The refusal of a served file to a caller whose authority doesn't allow the read the file requires: its cause, the
 *  step through which a site serves the files to every browser, and the request of the read as its remedy. */
export const servedFileRefusal = (path: string): TRpcRefusal => ({
	error: `${path}: reading a served file requires the action ${READS_A_SERVED_FOLDER}, which this caller isn't allowed. To serve these files to every browser, state \`${visitorsCanRead(VISITORS_READ.unrestricted)}\` in the feature that the site starts with.`,
	remedy: { do: "request", action: READS_A_SERVED_FOLDER },
	verdict: VERDICT.unknown,
});

/** What a served folder's routes read: actuality's runtime, the server's callers, and whether the server dispatches `/rpc` calls, read for each response since RPC can be enabled later. */
type TServedFolderParts = { runtime: TRuntime; served: TServed; dispatchesRpc: () => boolean };

/** The middleware each request for a served folder's file passes: the read the file requires, then the artifact policy
 *  where the server dispatches `/rpc` calls. */
export const servedFolderGates = ({ runtime, served, dispatchesRpc }: TServedFolderParts): MiddlewareHandler[] => [
	requiringElse(READS_A_SERVED_FOLDER, runtime, served, servedFileRefusal),
	sandboxedWhile(dispatchesRpc),
];
