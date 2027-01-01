/**
 * The storage a stepper keeps files and artifacts in: the abstract storage stepper over the files port a concrete storage
 * gives it, the location of actuality's captures, and the steps that create, read and list files.
 */
import { dirname, resolve, relative } from "path";
import * as z from "zod";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { artifactFileOf, artifactPathOf, artifactRootOf, captureLocator } from "@haibun/core/lib/domains/capture-locator.js";
import { isBelow } from "@haibun/core/lib/domains/confine-path.js";
import type { TModuleOptions, TBaseOptions } from "@haibun/core/lib/world.js";
import type { TTag } from "@haibun/core/lib/domains/ttag.js";
import type { IFile, TByteRange, TStorageFiles } from "../ports.js";
import { AStepper, StepperKinds, type IHasCycles, type IStepperCycles } from "@haibun/core/lib/astepper.js";
import { actionOKWithProducts, actionUnresponsive, actionRefuted } from "@haibun/core/lib/domains/util.js";
import { READ_FILES_ACTION, STORAGE_FILES, WRITE_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { DOMAIN_FILE_PATH, DOMAIN_FILE_TREE, DOMAIN_NUMBER } from "@haibun/core/lib/domains/domains.js";
import { listOf } from "@haibun/core/lib/domains/lists.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { CountedFields, counted } from "@haibun/core/lib/domains/hypermedia.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { hostFilesOf } from "@haibun/core/lib/steps/domains/host-files.js";
import { declareDomain } from "@haibun/core/lib/domains/declared-at.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";

const FileContentsSchema = z.object({ contents: z.string() });
/** The domain of a file's contents, as a storage read them. */
const DOMAIN_FILE_CONTENTS = "file-contents";
/** The files a directory holds, by name, as a counted list. */
const FileListSchema = z.object({ files: z.array(z.object({ name: z.string() })), ...CountedFields });
/** The domain of the files a directory holds. */
const DOMAIN_FILE_LIST = "file-list";

/** The refusal of a path that holds no file or directory. */
export const noFileRefusal = (where: string): string => `no file exists at ${where}`;

/** The refusal of an artifact's name that addresses a file outside its capture directory. */
export const artifactOutsideRefusal = (filename: string, dir: string): string =>
	`an artifact can't be saved as ${JSON.stringify(filename)}, which is outside its directory ${dir}. Name a file in that directory.`;

/** The refusal of a text that isn't an artifact path, so it names no file in the instance's artifact directory `root`. */
export const notAnArtifactPathRefusal = (path: string, root: string): string => `${path} isn't the path of a file in the instance's artifact directory ${root}`;

/** The refusal of an artifact's file that a link redirects to `real`, which can be any file of the host. */
export const linkedArtifactRefusal = (file: string, real: string): string =>
	`${file} is reached through a link to ${real}, and an artifact's file is in the instance's artifact directory itself`;

/** A saved artifact: its file, and the artifact path by which its record and its address name the file. */
export type TSavedArtifact = { absolutePath: string; path: string };

/** The file of an artifact: its size in bytes, and the read of its bytes, or of those of a range within its size. */
export type THeldArtifact = { size: number; bytes: (range?: TByteRange) => AsyncIterable<Uint8Array> };

/** What locates actuality's captures: its tag and its options. */
type TLocationOptions = { tag: TTag; options: TBaseOptions; moduleOptions: TModuleOptions };

/** What removing the file an artifact's record names did: removed it, found it already gone, or refused it, with why. Each
 *  states the file's path. */
export type TArtifactRemoval = { removed: string } | { gone: string } | { refused: string };

/** The bytes of a gigabyte, as a disk's maker counts them. */
const BYTES_OF_GIGABYTE = 1e9;
/** The refusal of a disk with less room than is required. */
export const lowDiskRefusal = (free: number, required: number): string =>
	`the disk that holds what this instance keeps has ${free.toFixed(1)} GB free, and ${required} GB is required. Remove files from it, or move the folder that STATE_DIRECTORY names to a larger disk.`;

export abstract class AStorage extends AStepper implements IHasCycles {
	cycles: IStepperCycles = {
		getConcerns: () => ({
			phrases: {
				fileIsHeld: "file is held",
				hasRoom: "disk has room",
				createDirectory: "create directory at",
				listFiles: "list files from",
				isTheSame: "has the contents of",
				readFile: "read file",
			},
			domains: [
				declareDomain({ selectors: [DOMAIN_FILE_CONTENTS], schema: FileContentsSchema, description: "The contents of a file read from storage" }),
				declareDomain({ selectors: [DOMAIN_FILE_LIST], schema: FileListSchema, list: listOf(FileListSchema, "files"), description: "The names of the files in a directory" }),
			],
		}),
		// The FilePath domain's property readers read through this storage's files, held on the runtime for the feature.
		startFeature: () => {
			this.getWorld().runtime[STORAGE_FILES] = this.files;
		},
	};
	description = "Reads, lists and compares the files of the host that a step may read, and creates directories.";

	kind = StepperKinds.STORAGE;

	constructor(private readonly files: TStorageFiles) {
		super();
	}

	readFile = (path: string, coding?: BufferEncoding): string | Buffer => this.files.readFile(path, coding);
	rm = (path: string): void => this.files.rm(path);
	lstatToIFile = (file: string): Promise<IFile> => this.files.lstatToIFile(file);
	writeFileBuffer = (file: string, contents: Buffer): void => this.files.writeFileBuffer(file, contents);

	async writeFile(file: string, contents: string | Buffer) {
		if (typeof contents === "string") {
			await this.writeFileBuffer(file, Buffer.from(contents));
		} else {
			await this.writeFileBuffer(file, contents as Buffer);
		}
	}

	/** Write a file only its owner reads, making its directory where it doesn't exist. A file that exists is refused, so
	 *  what is kept there, such as a key, isn't replaced. */
	writePrivateFile = (file: string, contents: string): void => this.files.writePrivateFile(file, contents);
	/** Throws where another user of the host can read or change the file or the directory at `path`, such as one that keeps a key. */
	requirePrivate = (path: string): void => this.files.requirePrivate(path);
	mkdir = (dir: string): void => this.files.mkdir(dir);
	mkdirp = (dir: string): void => this.files.mkdirp(dir);
	exists = (path: string): boolean => this.files.exists(path);

	locator = captureLocator;

	// biome-ignore lint/suspicious/useAwait: may be async in some implementations
	async getCaptureLocation(loc: TLocationOptions, app?: string) {
		const { tag } = loc;
		const location = this.locator(loc.options, tag, app);
		return Promise.resolve(location);
	}

	/** Returns the file the artifact path `path` names, or where the file would be where it's gone. Refuses a text that isn't the artifact path of a
	 *  file, such as a directory's, and a file a link redirects, so a record that names a file outside the instance's artifact directory reaches none. */
	private artifactFile(path: string): { file: string } | { gone: string } | { refused: string } {
		const { options } = this.getWorld();
		const root = resolve(artifactRootOf(options));
		const file = artifactFileOf(options, path);
		if (file === undefined) return { refused: notAnArtifactPathRefusal(path, root) };
		if (!this.exists(file)) return { gone: file };
		const real = this.files.realpath(file);
		if (real !== resolve(this.files.realpath(root), relative(root, file))) return { refused: linkedArtifactRefusal(file, real) };
		return this.files.isFile(file) ? { file } : { refused: notAnArtifactPathRefusal(path, root) };
	}

	/** Removes the file an artifact's record names by its artifact path, and each directory that held it alone. A file that is already gone
	 *  isn't an error. A path that `artifactFile` refuses is refused, and what it names stays. */
	removeArtifactFile(path: string): TArtifactRemoval {
		const found = this.artifactFile(path);
		if (!("file" in found)) return found;
		this.rm(found.file);
		const root = resolve(artifactRootOf(this.getWorld().options));
		let dir = dirname(found.file);
		while (isBelow(root, dir) && this.files.rmEmptyDirectory(dir)) dir = dirname(dir);
		return { removed: found.file };
	}

	/** Returns the file an artifact's record names by its artifact path, to read whole or in part, or undefined where the file is gone. Throws for
	 *  a path that `artifactFile` refuses. */
	async heldArtifact(path: string): Promise<THeldArtifact | undefined> {
		const found = this.artifactFile(path);
		if ("refused" in found) throw new Error(found.refused);
		if ("gone" in found) return undefined;
		const { size } = await this.lstatToIFile(found.file);
		return { size, bytes: (range) => this.files.readBytes(found.file, range) };
	}

	/**
	 * Saves an artifact and returns its file and its artifact path. A text artifact is saved with each of actuality's
	 * secrets obscured, as an event is, since an artifact holds what a page or a report shows, such as an accessibility report's
	 * excerpts of a page. A name that addresses a file outside the capture directory is refused, since a caller may state it. Uses this.world for tag/options - caller must ensure storage world is in sync.
	 * @param filename - The filename to save as
	 * @param contents - File contents (Buffer or string)
	 * @param subpath - Optional directory below the feature's directory (e.g., 'json')
	 */
	async saveArtifact(filename: string, contents: string | Buffer, subpath?: string): Promise<TSavedArtifact> {
		const dir = await this.getCaptureLocation(this.getWorld(), subpath);
		const absolutePath = resolve(dir, filename);
		if (!isBelow(resolve(dir), absolutePath)) throw new Error(artifactOutsideRefusal(filename, dir));
		// The directory is made and the file written in one synchronous pass, since the removal of an artifact removes a directory that it empties.
		this.ensureDirExists(dir);
		await this.writeFile(absolutePath, typeof contents === "string" ? this.getWorld().shared.obscured(contents) : contents);
		return { absolutePath, path: artifactPathOf(this.getWorld().options, absolutePath) };
	}

	async ensureCaptureLocation(loc: TLocationOptions, app?: string | undefined) {
		const dir = await this.getCaptureLocation(loc, app);
		this.ensureDirExists(dir);
		return dir;
	}
	/** Synchronous, because `exists` and `mkdirp` are: a promise here made callers await work that was already done. */
	ensureDirExists(dir: string): void {
		if (this.exists(dir)) return;
		try {
			this.mkdirp(dir);
		} catch (e) {
			throw Error(`the directory ${dir} couldn't be created: ${String(e)}`);
		}
	}

	steps = declareSteps({
		createDirectory: {
			gwta: `create directory at {where: ${DOMAIN_FILE_TREE}}`,
			description: "Creates the directory at the path, and any parent directories that don't exist yet.",
			alsoRequires: [WRITE_FILES_ACTION],
			// The directory is the file system's, never a record: the step doesn't write a store record.
			contract: { actionType: OUTSIDE_ACTION.create, changes: [] },
			action: async ({ where }) => {
				await this.mkdirp(where);
				return OK;
			},
		},
		fileIsHeld: {
			gwta: `file {where: ${DOMAIN_FILE_TREE}} is held`,
			description:
				"Checks that a file or directory exists at the path, such as a file an operator supplies. It only reads, so a waypoint's proof can use it. When the path doesn't exist, the result is unknown and untested, and the message gives the path.",
			readsAt: Access.unrestricted,
			alsoRequires: [READ_FILES_ACTION],
			contract: { actionType: OUTSIDE_ACTION.check, changes: [] },
			action: ({ where }) => (this.exists(where) ? OK : actionUnresponsive(noFileRefusal(where))),
		},
		hasRoom: {
			gwta: `disk has {gigabytes: ${DOMAIN_NUMBER}} GB free`,
			description:
				"Checks that the disk that holds what this instance keeps, which is its root folder of state, or the directory it runs in where none is set, has at least this many gigabytes free. When it has less, the message gives what is free.",
			readsAt: Access.confidential,
			refutedByRead: true,
			contract: {},
			action: ({ gigabytes }) => {
				const kept = this.getWorld().options.STATE_DIRECTORY;
				const free = this.files.freeBytes(kept !== undefined && this.exists(kept) ? kept : ".") / BYTES_OF_GIGABYTE;
				return free >= gigabytes ? OK : actionRefuted(lowDiskRefusal(free, gigabytes));
			},
		},
		listFiles: {
			descriptionMedia: MEDIA_TYPE.markdown,
			gwta: `list files from {where: ${DOMAIN_FILE_TREE}}`,
			description: 'Lists the names of the files in a directory that a step may read. Count them with `exactly` or `at least`, as in `exactly 2, list files from "tmp"`.',
			capability: READ_FILES_ACTION,
			contract: { products: DOMAIN_FILE_LIST },
			action: async ({ where }) => {
				const entry = hostFilesOf(this.getWorld()).within(where);
				const files = (await this.files.readdir(where)).filter((name) => entry(name) !== undefined);
				return actionOKWithProducts({ files: files.map((name) => ({ name })), ...counted(files.length) });
			},
		},
		isTheSame: {
			gwta: `{what: ${DOMAIN_FILE_PATH}} has the contents of {where: ${DOMAIN_FILE_PATH}}`,
			description: "Compares the two files byte by byte and passes when their contents are the same. Fails with both paths when the contents differ.",
			capability: READ_FILES_ACTION,
			refutedByRead: true,
			contract: {},
			action: ({ what, where }) => {
				const c1 = this.readFile(what, "binary");
				const c2 = this.readFile(where, "binary");
				return Buffer.from(c1 as string).equals(Buffer.from(c2 as string)) ? OK : actionRefuted(`the files ${what} and ${where} have different contents`);
			},
		},
		readFile: {
			gwta: `read file {where: ${DOMAIN_FILE_PATH}}`,
			description: "Reads the file at the path as text and returns the file's contents in the file-contents domain.",
			capability: READ_FILES_ACTION,
			contract: { products: DOMAIN_FILE_CONTENTS },
			action: ({ where }) => {
				const contents = this.readFile(where, "utf-8");
				return actionOKWithProducts({ contents });
			},
		},
	});
}
