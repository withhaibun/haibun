/** The files port a storage stepper keeps files through: a file system, or a volume in memory. */

/** A file or a directory as a storage lists it. */
export interface IFile {
	name: string;
	isDirectory: boolean;
	isFile: boolean;
	created: number;
	size: number;
}

/** The bytes of a file from `start` to `end`, both included, counted from 0. */
export type TByteRange = { start: number; end: number };

/** The reads and writes a storage stepper makes of its files. */
export type TStorageFiles = {
	readFile(path: string, coding?: BufferEncoding): string | Buffer;
	/** Returns the bytes of a file, or those of `range`, in parts as its reader takes them. The file is opened at the first part and closed at the
	 *  last, or where its reader stops, so bytes nothing reads hold no file open. */
	readBytes(file: string, range?: TByteRange): AsyncIterable<Uint8Array>;
	rm(path: string): void;
	/** Returns how many bytes a user of the host may still write on the file system that holds `path`. */
	freeBytes(path: string): number;
	/** Removes a directory that holds nothing, and returns whether it did. A directory that holds something stays. */
	rmEmptyDirectory(dir: string): boolean;
	readdir(dir: string): Promise<string[]>;
	lstatToIFile(file: string): Promise<IFile>;
	writeFileBuffer(file: string, contents: Buffer): void;
	/** Writes a file only its owner reads, making its directory where it doesn't exist, and refuses a file that exists. */
	writePrivateFile(file: string, contents: string): void;
	/** Throws where another user of the host can read or change the file or the directory at `path`. */
	requirePrivate(path: string): void;
	mkdir(dir: string): void;
	mkdirp(dir: string): void;
	exists(path: string): boolean;
	/** Whether the path names a file, or a link to one, rather than a directory or another entry. Throws where the path doesn't exist. */
	isFile(path: string): boolean;
	/** Returns the path with each link in it followed. Throws where the path doesn't exist. */
	realpath(path: string): string;
};
