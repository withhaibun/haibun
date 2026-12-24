/**
 * The route that serves an artifact's file at the address of its artifact path, `/artifacts/<actuality>/<path>`. It reads the Artifact record
 * that names the path, as the reader the request proves, and serves the file that record names. So a reader is served the files of the records
 * it may read and no other file, whichever actuality saved it. A path no record names and one whose record its reader may not read have one
 * response, so a request doesn't show which of them it named. The file is sent as it is read, whole or as the range of bytes the request asks
 * for, so a long video is played from any of its times and isn't held in the server's memory.
 */
import { requestedRange } from "../derivations/byte-range.js";
import { mountAddress, orFailure, refusalResponse, type TAddressRoutes } from "./address-reads.js";
import { CACHED } from "./served-asset.js";
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { ARTIFACT_POLICY } from "@haibun/core/lib/domains/run-artifact.js";
import { ARTIFACTS_PATH } from "@haibun/core/lib/domains/served-paths.js";
import { callRefused, type TRpcRefusal } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import type { AStorage } from "@haibun/domain-storage/domains/storage.js";
import { NO_ARTIFACT_REFUSAL, readableArtifact } from "@haibun/domain-storage/pipelines/step-artifact.js";
import type { Context } from "@haibun/web-server-hono/defs.js";
import { PRESENTED_REQUEST_HEADERS } from "@haibun/web-server-hono/domains/web-server.js";
import { POLICY_HEADER } from "@haibun/web-server-hono/served-folder.js";

/** What the route serves with. The storage keeps the files. */
type TArtifactRoutes = Pick<TAddressRoutes, "getWorld" | "webserver"> & { storage: Pick<AStorage, "heldArtifact"> };

/** The header by which a request asks for a part of a file. */
const RANGE = "Range";
/** The refusal of a request for bytes past the end of the file at `path`, which holds `size`. */
export function pastTheEndRefusal(path: string, size: number): TRpcRefusal {
	const { refused, remedy } = fieldRefusal(RANGE, `starts past the end of the file, which holds ${size} bytes`);
	return callRefused(path, refused, remedy);
}

/** Returns the bytes the request asks for of a file of `size`. A request that would confirm its range by a validator (`If-Range`) is sent the
 *  whole file, since the response states no validator, and so is one that isn't a GET, as RFC 9110 requires of both. */
const rangeOf = ({ req }: Context, size: number) => (req.method !== "GET" || req.header("If-Range") !== undefined ? undefined : requestedRange(req.header(RANGE), size));

/** Returns a stream that reads each of `parts` as its reader takes it, and ends their read where its reader stops. */
function streamOf(parts: AsyncIterable<Uint8Array>): ReadableStream<Uint8Array> {
	const reading = parts[Symbol.asyncIterator]();
	const pull = async (controller: ReadableStreamDefaultController<Uint8Array>) => {
		const { done, value } = await reading.next();
		if (done) controller.close();
		else controller.enqueue(value);
	};
	return new ReadableStream({ pull, cancel: async () => void (await reading.return?.()) }, { highWaterMark: 0 });
}

/** Mounts the route of the instance's artifacts on its server. */
export const serveArtifactRoute = (routes: TArtifactRoutes): void =>
	mountAddress(routes, `${ARTIFACTS_PATH}*`, "The file of an artifact a step captured, such as a screenshot", (c) => {
		c.header("Vary", PRESENTED_REQUEST_HEADERS.join(", "));
		return orFailure(routes, c, async () => {
			const path = new URL(c.req.url).pathname.slice(ARTIFACTS_PATH.length);
			const artifact = await readableArtifact(routes.getWorld().shared.getStore(), path);
			const held = artifact === undefined ? undefined : await routes.storage.heldArtifact(path);
			if (artifact === undefined || held === undefined) return refusalResponse(c, 404, NO_ARTIFACT_REFUSAL);
			const { size } = held;
			const range = rangeOf(c, size);
			c.header("Accept-Ranges", "bytes");
			if (range === "none") {
				c.header("Content-Range", `bytes */${size}`);
				return refusalResponse(c, 416, pastTheEndRefusal(path, size));
			}
			// A file opened by its address doesn't run a script on the origin that holds a page's key.
			c.header(POLICY_HEADER, ARTIFACT_POLICY);
			c.header("Cache-Control", CACHED.unkept);
			if (artifact.mediaType !== undefined) c.header("Content-Type", artifact.mediaType);
			c.header("Content-Length", String(range === undefined ? size : range.end - range.start + 1));
			if (range !== undefined) c.header("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
			return c.body(streamOf(held.bytes(range)), range === undefined ? 200 : 206);
		});
	});
