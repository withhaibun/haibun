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

/** The action a write of a file on the host takes, beside the action of the step that makes what is written. */
export const WRITE_FILES_ACTION = NamedActionSchema.parse("Storage:files.write");

/** Throws where the call in progress has a caller that doesn't hold `action`, which only some calls of a step require, as an argument of the
 *  call determines: a page's address that opens a file, or a directory git doesn't track. A step every call of which requires the action
 *  states it in `alsoRequires`, which the gate reads. `why`, where it is stated, is what the refusal says of the call. */
export function requireHeld(action: typeof READ_FILES_ACTION | typeof WRITE_FILES_ACTION, why?: string): void {
	const call = inCall();
	if (call === undefined || capabilityAllows(call.held, action)) return;
	const { refused, remedy } = widening(action);
	throw new CausedRefusal(refused, remedy, why);
}

/** What the FilePath property readers need of a storage's files. A storage's port satisfies it structurally. */
type TStorageFilesPort = { readFile(path: string, coding?: string): string | Buffer; lstatToIFile(file: string): Promise<{ size: number }>; exists(path: string): boolean };

/** The refusal of reading `path` where no storage stepper is loaded, with what to run to load one. */
export const storageMissingRefusal = (path: unknown): string =>
	`${String(path)} can't be read because no storage stepper is loaded. Run a feature whose steppers include a storage.`;

/** The files of the storage actuality loaded, for the call in progress. Throws where the call's caller doesn't hold the read of the host's files,
 *  and, naming what to run, where actuality loaded a feature without a storage. */
export function storageFilesOf(world: TWorld, path: unknown): TStorageFilesPort {
	requireHeld(READ_FILES_ACTION);
	const files = (world.runtime as Record<string, unknown>)[STORAGE_FILES] as TStorageFilesPort | undefined;
	if (files === undefined) throw new Error(storageMissingRefusal(path));
	return files;
}
