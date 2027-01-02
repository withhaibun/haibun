/** The lists of a view that a reader opens and closes: which are open, by the keys the view stores, and how each is drawn. A list a reader did neither to is open where it is short. */
import { html, type TemplateResult } from "lit";
import type { TPageConcern } from "../../domains/concern-targets.js";
import { disclosure, listWith } from "./styles.js";

/** The keys of the lists a reader opened and of those they closed, as a view stores them. */
type TListsPressed = { readonly opened: string[]; readonly closed: string[] };

/** The most entries a list opens with before a reader opens or closes it: a longer one stays closed until a reader opens it, or opens what it holds. */
export const LIST_OPEN_AT = 12;

export class OpenLists {
	/** `pressed` returns the keys the view holds, and `store` keeps new ones and draws the view again. */
	constructor(
		private readonly pressed: () => TListsPressed,
		private readonly store: (pressed: TListsPressed) => void,
	) {}

	/** Whether the list `key` is open. One the reader neither opened nor closed is as `unpressed` states. */
	isOpen(key: string, unpressed: boolean): boolean {
		const { opened, closed } = this.pressed();
		return opened.includes(key) || (unpressed && !closed.includes(key));
	}

	/** Holds the list `key` as the reader left it. */
	keep(key: string, open: boolean): void {
		const { opened, closed } = this.pressed();
		this.store({ opened: listWith(opened, key, open), closed: listWith(closed, key, !open) });
	}

	/** Opens each list of `keys`. */
	open(keys: readonly string[]): void {
		const { opened, closed } = this.pressed();
		this.store({ opened: [...new Set([...opened, ...keys])], closed: closed.filter((key) => !keys.includes(key)) });
	}
}

/** A list as a view states it: its key, its name, how many it holds, the tally of their states, and its page target. */
export type TOpenList = { readonly key: string; readonly name: string | TemplateResult; readonly count: number; readonly tally?: string; readonly concern?: TPageConcern };

/** Returns the list `stated` of `lists`, whose `body` is drawn while it is open. */
export function openListTpl(lists: OpenLists, { key, name, count, tally, concern }: TOpenList, body: () => TemplateResult): TemplateResult {
	const open = lists.isOpen(key, count <= LIST_OPEN_AT);
	return disclosure(name, open ? body() : html``, open, { count, tally, concern, onToggle: (opens) => lists.keep(key, opens) });
}
