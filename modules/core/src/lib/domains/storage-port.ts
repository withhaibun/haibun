/**
 * The files port a storage publishes for the FilePath domain's property readers, held on `world.runtime` under
 * `STORAGE_FILES`, the way the graph stepper holds the graph store.
 */
import { NamedActionSchema } from "./actions.js";

/** The runtime key of the files port a storage publishes. */
export const STORAGE_FILES = "storage-files";

/** The action a read of the host's files takes, through a storage's step or a FilePath's property. */
// C-DECISION: a storage reads any path its process can read, such as a key or a file of credentials, so a grant to read records at any level
// doesn't include it. A feature the instance runs holds it, as it holds every action, and a caller holds it only where a delegation names it.
export const READ_FILES_ACTION = NamedActionSchema.parse("Storage:files.read");

/** The action a write of a file on the host takes, beside the action of the step that makes what is written. */
export const WRITE_FILES_ACTION = NamedActionSchema.parse("Storage:files.write");

/** What the FilePath property readers need of a storage's files. A storage's port satisfies it structurally. */
export type TStorageFilesPort = { readFile(path: string, coding?: string): string | Buffer; lstatToIFile(file: string): Promise<{ size: number }>; exists(path: string): boolean };

/** The refusal of reading `path` where no storage stepper is loaded, with what to run to load one. */
export const storageMissingRefusal = (path: unknown): string =>
	`${String(path)} can't be read because no storage stepper is loaded. Run a feature whose steppers include a storage.`;
