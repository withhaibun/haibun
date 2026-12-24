/**
 * Reads a page setting that another element stores, and follows each change of it. A view that windows its reads holds
 * one for the window size, which `<shu-window-size>` stores, and reads again when the reader chooses another size.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { z } from "zod";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { pagePreferences, reportToRun } from "../root.js";
import { PAGE_SETTING_KEY } from "../domains/settings.js";
import { storedFieldsDiscarded } from "../derivations/settings.js";

/** Removes and reports the fields stored for the instance `key` of `tag`, which its schema refused with `error`. */
export function discardStoredFields(tag: string, key: string | null, error: z.ZodError): void {
	if (key !== null) pagePreferences().forget(tag, key);
	reportToRun("warn", "stored-fields", storedFieldsDiscarded(tag, errorDetail(error)));
}

// U-DECISION: a stored choice its schema refuses is one an earlier version of the page stored, which a reader can't correct, so it is removed
// rather than refused: a refusal would keep a view, or the whole page, from opening until the reader edits the browser's storage.
/** Returns the fields stored for the instance `key` of `tag` as `schema` parses them, each one it didn't store as `initial` holds it. Fields that the
 *  schema refuses are discarded, and the read returns `initial`. */
export function readStoredFields<T extends object>(tag: string, key: string, schema: z.ZodType<T>, initial: T): T {
	const stored = pagePreferences().read(tag, key);
	if (stored === undefined) return initial;
	const parsed = schema.safeParse({ ...initial, ...stored });
	if (parsed.success) return parsed.data;
	discardStoredFields(tag, key, parsed.error);
	return initial;
}

/** Returns the page setting `tag` stored, or `initial`. The page's start reads the theme through it, before an element connects. */
export const readSetting = <T extends object>(tag: string, schema: z.ZodType<T>, initial: T): T => readStoredFields(tag, PAGE_SETTING_KEY, schema, initial);

/** Stores `fields` for the instance `key` of `tag`. A view stores a choice another element of the page reads through it,
 *  as a column pane stores whether its view's controls show. */
export const storeFields = (tag: string, key: string, fields: Record<string, unknown>): void => pagePreferences().write(tag, key, () => fields);

/** Returns the fields stored for the instance `key` of `tag`, or undefined where the page doesn't store them. */
export const storedFields = (tag: string, key: string): Record<string, unknown> | undefined => pagePreferences().read(tag, key);

export class SettingController<T extends object> implements ReactiveController {
	#value: T;
	#stopWatching: (() => void) | undefined;

	/** `tag` is the element that stores the setting, `schema` parses its stored fields, `initial` is the setting where the
	 *  element didn't store it, and `changed` runs on each change after the host's first connection. */
	constructor(
		private readonly host: ReactiveControllerHost,
		private readonly tag: string,
		private readonly schema: z.ZodType<T>,
		private readonly initial: T,
		private readonly changed: (value: T) => void,
	) {
		this.#value = this.#read();
		host.addController(this);
	}

	#read(): T {
		return readSetting(this.tag, this.schema, this.initial);
	}

	get value(): T {
		return this.#value;
	}

	hostConnected(): void {
		this.#value = this.#read();
		this.#stopWatching = pagePreferences().watch(this.tag, PAGE_SETTING_KEY, () => {
			this.#value = this.#read();
			this.host.requestUpdate();
			this.changed(this.#value);
		});
	}

	hostDisconnected(): void {
		this.#stopWatching?.();
		this.#stopWatching = undefined;
	}
}
