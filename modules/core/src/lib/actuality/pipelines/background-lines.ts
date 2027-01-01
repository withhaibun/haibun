/**
 * The lines a config's backgrounds expand to, as a store of records holds them: one record for each config and options, which states the
 * digest of the sources the backgrounds were loaded from and the digest of their lines. A reader whose sources hold that digest takes the
 * lines' digest from the record in place of loading the backgrounds.
 */
import { runEngineWrite } from "../../records/domains/engine-writes.js";
import { Access, AccessQuery } from "../../domains/access-levels.js";
import { contentAddress } from "../../domains/content-address.js";
import { BACKGROUND_LINES_LABEL } from "../../domains/record-labels.js";
import { curieOf, NODE_KEY } from "../../records/domains/unit.js";
import { recordsNamed } from "../../records/pipelines/record-reads.js";
import type { IQuadStore } from "../../steps/ports.js";
import { BACKGROUND_LINES_FIELD, BackgroundLinesSchema } from "../domains/trace-records.js";

/** The backgrounds a record names: their config by the id of its test subject, and the digest of the options and environment they load under. */
export type TBackgroundsKey = { config: string; options: string };

/** The id of the record of the backgrounds `key` names, so a later load under the same config and options replaces it. */
export const backgroundLinesId = ({ config, options }: TBackgroundsKey): string => contentAddress(BACKGROUND_LINES_LABEL, [config, options]);

/** Returns the digest of the lines `store` holds of the backgrounds `key` names, where it holds them as loaded from sources at the digest
 *  `sources`, and undefined where it holds none or holds them from other sources. */
export async function heldBackgroundLines(store: IQuadStore, key: TBackgroundsKey, sources: string): Promise<string | undefined> {
	const name = { label: BACKGROUND_LINES_LABEL, id: backgroundLinesId(key) };
	const held = (await recordsNamed(store, [name], AccessQuery.all)).get(curieOf(name));
	if (held === undefined) return undefined;
	const record = BackgroundLinesSchema.parse(held);
	return record[BACKGROUND_LINES_FIELD.sources] === sources ? record[BACKGROUND_LINES_FIELD.digest] : undefined;
}

/** States in `store` that the backgrounds `key` names, loaded from sources at the digest `sources`, expand to lines of the digest
 *  `digest`, as read at `at` (an ISO time), in place of what the store held of them. */
export async function holdBackgroundLines(store: IQuadStore, key: TBackgroundsKey, sources: string, digest: string, at: string): Promise<void> {
	const node = {
		[NODE_KEY.type]: BACKGROUND_LINES_LABEL,
		[BACKGROUND_LINES_FIELD.id]: backgroundLinesId(key),
		[BACKGROUND_LINES_FIELD.config]: key.config,
		[BACKGROUND_LINES_FIELD.options]: key.options,
		[BACKGROUND_LINES_FIELD.sources]: sources,
		[BACKGROUND_LINES_FIELD.digest]: digest,
		[BACKGROUND_LINES_FIELD.generatedAtTime]: at,
		accessLevel: Access.confidential,
	};
	await runEngineWrite(() => store.merge(node));
}
