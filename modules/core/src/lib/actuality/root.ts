/**
 * The composition root of actuality: the clock that times its events and its records, the source of its features, and the
 * resolution of where each domain was declared.
 */
import type { TClock, TFeatureSource } from "./ports.js";
import type { TResolveOrigin } from "../domains/declared-at.js";
import type { THostPaths } from "../domains/confine-path.js";
import { hostPaths } from "../adapters/host-paths.js";
import { resolveOrigin } from "../adapters/source-files.js";
import { systemClock } from "./adapters/system-clock.js";
import { nodeFeatureFiles } from "./adapters/feature-files.js";

/** The clock of actuality's events and records: this process's clock. */
export const actualityClock = (): TClock => systemClock;

/** The source of actuality's features: this process's file system. */
export const featureSource = (): TFeatureSource => nodeFeatureFiles;

/** Resolves where declareDomain was called to the module's source, as its package names it: this process's sources and their maps. */
export const declarationOrigins = (): TResolveOrigin => resolveOrigin;

/** The host's entries, by which a path a caller states is judged: this process's file system. */
export const hostEntries = (): THostPaths => hostPaths;
