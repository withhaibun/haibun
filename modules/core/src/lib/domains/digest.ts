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
/** The part of a feature's digest that holds the content digest of its file, where its config shares state only through waypoints. */
export const FEATURE_SOURCE = "source";
/** The part of an actuality's digest that holds the paths of its feature files, where its config shares state only through waypoints, so
 *  a feature added or removed runs the config whole. */
export const FEATURE_FILES = "feature files";

/** A waypoint a level reached: its key, the line that names its head, and the verdict its proof gave. */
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
