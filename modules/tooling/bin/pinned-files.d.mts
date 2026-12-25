/** A file to download: its address, its path below the folder it is written in, its size and the SHA-256 of its content. */
export type TPinnedFile = { url: string; path: string; bytes: number; sha256: string };
/** Downloads each of `files` below `dir`, skips one already there with the content it states, and refuses one whose content differs. */
export function fetchPinned(dir: string, files: readonly TPinnedFile[]): Promise<void>;
/** The refusal of a download that exceeds the size its file is listed with. */
export function longerThanStated(file: TPinnedFile): string;
/** The refusal of a download of the SHA-256 `digest`, which isn't the one its file is listed with. */
export function contentDiffers(file: TPinnedFile, digest: string): string;
