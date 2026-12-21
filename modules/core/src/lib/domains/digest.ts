/** The SHA-256 of a text or of bytes, and a level's digests: each part of what the level depends on by name, with its SHA-256. */
import { createHash } from "node:crypto";
import * as z from "zod";
import { SEQ_PATH_FIELD } from "../actuality/domains/seq-path.js";

export const sha256 = (content: string | Buffer): string => createHash("sha256").update(content).digest("hex");
export const DigestSchema = z.record(z.string(), z.string());
export type TDigest = z.infer<typeof DigestSchema>;
/** The part of a scenario's digest that holds its declared lines. */
export const DECLARED_LINES = "lines";
/** The part of a scenario's digest that holds the verdicts of the waypoints it reached, so a level whose waypoints now hold
 *  otherwise reads as changed though its lines didn't. */
export const WAYPOINT_VERDICTS = "waypoints";
/** The part of a feature's digest that holds the content digest of its file. */
export const FEATURE_SOURCE = "source";

/** The part of an actuality's digest that holds the digest of every source its features could read, each of which a feature's trace states. */
export const ACTUALITY_SOURCES = "sources";

/** The start of the key of the digest of the sources a feature's own file imports, which the feature alone reads. */
const FEATURE_IMPORTS = "imports of ";
/** The key of the digest of the sources that the file of the feature at `path` imports. */
export const featureImportsKey = (path: string): string => `${FEATURE_IMPORTS}${path}`;
/** Whether `key` names the digest of the sources a feature's file imports. */
export const isFeatureImportsKey = (key: string): boolean => key.startsWith(FEATURE_IMPORTS);

/** The start of the key of the digest of the sources one output of a browser bundle's build holds, which a feature reads where a page of
 *  its own loaded the output. */
const BUNDLE_OUTPUT = "bundle ";
/** The key of the digest of the sources of the output that a build writing to `outdir` holds `input` in, each by its path from the
 *  directory a config runs in. A build holds each input in one output, and an output's file name changes with its content, so its first
 *  input names it from one build to the next. */
export const bundleOutputKey = (outdir: string, input: string): string => `${BUNDLE_OUTPUT}${outdir}: ${input}`;
/** Whether `key` names the digest of the sources of a bundle's output. */
export const isBundleOutputKey = (key: string): boolean => key.startsWith(BUNDLE_OUTPUT);
/** The attribute of an element of a document that holds bundles within itself, in place of loading their files: the file names of those
 *  bundles, separated by spaces. A browser that opens the document reads each as loaded. */
export const INLINED_BUNDLES_ATTRIBUTE = "data-haibun-bundles";

/** The key of the digest of the lines a config's backgrounds expand to, which every feature reads: a feature's lines resolve against every
 *  background of its bases. */
export const BACKGROUND_LINES = "background lines";

/** The digest of the lines backgrounds expand to: the SHA-256 of each background's path from its base with its content, in the order read. */
export const backgroundLinesDigest = (backgrounds: readonly { path: string; content: string }[]): string =>
	sha256(backgrounds.map(({ path, content }) => JSON.stringify([path, content])).join("\n"));

/** The digest of an actuality: the SHA-256 of each source its features could read with its digest, sorted, so a record states one digest
 *  however many steppers and roots its features read. */
export const actualityDigest = (sources: TDigest): TDigest => ({
	[ACTUALITY_SOURCES]: sha256(
		Object.entries(sources)
			.map((entry) => JSON.stringify(entry))
			.sort()
			.join("\n"),
	),
});

/** A waypoint a level reached: its key, the line that names its outcome, and the verdict its proof gave. */
export type TReachedWaypoint = { key: string; verdict: string };

/** The digest of the waypoints a level reached: the SHA-256 of each key with its verdict, sorted, so the same verdicts give one digest
 *  in any order. It reads the verdicts alone, never the facts a proof read, which change with every read of a store. */
export const waypointVerdictsDigest = (reached: readonly TReachedWaypoint[]): string =>
	sha256(
		reached
			.map(({ key, verdict }) => JSON.stringify([key, verdict]))
			.sort()
			.join("\n"),
	);
/** The field of a level's record that states its digests as JSON text, so a reader selects the records of one state by it. */
export const digestFields = (digest: TDigest | undefined) => (digest === undefined ? undefined : { [SEQ_PATH_FIELD.digest]: JSON.stringify(digest) });
/** A level's digests read from the JSON text its record states. */
export const DigestTextSchema = z.preprocess((text) => JSON.parse(z.string().parse(text)), DigestSchema);
