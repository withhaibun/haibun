/**
 * The title a page's reader knows a record by, where that isn't the one the record states.
 */
import { CAPABILITY_LABEL, EVERY_ACTION, readAction, writeAction } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { PRINCIPAL_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { everythingSaid } from "../../domains/guide.js";

/** How many of a key's last characters tell it from another beside a name. */
const KEY_TAIL = 6;

/** The actions at an access level, which say most of what a permission allows. */
const LEVEL_ACTIONS: ReadonlySet<string> = new Set(Object.values(Access).flatMap((level) => [readAction(level), writeAction(level)]));

/** How many characters of a list a title states before it counts the rest. */
const LIST_CHARS = 32;
/** Returns the first of `members` as a title has room for them, at least one, with the count of the rest. */
function listTitle(members: readonly string[]): string {
	const stated = members.map((_, at) => [members.slice(0, members.length - at).join(", "), ...(at === 0 ? [] : [`+${at}`])].join(" "));
	return stated.find(({ length }) => length <= LIST_CHARS) ?? stated.at(-1) ?? "";
}

/** What a record states as its title: its words, or the members of a field that holds a list. */
export type TStatedTitle = string | readonly string[];

// X-DECISION: whoever writes a Principal's record states its name, so that name alone doesn't say whose key it is, and the end of the key is stated beside it.
/** Returns the titles that the page's reader knows records by, as every surface shows them, where `knownKeys` names the keys they know. A key they know is titled by whose it is, and another
 *  key's name has the end of the key beside it. A permission is titled by the levels it reads and writes at before the steps it allows, or in words where it allows every action. Any other
 *  record is titled as it states itself, by `stated`, a list by its first members and the count of the rest. */
export function readerTitles(knownKeys: () => ReadonlyMap<string, string>): (record: TRecordName, stated: TStatedTitle) => string {
	let known: ReadonlyMap<string, string> | undefined;
	return ({ label, id }, stated) => {
		if (label === PRINCIPAL_LABEL) {
			known ??= knownKeys();
			return known.get(id) ?? (stated === id ? id : `${[stated].flat().join(", ")} (${id.slice(-KEY_TAIL)})`);
		}
		const members = typeof stated === "string" ? [stated] : stated;
		if (label === CAPABILITY_LABEL && members.includes(EVERY_ACTION)) return everythingSaid;
		if (typeof stated === "string") return stated;
		return listTitle(label === CAPABILITY_LABEL ? [...members].sort((a, b) => Number(LEVEL_ACTIONS.has(b)) - Number(LEVEL_ACTIONS.has(a))) : members);
	};
}
