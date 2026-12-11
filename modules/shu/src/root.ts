/**
 * Serving's composition root: the bundles the steppers serve, how a report's payload is gzipped, the file a report is written to,
 * and how a peer's graph is opened.
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { endpointFetch } from "@haibun/core/lib/transport/adapters/endpoint-fetch.js";
import { currentVersion } from "@haibun/core/lib/adapters/current-version.js";
import { bundleFile } from "./adapters/bundle-file.js";
import { reportFile } from "./adapters/report-file.js";
import { RemoteGraphSource } from "./adapters/remote-graph-source.js";
import { gzipText } from "./adapters/gzip-text.js";
import type { TBundleFile, TGzipText, TOpenPeerGraphSource, TReportFile } from "./ports.js";

/** The bundles under `build/`, one reader for the process. */
export const servedBundles: TBundleFile = bundleFile();

/** The bundles in a deployment's own build, from the module path its PAGE_BUNDLES option names, resolved from the working directory. */
export const deploymentBundles = (modulePath: string): TBundleFile => bundleFile(dirname(createRequire(join(process.cwd(), "shu-stepper")).resolve(modulePath)));

/** The version of the page the steppers serve: haibun's, at which its modules release together. */
export const servedVersion = currentVersion;

/** Gzips a compressed report's payload off the event loop. */
export const reportGzip: TGzipText = gzipText;

/** Where a report is written. */
export const reportWriter: TReportFile = reportFile();

/** Opens a peer's graph source over RPC. */
export const openPeerGraphSource: TOpenPeerGraphSource = (url, sign, calls) =>
	new RemoteGraphSource({ url, sign, calls, fetchImpl: endpointFetch(url, "the peer a federate step states") });

/** The ports of a read of task states over the world's store, for the graph a page reads. */
export { taskStatesPorts } from "@haibun/core/lib/records/root.js";
