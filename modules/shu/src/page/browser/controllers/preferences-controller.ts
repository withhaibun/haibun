/**
 * Stores the fields an element names in `persistFields` through the page's preferences, under its tag and its instance's
 * key. Connection and identity changes restore the stored fields. A change of a stored field writes them, and another
 * instance's write under the same tag and key sets them, so instances that share a key show the same choices.
 */
import type { ReactiveController, ReactiveControllerHost } from "lit";
import { pagePreferences } from "../root.js";

/** What the controller reads of its element: its tag, its instance's key (null until the element states it), the fields
 * it stores, those fields as its state holds them, and how it sets stored fields: at its first identity (`initial`),
 * or after its identity or another instance's fields change. */
type TStoredFields = {
	tag: string;
	key(): string | null;
	names: readonly string[];
	fields(): Record<string, unknown>;
	restore(fields: Record<string, unknown>, initial: boolean): void;
};

export class PreferencesController implements ReactiveController {
	#restored = false;
	#connected = false;
	#key: string | null = null;
	#initialFields: Record<string, unknown> | undefined;
	#writing = false;
	/** Whether a stored field changed before the first connection restored the stored fields. The write waits for the
	 *  restore, so it writes the restored fields with the changed ones. */
	#changedBeforeRestore = false;
	#stopWatching: (() => void) | undefined;

	constructor(
		host: ReactiveControllerHost,
		private readonly stored: TStoredFields,
	) {
		host.addController(this);
	}

	/** Binds the element's stored fields once it is on the page, and restores them under its key. The element calls it after each of
	 *  its controllers connected, so a key a controller reads, such as a scope a context provides, holds before the restore. */
	connect(): void {
		this.#connected = true;
		if (this.#initialFields === undefined) this.#initialFields = this.stored.fields();
		this.#bind();
	}

	hostUpdate(): void {
		if (this.#connected && this.stored.key() !== this.#key) this.#bind();
	}

	#bind(): void {
		const key = this.stored.key();
		this.#stopWatching?.();
		this.#stopWatching = undefined;
		const changedKey = key !== this.#key;
		this.#key = key;
		if (this.stored.names.length === 0 || key === null) return;
		if (!this.#restored || changedKey) {
			const initial = !this.#restored;
			if (!initial) {
				if (this.#initialFields === undefined) throw new Error(`the preferences for <${this.stored.tag}> don't hold the fields from its first connection`);
				this.#restore(this.#initialFields, false);
			}
			this.#restored = true;
			const saved = pagePreferences().read(this.stored.tag, key);
			if (saved) this.#restore(saved, initial);
			if (this.#changedBeforeRestore) {
				this.#changedBeforeRestore = false;
				this.#write(key);
			}
		}
		this.#stopWatching = pagePreferences().watch(this.stored.tag, key, (fields) => {
			if (!this.#writing && fields) this.#restore(fields, false);
		});
	}

	hostDisconnected(): void {
		this.#connected = false;
		this.#stopWatching?.();
		this.#stopWatching = undefined;
	}

	/** Writes the stored fields where `changed` names one of them. */
	changed(changed: readonly string[]): void {
		if (!changed.some((field) => this.stored.names.includes(field))) return;
		if (!this.#restored) {
			this.#changedBeforeRestore = true;
			return;
		}
		const key = this.stored.key();
		if (this.#connected && key !== this.#key) {
			const fields = this.stored.fields();
			this.#bind();
			this.#restore(Object.fromEntries(changed.filter((field) => this.stored.names.includes(field)).map((field) => [field, fields[field]])), false);
		}
		if (key !== null) this.#write(key);
	}

	#write(key: string): void {
		const fields = this.stored.fields();
		this.#writing = true;
		try {
			pagePreferences().write(this.stored.tag, key, () => fields);
		} finally {
			this.#writing = false;
		}
	}

	/** Returns the fields stored under the instance's key, none where the element has no key or the page doesn't store them. */
	saved(): Record<string, unknown> {
		const key = this.stored.key();
		return (key === null ? undefined : pagePreferences().read(this.stored.tag, key)) ?? {};
	}

	/** Removes the instance's stored fields. A view the reader closes calls it, so the next view under its key opens with
	 *  its initial state. A view that is removed and returns, as on a reload, doesn't. */
	forget(): void {
		const key = this.stored.key();
		if (key !== null) pagePreferences().forget(this.stored.tag, key);
	}

	#restore(saved: Record<string, unknown>, initial: boolean): void {
		this.stored.restore(Object.fromEntries(this.stored.names.filter((name) => name in saved).map((name) => [name, saved[name]])), initial);
	}
}
