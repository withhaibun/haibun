/**
 * The files port a storage publishes for the FilePath domain's property readers, held on `world.runtime` under
 * `STORAGE_FILES`, the way the graph stepper holds the graph store.
 */
import type { TWorld } from "../actuality/domains/world.js";
import { CausedRefusal } from "../transport/domains/rpc-wire.js";
import { capabilityAllows, NamedActionSchema, widening } from "./actions.js";
import { inCall } from "./capability-context.js";

/** The runtime key of the files port a storage publishes. */
export const STORAGE_FILES = "storage-files";

/** The action a read of the host's files takes, through a storage's step or a FilePath's property. */
// C-DECISION: a storage reads any path its process can read, such as a key or a file of credentials, so a grant to read records at any level
// doesn't include it. A feature the instance runs holds it, as it holds every action, and a caller holds it only where a delegation names it.
export const READ_FILES_ACTION = NamedActionSchema.parse("Storage:files.read");

/** What the FilePath property readers need of a storage's files. A storage's port satisfies it structurally. */
type TStorageFilesPort = { readFile(path: string, coding?: string): string | Buffer; lstatToIFile(file: string): Promise<{ size: number }>; exists(path: string): boolean };

/** The refusal of reading `path` where no storage stepper is loaded, with what to run to load one. */
export const storageMissingRefusal = (path: unknown): string =>
	`${String(path)} can't be read because no storage stepper is loaded. Run a feature whose steppers include a storage.`;

/** The files of the storage actuality loaded, for the call in progress. Throws where the call's caller doesn't hold the read of the host's files,
 *  and, naming what to run, where actuality loaded a feature without a storage. */
export function storageFilesOf(world: TWorld, path: unknown): TStorageFilesPort {
	const call = inCall();
	if (call !== undefined && !capabilityAllows(call.held, READ_FILES_ACTION)) {
		const { refused, remedy } = widening(READ_FILES_ACTION);
		throw new CausedRefusal(refused, remedy);
	}
	const files = (world.runtime as Record<string, unknown>)[STORAGE_FILES] as TStorageFilesPort | undefined;
	if (files === undefined) throw new Error(storageMissingRefusal(path));
	return files;
}
