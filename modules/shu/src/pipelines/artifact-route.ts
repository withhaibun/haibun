/**
 * The route that serves an artifact's file at the address of its artifact path, `/artifacts/<actuality>/<path>`. It reads the Artifact record
 * that names the path, as the reader the request proves, and serves the file that record names. So a reader is served the files of the records
 * it may read and no other file, whichever actuality saved it. A path no record names and one whose record its reader may not read have one
 * response, so a request doesn't show which of them it named.
 */
import * as z from "zod";
import { mountAddress, orFailure, refusalResponse, type TAddressRoutes } from "./address-reads.js";
import { CACHED } from "./served-asset.js";
import { READS_THE_RUNS_ARTIFACTS } from "@haibun/core/lib/domains/actions.js";
import { VERDICT } from "@haibun/core/lib/domains/protocol.js";
import { AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { ARTIFACT_POLICY, RUN_ARTIFACT_FIELD, RUN_ARTIFACT_LABEL } from "@haibun/core/lib/domains/run-artifact.js";
import { ARTIFACTS_PATH } from "@haibun/core/lib/domains/served-paths.js";
import { GraphQuerySchema, pageBound } from "@haibun/core/lib/quad-types.js";
import { equalTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { requestRemedy } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import type { AStorage } from "@haibun/domain-storage/domains/storage.js";
import { PRESENTED_REQUEST_HEADERS } from "@haibun/web-server-hono/domains/web-server.js";
import { POLICY_HEADER } from "@haibun/web-server-hono/served-folder.js";

/** What a response says of an address that serves its reader no artifact, whichever the reason. */
export const NO_ARTIFACT_SAID = "This instance has no artifact at this address that this request may read.";

/** What the route reads of an Artifact record. */
const ServedArtifactSchema = z.object({ [RUN_ARTIFACT_FIELD.mediaType]: z.string().optional() });

/** What the route serves with: the storage that keeps the files, and `recorded`, which settles once the records of the artifacts saved so far are
 *  written, since a page is told of an artifact before its record is held. */
type TArtifactRoutes = Pick<TAddressRoutes, "getWorld" | "webserver"> & { storage: Pick<AStorage, "readArtifact">; recorded: () => Promise<unknown> };

/** Mounts the route of the instance's artifacts on its server. */
export const serveArtifactRoute = (routes: TArtifactRoutes): void =>
	mountAddress(routes, `${ARTIFACTS_PATH}*`, "The file of an artifact a step captured, such as a screenshot", (c) => {
		c.header("Vary", PRESENTED_REQUEST_HEADERS.join(", "));
		return orFailure(routes, c, async () => {
			const path = new URL(c.req.url).pathname.slice(ARTIFACTS_PATH.length);
			const artifact = await readableArtifact(routes, path);
			const contents = artifact === undefined ? undefined : routes.storage.readArtifact(path);
			if (artifact === undefined || contents === undefined)
				return refusalResponse(c, 404, { error: NO_ARTIFACT_SAID, verdict: VERDICT.refuted, remedy: requestRemedy(READS_THE_RUNS_ARTIFACTS) });
			// A file opened by its address doesn't run a script on the origin that holds a page's key.
			c.header(POLICY_HEADER, ARTIFACT_POLICY);
			c.header("Cache-Control", CACHED.unkept);
			if (artifact.mediaType !== undefined) c.header("Content-Type", artifact.mediaType);
			return c.body(Uint8Array.from(contents));
		});
	});

/** Reads an Artifact record that names `path`, as the reader the request proves, or undefined where that reader may read none. */
async function readableArtifact({ getWorld, recorded }: TArtifactRoutes, path: string): Promise<z.output<typeof ServedArtifactSchema> | undefined> {
	await recorded();
	const query = { label: RUN_ARTIFACT_LABEL, filters: equalTo({ [RUN_ARTIFACT_FIELD.path]: path }), bound: pageBound(1), skipCount: true, accessLevel: AccessQuery.all };
	const { vertices } = await getWorld().shared.getStore().readRecords(GraphQuerySchema.parse(query));
	return vertices[0] === undefined ? undefined : ServedArtifactSchema.parse(vertices[0]);
}
