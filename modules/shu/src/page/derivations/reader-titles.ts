/**
 * The title a page's reader knows a record by, where that isn't the one the record states.
 */
import { CAPABILITY_LABEL, EVERY_ACTION, readAction, writeAction } from "@haibun/core/lib/domains/actions.js";
import { VISIBILITIES } from "@haibun/core/lib/domains/access-levels.js";
import { PRINCIPAL_LABEL } from "@haibun/core/lib/domains/record-labels.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { everythingSaid } from "../../domains/guide.js";

/** How many of a key's last characters tell it from another beside a name. */
const KEY_TAIL = 6;

/** The actions at an access level, which say most of what a permission allows. */
const LEVEL_ACTIONS: ReadonlySet<string> = new Set(VISIBILITIES.flatMap((level) => [readAction(level), writeAction(level)]));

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
/** Returns the titles that the page's reader knows records by, as every surface shows them, where `knownKeys` names the keys they know. A key they know is titled by whose it is, which
 *  stands beside the name its record states, and another key's name has the end of the key beside it. A permission is titled by the levels it reads and writes at before the steps it allows, or
 *  in words where it allows every action. Any other record is titled as it states itself, by `stated`, a list by its first members and the count of the rest. */
export function readerTitles(knownKeys: () => ReadonlyMap<string, string>): (record: TRecordName, stated: TStatedTitle) => string {
	let known: ReadonlyMap<string, string> | undefined;
	return ({ label, id }, stated) => {
		if (label === PRINCIPAL_LABEL) {
			known ??= knownKeys();
			const [whose, name] = [known.get(id), stated === id ? undefined : [stated].flat().join(", ")];
			if (name === undefined || name === whose) return whose ?? id;
			return `${name} (${whose ?? id.slice(-KEY_TAIL)})`;
		}
		const members = typeof stated === "string" ? [stated] : stated;
		if (label === CAPABILITY_LABEL && members.includes(EVERY_ACTION)) return everythingSaid;
		if (typeof stated === "string") return stated;
		return listTitle(label === CAPABILITY_LABEL ? [...members].sort((a, b) => Number(LEVEL_ACTIONS.has(b)) - Number(LEVEL_ACTIONS.has(a))) : members);
	};
}

// X-DECISION: a name is a statement of whoever wrote the party's record, so a link that reads as one has the whole DID as its title, and no check of authority reads it.
/** Whether a link to the record at `address`, which its view gives the words `text`, reads as the record's title: a party's does where those are its DID, which tells a reader nothing. */
export const readsByTitle = ({ persistedAs, id }: TIndividualAddress, text: string): boolean => persistedAs === PRINCIPAL_LABEL && text === id;
