/**
 * The route that serves an artifact's file at the address of its artifact path, `/artifacts/<actuality>/<path>`. It reads the Artifact record
 * that names the path, as the reader the request proves, and serves the file that record names. So a reader is served the files of the records
 * it may read and no other file, whichever actuality saved it. A path no record names and one whose record its reader may not read have one
 * response, so a request doesn't show which of them it named.
 */
import { mountAddress, orFailure, refusalResponse, type TAddressRoutes } from "./address-reads.js";
import { CACHED } from "./served-asset.js";
import { ARTIFACT_POLICY } from "@haibun/core/lib/domains/run-artifact.js";
import { ARTIFACTS_PATH } from "@haibun/core/lib/domains/served-paths.js";
import type { AStorage } from "@haibun/domain-storage/domains/storage.js";
import { NO_ARTIFACT_REFUSAL, readableArtifact } from "@haibun/domain-storage/pipelines/step-artifact.js";
import { PRESENTED_REQUEST_HEADERS } from "@haibun/web-server-hono/domains/web-server.js";
import { POLICY_HEADER } from "@haibun/web-server-hono/served-folder.js";

/** What the route serves with. The storage keeps the files. */
type TArtifactRoutes = Pick<TAddressRoutes, "getWorld" | "webserver"> & { storage: Pick<AStorage, "readArtifact"> };

/** Mounts the route of the instance's artifacts on its server. */
export const serveArtifactRoute = (routes: TArtifactRoutes): void =>
	mountAddress(routes, `${ARTIFACTS_PATH}*`, "The file of an artifact a step captured, such as a screenshot", (c) => {
		c.header("Vary", PRESENTED_REQUEST_HEADERS.join(", "));
		return orFailure(routes, c, async () => {
			const path = new URL(c.req.url).pathname.slice(ARTIFACTS_PATH.length);
			const artifact = await readableArtifact(routes.getWorld().shared.getStore(), path);
			const contents = artifact === undefined ? undefined : routes.storage.readArtifact(path);
			if (artifact === undefined || contents === undefined) return refusalResponse(c, 404, NO_ARTIFACT_REFUSAL);
			// A file opened by its address doesn't run a script on the origin that holds a page's key.
			c.header(POLICY_HEADER, ARTIFACT_POLICY);
			c.header("Cache-Control", CACHED.unkept);
			if (artifact.mediaType !== undefined) c.header("Content-Type", artifact.mediaType);
			return c.body(Uint8Array.from(contents));
		});
	});
