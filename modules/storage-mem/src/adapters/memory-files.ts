/** The files of a storage in a volume in memory, which starts with the files a directory listing names. */
import { createFsFromVolume, Volume, type IFs, type DirectoryJSON } from "memfs";
import { freemem } from "os";
import { dirname } from "path";
import { CREATE_ONLY } from "@haibun/domain-storage/adapters/write-flags.js";
import type { IFile, TStorageFiles } from "@haibun/domain-storage/ports.js";

/** The files of a new volume that holds `base`, and the volume. */
export function memoryFiles(base: DirectoryJSON): TStorageFiles & { volume: IFs } {
	const volume = createFsFromVolume(Volume.fromJSON(base));
	const mkdirp = (dir: string): void => {
		volume.mkdirSync(dir, { recursive: true });
	};
	return {
		volume,
		exists: (path) => volume.existsSync(path),
		isFile: (path) => volume.statSync(path).isFile(),
		realpath: (path) => volume.realpathSync(path).toString(),
		mkdir: (dir) => volume.mkdirSync(dir),
		mkdirp,
		readFile: (file, coding) => volume.readFileSync(file, coding),
		async *readBytes(file, range) {
			yield* volume.createReadStream(file, range);
		},
		writeFileBuffer: (file, contents) => volume.writeFileSync(file, contents),
		lstatToIFile(file) {
			const l = volume.lstatSync(file);
			const entry: IFile = { name: file, created: l.mtimeMs, size: Number(l.size), isDirectory: l.isDirectory(), isFile: l.isFile() };
			return Promise.resolve(entry);
		},
		readdir(dir) {
			try {
				return Promise.resolve(volume.readdirSync(dir).map((i) => i.toString()));
			} catch (e) {
				console.error("StorageMem readdir failed", dir, JSON.stringify(volume, null, 2), e);
				throw e;
			}
		},
		writePrivateFile(file, contents) {
			mkdirp(dirname(file));
			volume.writeFileSync(file, contents, { flag: CREATE_ONLY });
		},
		// A volume in this process's memory has no other user.
		requirePrivate: () => undefined,
		rm: (file) => volume.unlinkSync(file),
		// The volume is in memory, so what may still be written is the memory the host has free.
		freeBytes: () => freemem(),
		rmEmptyDirectory(dir) {
			if (volume.readdirSync(dir).length > 0) return false;
			volume.rmdirSync(dir);
			return true;
		},
	};
}
