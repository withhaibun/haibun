/**
 * The octets of a change of a draft's text, as a test states them: the changes a page writes, and those only another program would (`draft-change.ts`).
 */
import { base64url } from "../domains/base64.js";
import { DRAFT_TEXT, draftClientOf } from "../domains/draft-change.js";

/** A character of a draft: the client that wrote it, and its place among the characters that client wrote. */
type TCharacter = readonly [client: number, clock: number];
/** A piece of text beside the characters it names. */
export type TStatedPiece = { readonly text: string; readonly before?: TCharacter; readonly after?: TCharacter };
/** The characters of `client` that a change deletes, from `clock` on. The deletions of one change are of one client. */
export type TStatedDeletion = { readonly client: number; readonly clock: number; readonly length: number };

const numberOctets = (value: number): number[] => (value < 0x80 ? [value] : [(value % 0x80) | 0x80, ...numberOctets(Math.floor(value / 0x80))]);
const textOctets = (text: string): number[] => {
	const octets = [...new TextEncoder().encode(text)];
	return [...numberOctets(octets.length), ...octets];
};

/** Returns the octets in which `client` writes `pieces`, the first of them its `clock`th character, and deletes `deletions`, each as its own range. */
export function statedChange(client: number, pieces: readonly TStatedPiece[], deletions: readonly TStatedDeletion[], clock: number): Uint8Array {
	const written = pieces.flatMap(({ text, before, after }) => {
		const beside = [before, after].flatMap((character) => character ?? []).flatMap(numberOctets);
		const parent = beside.length === 0 ? [1, ...textOctets(DRAFT_TEXT)] : [];
		return [4 | (before === undefined ? 0 : 0x80) | (after === undefined ? 0 : 0x40), ...beside, ...parent, ...textOctets(text)];
	});
	const structs = pieces.length === 0 ? [0] : [1, ...numberOctets(pieces.length), ...numberOctets(client), ...numberOctets(clock), ...written];
	const [first] = deletions;
	const ranges = deletions.flatMap(({ clock: from, length }) => [from, length].flatMap(numberOctets));
	return Uint8Array.from([...structs, ...(first === undefined ? [0] : [1, ...numberOctets(first.client), ...numberOctets(deletions.length), ...ranges])]);
}

/** Returns the `update` field of the record `id`, whose change writes `text`. */
export const updateWriting = (id: string, text: string): string => base64url(statedChange(draftClientOf(id), [{ text }], [], 0));

/** Two ids of updates that name one client, which a search of two minutes found. */
export const CLASHING_NONCES = ["1a9652bdbc5fa9", "1ab40add089745"] as const;
