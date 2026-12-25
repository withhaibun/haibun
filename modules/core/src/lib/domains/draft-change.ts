/**
 * What a change of a draft's text states, read from its octets before it is applied (collab-crdt.md). A change is a Yjs update, in version 1 of
 * its encoding: the pieces of text one client wrote, each beside the characters it was typed next to, and the characters it deleted.
 *
 * Yjs applies what an update states without asking who wrote it. Where two updates state pieces of one client, it keeps those it reads
 * first, and a piece is placed by a search past the pieces beside it, so an update of many pieces takes a time that grows as the square of
 * their count. A change is therefore admitted only where each of its pieces is of the one client that its record's id names, and
 * its count is within a bound. Reading it takes a time that grows as its size.
 */
import { sha256 } from "@noble/hashes/sha2.js";

/** The name of the text in a draft's document. */
export const DRAFT_TEXT = "text";

/** The octets of a change, the client that made it, how many pieces and deletions it states, and how many characters the client wrote, the deleted ones among
 *  them. */
export type TDraftChange = { readonly octets: Uint8Array; readonly client: number; readonly changes: number; readonly written: number };

// C-DECISION: an update's client is named by its record's id, the nonce its writer chose, and not by its writer's key. The page doesn't know the principal a store will state
// for its call, and needs no such name: a store holds one record of an id and refuses a change of it (`writtenOnce`), so no two updates that a page
// reads state one client, whoever wrote them, and a writer can't take the client of an update that another wrote. A writer can find two ids that name one
// client by trying about 2^27 of them, so a page leaves out both such updates (`sharedState`).
/** Returns the client that `named` names, such as the id of the record that holds the client's change: the first 53 bits of its SHA-256, the most a number
 *  holds exactly. */
export function draftClientOf(named: string): number {
	const digest = new DataView(sha256(new TextEncoder().encode(named)).buffer);
	return digest.getUint32(0) * 2 ** 21 + (digest.getUint32(4) >>> 11);
}

/** What the lowest five bits of a piece's first octet state it holds: characters that are no longer kept, characters that were deleted, or text. */
const HOLDS = { collected: 0, deleted: 1, text: 4 } as const;
/** The bits of a piece's first octet: whether it states the character before it, the one after it, and a name under which its parent holds it. */
const STATES = { before: 0x80, after: 0x40, name: 0x20, holds: 0x1f } as const;

/** Why a change of another client than its record names is refused. */
export const ANOTHERS_CLIENT = "it writes as another client than its record names";

/** The refusal of octets that aren't a change of a draft's text. */
class NotAChange extends Error {}
const refuseUnless = (holds: boolean, detail: string): void => {
	if (!holds) throw new NotAChange(detail);
};

/** Reads the numbers and the texts that octets state, in order. */
class OctetReader {
	#at = 0;
	readonly #utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

	constructor(private readonly octets: Uint8Array) {}

	get ended(): boolean {
		return this.#at === this.octets.length;
	}

	octet(): number {
		const octet = this.octets[this.#at++];
		if (octet === undefined) throw new NotAChange("it ends within a value");
		return octet;
	}

	/** A number of seven bits an octet, the lowest first. */
	number(): number {
		for (let [value, place] = [0, 1]; ; place *= 2 ** 7) {
			const octet = this.octet();
			value += (octet & 0x7f) * place;
			refuseUnless(Number.isSafeInteger(value), "it states a number that is too large");
			if (octet < 0x80) return value;
		}
	}

	/** A number of characters, of which a change states one or more. */
	count(): number {
		const count = this.number();
		refuseUnless(count > 0, "it states a piece without characters");
		return count;
	}

	text(): string {
		const length = this.number();
		const octets = this.octets.subarray(this.#at, (this.#at += length));
		refuseUnless(octets.length === length, "it ends within a text");
		return this.#utf8.decode(octets);
	}
}

/** Reads one piece of `client`, whose characters before it number `written`, and returns how many characters it holds. */
function pieceLength(read: OctetReader, client: number, written: number): number {
	const first = read.octet();
	const holds = first & STATES.holds;
	if (holds === HOLDS.collected) return read.count();
	refuseUnless((first & STATES.name) === 0, "it changes more than the text");
	const beside = [STATES.before, STATES.after].filter((stated) => (first & stated) !== 0);
	for (const _ of beside) {
		const [of, clock] = [read.number(), read.number()];
		refuseUnless(of !== client || clock < written, "it states a character beside one that isn't written yet");
	}
	// A piece beside another is in the text that one is in. One beside none names the text.
	if (beside.length === 0) refuseUnless(read.number() === 1 && read.text() === DRAFT_TEXT, "it changes another part of the document than the text");
	if (holds === HOLDS.deleted) return read.count();
	refuseUnless(holds === HOLDS.text, "it writes something that isn't text");
	const { length } = read.text();
	refuseUnless(length > 0, "it states a piece without characters");
	return length;
}

/** Reads a change of the client `client`, of at most `most` pieces and deletions. */
function read(octets: Uint8Array, client: number, most: number): TDraftChange {
	const reader = new OctetReader(octets);
	const counted = (count: number, before: number): number => {
		refuseUnless(before + count <= most, `it holds more than ${most} changes`);
		return before + count;
	};
	const clients = reader.number();
	refuseUnless(clients <= 1, "it writes as more than one client");
	let [changes, written] = [0, 0];
	if (clients === 1) {
		changes = counted(reader.number(), changes);
		refuseUnless(reader.number() === client, ANOTHERS_CLIENT);
		refuseUnless(reader.number() === 0, "it leaves out what its client wrote first");
		for (let piece = 0; piece < changes; piece++) written += pieceLength(reader, client, written);
		refuseUnless(Number.isSafeInteger(written), "it states a number that is too large");
	}
	for (let deleting = reader.number(); deleting > 0; deleting--) {
		const of = reader.number();
		const ranges = reader.number();
		changes = counted(ranges, changes);
		for (let range = 0; range < ranges; range++) {
			const end = reader.number() + reader.count();
			refuseUnless(of !== client || end <= written, "it deletes a character that its client didn't write");
		}
	}
	refuseUnless(reader.ended, "it holds more than one change");
	refuseUnless(changes > 0, "it changes nothing");
	return { octets, client, changes, written };
}

/** Returns the change `octets` state where each piece in it is of `client` and it holds at most `most` changes, or why it isn't one. */
export function draftChangeIn(octets: Uint8Array, client: number, most: number): TDraftChange | { readonly refused: string } {
	try {
		return read(octets, client, most);
	} catch (err) {
		// A text that isn't UTF-8 is a TypeError. Each other refusal is the reader's.
		if (err instanceof NotAChange || err instanceof TypeError) return { refused: err.message };
		throw err;
	}
}
