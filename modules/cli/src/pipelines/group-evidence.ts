/**
 * A group's evidence in its repository's store of records, or in the own store of a process that records the runs it starts: the
 * verification of its dependencies with what the store holds of its last actuality under the same conditions on this machine, and the
 * changes a launcher and a note make to that evidence. A read opens the repository's store read-only, and a checkout without a store holds
 * no evidence, so neither a read nor a change creates one.
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import { evidenceStoreOver, forgetConfig, forgetLatest, recordedEvidence, stateExternal } from "@haibun/core/lib/actuality/pipelines/recorded-evidence.js";
import { RecordedEvidenceSchema } from "@haibun/core/lib/actuality/domains/recorded-evidence.js";
import type { TCliPorts } from "../ports.js";
import { CONFIG_JSON } from "./specl.js";

/** The ports a group's evidence is read and changed through: its verification, its repository's store, and the origins its records name.
 *  A process that records the runs it starts in its own store states that store as `ownEvidence`, and their evidence is read and changed
 *  there alone, in place of the repository's store. */
export type TEvidencePorts = Pick<TCliPorts, "fs" | "actualities" | "recordsStore" | "resolveOrigin"> & { readonly ownEvidence?: IQuadStore };

/** A verification of a group's dependencies, with what the store held of its conditions as it was read. */
type TVerification = NonNullable<Awaited<ReturnType<TEvidencePorts["actualities"]["verificationOf"]>>>;

/** Runs `use` with the store of a config's evidence: the process's own where the ports state one, else the repository's store `file`, opened
 *  read-only where `readOnly` states it and closed once `use` ends. Returns undefined without opening it where the file doesn't exist. */
async function inEvidenceStore<T>(ports: TEvidencePorts, file: string, readOnly: boolean, use: (store: IQuadStore) => Promise<T>): Promise<T | undefined> {
	if (ports.ownEvidence !== undefined) return await use(ports.ownEvidence);
	if (!ports.fs.existsSync(file)) return undefined;
	const layer = ports.recordsStore(file, readOnly);
	try {
		return await use(evidenceStoreOver(layer, ports.resolveOrigin));
	} finally {
		layer.close?.();
	}
}

/** Returns the verification of a group's dependencies under `input`, with the evidence its repository's store holds of the group's last
 *  actuality under those conditions on this machine, or undefined where its dependencies can't be read. The verification is a handoff
 *  between processes, so it carries the evidence in the form the handoff's schema states. */
export async function verifiedWithEvidence(
	ports: TEvidencePorts,
	...[input, hashed]: Parameters<TEvidencePorts["actualities"]["verificationOf"]>
): Promise<TVerification | undefined> {
	const v = await ports.actualities.verificationOf(input, hashed);
	if (v === undefined) return undefined;
	const recorded = await inEvidenceStore(ports, v.store, true, (store) => recordedEvidence(store, v, ports.actualities.selectedOf(v)));
	return recorded === undefined ? v : { ...v, recorded: RecordedEvidenceSchema.parse(recorded) };
}

/** Clears the digests of the group's last actuality under `v`'s conditions on this machine, so it isn't evidence about the state: its
 *  dependencies changed while it ran. */
export const forgetOutcome = async (ports: TEvidencePorts, v: TVerification): Promise<void> =>
	void (await inEvidenceStore(ports, v.store, false, (store) => forgetLatest(store, v)));

/** States the digest of each directory the steppers keep outside the repository, as `v` reads them once an actuality ended, on the group's
 *  last actuality under `v`'s conditions on this machine. The directories change while features run, so the record states them as the
 *  actuality left them. */
export const recordExternal = async (ports: TEvidencePorts, v: TVerification): Promise<void> =>
	void (await inEvidenceStore(ports, v.store, false, (store) => stateExternal(store, v, v.external)));

/** Clears what the evidence's store holds of the actualities of the config in `configDir` of the features `filter` selects, so they run
 *  again in any state, and the features that read what they wrote. Without a filter, it clears each actuality's digests, so every feature
 *  runs again. */
export async function forgetOutcomes(ports: TEvidencePorts, configDir: string, filter?: string): Promise<void> {
	const config = pathToFileURL(path.join(configDir, CONFIG_JSON)).href;
	const selects = filter === undefined ? undefined : ports.actualities.selectorOf(filter);
	if (ports.ownEvidence !== undefined) return await forgetConfig(ports.ownEvidence, config, selects);
	const store = await ports.actualities.recordsStoreAt(configDir);
	if (store === undefined) return;
	await inEvidenceStore(ports, store, false, (opened) => forgetConfig(opened, config, selects));
}
