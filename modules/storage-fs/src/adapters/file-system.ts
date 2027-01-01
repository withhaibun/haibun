/** The files of a storage on the file system. A confidential file and its directory are readable by their owner alone. */
import * as fs from "fs";
import { dirname } from "path";
import { CREATE_ONLY } from "@haibun/domain-storage/adapters/write-flags.js";
import type { IFile, TStorageFiles } from "@haibun/domain-storage/ports.js";

/** A file and a directory only their owner reads. */
const OWNER_ONLY_FILE = 0o600;
const OWNER_ONLY_DIRECTORY = 0o700;
/** What a mode allows a user other than the owner. */
const OTHERS = 0o077;

/** The refusal of a file or a directory that another user of the host can read or change, with the command that keeps it to its owner. */
export const sharedPathRefusal = (path: string, isDirectory: boolean): string =>
	`${path} can be read or changed by other users of this host, and it keeps what its owner alone may read. Run \`chmod ${(isDirectory ? OWNER_ONLY_DIRECTORY : OWNER_ONLY_FILE).toString(8)} ${JSON.stringify(path)}\`. If another user may have read it, replace the key it keeps`;

export const fileSystemFiles: TStorageFiles = {
	readFile: (file, coding) => fs.readFileSync(file, { encoding: coding }),
	async *readBytes(file, range) {
		yield* fs.createReadStream(file, range);
	},
	exists: (path) => fs.existsSync(path),
	isFile: (path) => fs.statSync(path).isFile(),
	realpath: (path) => fs.realpathSync(path),
	freeBytes(path) {
		const { bavail, bsize } = fs.statfsSync(path);
		return bavail * bsize;
	},
	writeFileBuffer: (file, contents) => fs.writeFileSync(file, new Uint8Array(contents)),
	lstatToIFile(file) {
		const l = fs.lstatSync(file);
		const ifile: IFile = { name: file, size: l.size, created: l.mtime.getTime(), isDirectory: l.isDirectory(), isFile: l.isFile() };
		return Promise.resolve(ifile);
	},
	readdir(dir) {
		try {
			return Promise.resolve(fs.readdirSync(dir));
		} catch (e) {
			console.error(`can't read ${dir}`);
			throw e;
		}
	},
	writePrivateFile(file, contents) {
		fs.mkdirSync(dirname(file), { recursive: true, mode: OWNER_ONLY_DIRECTORY });
		fs.writeFileSync(file, contents, { mode: OWNER_ONLY_FILE, flag: CREATE_ONLY });
	},
	requirePrivate(path) {
		const stats = fs.statSync(path);
		if ((stats.mode & OTHERS) !== 0) throw new Error(sharedPathRefusal(path, stats.isDirectory()));
	},
	mkdir: (dir) => fs.mkdirSync(dir),
	mkdirp: (dir) => fs.mkdirSync(dir, { recursive: true }),
	rm: (file) => fs.unlinkSync(file),
	rmEmptyDirectory(dir) {
		if (fs.readdirSync(dir).length > 0) return false;
		fs.rmdirSync(dir);
		return true;
	},
};
