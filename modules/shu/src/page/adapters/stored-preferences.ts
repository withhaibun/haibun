/**
 * Stores elements' fields in the browser's storage of the page's origin: one item per tag, holding each instance's fields by its key. An item
 * holds at most `MAX_INSTANCES` instances, and a write removes the instances written longest ago, so a key for each opened column doesn't
 * fill the storage. An origin includes its port, so the sites at two ports of a host keep separate fields, and in another site's frame the
 * browser keys the storage to the framing site as well.
 */
// C-DECISION: the fields aren't kept in cookies. A browser sends a host's cookies with each request to each of its ports, so the layouts of
// several instances at one host added up to more than the headers a server reads, and it refused every page (HTTP 431).
import * as z from "zod";
import { jsonCarried } from "@haibun/core/lib/domains/json-text.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import type { TPreferences } from "../ports.js";

/** The prefix of each tag's item. */
const STORED_FIELDS_PREFIX = "shu-prefs-";
/** Returns the name of the item that holds the fields of `tag`'s instances. */
export const storedFieldsKey = (tag: string): string => `${STORED_FIELDS_PREFIX}${tag}`;
/** Why a page keeps what its reader chooses only until the reader leaves it. */
export const STORAGE_REFUSED_SAID =
	"This browser refuses storage to this site, so the layout and settings of this page are lost when it is closed. To keep them, allow this site to store data.";
/** The most instances a tag's item holds. */
const MAX_INSTANCES = 24;
/** The trailing pause before a write. A drag that resizes a column changes its width on each frame and writes once. */
const WRITE_PAUSE_MS = 150;

/** A tag's instances, each with its stored fields, in the order they were written. */
const InstancesSchema = z.record(z.string(), z.record(z.string(), z.unknown()));
type TInstances = z.infer<typeof InstancesSchema>;

/** What the adapter requires of a storage: the browser's, or the one a page holds itself where the browser refuses it. */
type TItems = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Returns the storage of the page's origin. Where the browser refuses it, as one that blocks a site's data does, `report` states so and the page
 *  holds the items itself until the reader leaves it. */
function itemsOf(page: Window, report: (said: string) => void): TItems {
	try {
		return page.localStorage;
	} catch (refused) {
		if (!(refused instanceof DOMException && refused.name === "SecurityError")) throw refused;
		report(STORAGE_REFUSED_SAID);
		const items = new Map<string, string>();
		return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value), removeItem: (key) => void items.delete(key) };
	}
}

/** Returns the preferences of `page`, stored for its origin. `report` receives why a page can't keep them, and what it removed. */
export function storedPreferences(page: Window, report: (said: string) => void): TPreferences {
	const items = itemsOf(page, report);
	const held = new Map<string, { timer: ReturnType<typeof setTimeout>; write: () => void; fields: () => Record<string, unknown> }>();
	const watchers = new Map<string, Set<(fields: Record<string, unknown> | undefined) => void>>();
	const idOf = (tag: string, key: string): string => JSON.stringify([tag, key]);

	/** Returns the instances a tag's item holds, and an empty record where the storage doesn't hold the item. An item that holds something other than a
	 *  record of instances, each a record of fields, is removed and reported, so the page stores the tag's fields anew. */
	const instancesOf = (tag: string): TInstances => {
		const stored = items.getItem(storedFieldsKey(tag));
		if (stored === null) return {};
		const parsed = InstancesSchema.safeParse(jsonCarried(stored));
		if (parsed.success) return parsed.data;
		items.removeItem(storedFieldsKey(tag));
		report(`the stored item ${storedFieldsKey(tag)} doesn't hold a record of each instance's fields (${errorDetail(parsed.error)}), so the page removed it.`);
		return {};
	};

	/** Writes the instance's fields at the end of its tag's item, where the newest instances are kept, and removes an item left without instances. */
	const store = (tag: string, key: string, fields: Record<string, unknown>): void => {
		const instances = instancesOf(tag);
		delete instances[key];
		if (Object.keys(fields).length > 0) instances[key] = fields;
		for (const removed of Object.keys(instances).slice(0, -MAX_INSTANCES)) delete instances[removed];
		if (Object.keys(instances).length === 0) items.removeItem(storedFieldsKey(tag));
		else items.setItem(storedFieldsKey(tag), JSON.stringify(instances));
	};

	const notify = (tag: string, key: string, fields: Record<string, unknown> | undefined): void => {
		const watching = watchers.get(idOf(tag, key));
		if (watching) for (const fn of watching) fn(fields);
	};

	const cancel = (id: string): void => {
		const pending = held.get(id);
		if (!pending) return;
		clearTimeout(pending.timer);
		held.delete(id);
	};

	const flush = (): void => {
		for (const { write } of [...held.values()]) write();
	};
	page.addEventListener("pagehide", flush);

	return {
		read: (tag, key) => {
			const pending = held.get(idOf(tag, key));
			return pending ? pending.fields() : instancesOf(tag)[key];
		},
		write: (tag, key, fields) => {
			const id = idOf(tag, key);
			cancel(id);
			const write = (): void => {
				cancel(id);
				store(tag, key, fields());
			};
			held.set(id, { timer: setTimeout(write, WRITE_PAUSE_MS), write, fields });
			notify(tag, key, fields());
		},
		forget: (tag, key) => {
			cancel(idOf(tag, key));
			store(tag, key, {});
			notify(tag, key, undefined);
		},
		flush,
		watch: (tag, key, fn) => {
			const id = idOf(tag, key);
			const watching = watchers.get(id);
			const set = watching === undefined ? new Set<(fields: Record<string, unknown> | undefined) => void>() : watching;
			watchers.set(id, set);
			set.add(fn);
			return () => set.delete(fn);
		},
	};
}
