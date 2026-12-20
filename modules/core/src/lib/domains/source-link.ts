/**
 * The link from a declaration to the source that declares it: the package that holds the file, the file's path from the top of its
 * repository, the line, and the IRI that resolves it. A step definition links its source under `_links.source`, so a reader that
 * reaches a step's schema reaches its code. The IRI is the path under the base IRI that the Haibun stepper's option SOURCE_BASES states
 * for the package, or the file's own file URL where the option doesn't state one.
 */
import * as z from "zod";
import type { TSourceLocation } from "../actuality/domains/actuality.js";
import { fromJsonText } from "./json-text.js";

/** A line of a source file on this host, as a feature line's source states it with its line. */
export type TDeclaredLine = Required<TSourceLocation["source"]>;
/** Where a declaration is: its line, with the package that holds the file and the file's path from the top of its repository. */
export type TDeclaredSource = TDeclaredLine & { package: string; fromRepository: string };

/** A declaration's source as a read of actuality's declarations states it. */
export const SourceLinkSchema = z.object({ package: z.string().min(1), path: z.string().min(1), line: z.number().int().positive(), href: z.string().min(1) }).strict();
export type TSourceLink = z.infer<typeof SourceLinkSchema>;

/** The base IRI of each package's repository by a prefix of the package's name, as SOURCE_BASES states it. */
export const SourceBasesSchema = z.record(z.string().min(1), z.url());
export type TSourceBases = z.infer<typeof SourceBasesSchema>;
/** SOURCE_BASES as its option states it, in JSON text. */
export const SourceBasesTextSchema = fromJsonText(SourceBasesSchema);

/** Returns the source link of a location: its path under the base of the longest prefix of its package's name that `bases` states,
 *  or its file's URL, each with the line as the fragment GitHub and editors read. */
export function sourceLink(location: TDeclaredSource, bases: TSourceBases, fileUrl: (file: string) => string): TSourceLink {
	const [prefix] = Object.keys(bases)
		.filter((named) => location.package.startsWith(named))
		.sort((a, b) => b.length - a.length);
	const base = prefix === undefined ? undefined : bases[prefix];
	const at = base === undefined ? fileUrl(location.path) : new URL(location.fromRepository, base).href;
	return { package: location.package, path: location.fromRepository, line: location.lineNumber, href: `${at}#L${location.lineNumber}` };
}

/** Returns a source link's words: its package, its path from the top of its repository and its line, as a link to it reads. */
export const sourceLinkSaid = (source: TSourceLink): string => `${source.package}:${source.path}#L${source.line}`;

/** Where a file is held: the top of the git checkout that holds it, and its path from that top. */
export type TRepositoryLocation = { readonly top: string; readonly path: string };
