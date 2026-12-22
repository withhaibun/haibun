/**
 * The link from a declaration to the source that declares it: the package that holds the file, the file's path from the top of its
 * repository, the line, and the IRI that resolves it. A step definition links its source under `_links.source`, so a reader that
 * reaches a step's schema reaches its code. The IRI is the path under the base IRI that the Haibun stepper's option SOURCE_BASES states
 * for the package, or the address at which the instance itself serves the file where the option doesn't state one.
 */
import * as z from "zod";
import type { TSourceLocation } from "../actuality/domains/actuality.js";
import { fromJsonText } from "./json-text.js";
import type { TRecordNamespace } from "./resource-identity.js";
import { pathSegment } from "./web-address.js";

/** A line of a source file on this host, as a feature line's source states it with its line. */
export type TDeclaredLine = Required<TSourceLocation["source"]>;
/** Where a declaration is: its line, with the package that holds the file and the file's path from the top of its repository. */
export type TDeclaredSource = TDeclaredLine & { package: string; fromRepository: string };

/** A declaration's source as a read of actuality's declarations states it. */
export const SourceLinkSchema = z.object({ package: z.string().min(1), path: z.string().min(1), line: z.number().int().positive(), href: z.string().min(1) }).strict();
export type TSourceLink = z.infer<typeof SourceLinkSchema>;

/** The path an instance serves the sources it links under: `/source/<package>/<path>`, each one path segment, as a record's type and id are. */
export const SOURCES_PATH = "/source/";
/** What names a source file: the package that holds it, and its path from the top of its repository. */
export const SourceNameSchema = SourceLinkSchema.pick({ package: true, path: true });
export type TSourceName = z.infer<typeof SourceNameSchema>;
/** A source file with its text, as the instance that links it serves it. */
export const SourceFileSchema = z.object({ ...SourceNameSchema.shape, text: z.string() });
export type TSourceFile = z.infer<typeof SourceFileSchema>;

/** Returns the address of a source file on the instance that serves the records of `records`. */
export const sourceAddress = ({ namespace }: Pick<TRecordNamespace, "namespace">, { package: pkg, path }: TSourceName): string =>
	new URL(`${SOURCES_PATH}${pathSegment(pkg)}/${pathSegment(path)}`, namespace).href;

/** Returns whether `source` links the address an instance serves the file at, rather than one under a base SOURCE_BASES states. */
export const isServedSource = (source: TSourceLink): boolean => URL.canParse(source.href) && source.href === atLine(sourceAddress({ namespace: source.href }, source), source.line);

/** The base IRI of each package's repository by a prefix of the package's name, as SOURCE_BASES states it. */
export const SourceBasesSchema = z.record(z.string().min(1), z.url());
export type TSourceBases = z.infer<typeof SourceBasesSchema>;
/** SOURCE_BASES as its option states it, in JSON text. */
export const SourceBasesTextSchema = fromJsonText(SourceBasesSchema);

/** The fragment that names a line, which GitHub and editors read. */
const LINE_FRAGMENT = /^#L(\d+)$/;
const atLine = (address: string, line: number): string => `${address}#L${line}`;
/** Returns the line the fragment `hash` of a source's address names, or undefined where it names none. */
export function lineOfFragment(hash: string): number | undefined {
	const line = LINE_FRAGMENT.exec(hash)?.[1];
	return line === undefined || Number(line) === 0 ? undefined : Number(line);
}

/** Returns the base of the longest prefix of the package's name that `bases` states, or undefined where none of them is one. */
export function sourceBase(pkg: string, bases: TSourceBases): string | undefined {
	const [prefix] = Object.keys(bases)
		.filter((named) => pkg.startsWith(named))
		.sort((a, b) => b.length - a.length);
	return prefix === undefined ? undefined : bases[prefix];
}

/** Returns the source link of a location: its path under the base of the longest prefix of its package's name that `bases` states,
 *  or the address `served` returns for it, each with the line as the fragment. */
export function sourceLink(location: TDeclaredSource, bases: TSourceBases, served: (source: TSourceName) => string): TSourceLink {
	const base = sourceBase(location.package, bases);
	const named = { package: location.package, path: location.fromRepository };
	return { ...named, line: location.lineNumber, href: atLine(base === undefined ? served(named) : new URL(named.path, base).href, location.lineNumber) };
}

/** Returns a source link's words: its package, its path from the top of its repository and its line, as a link to it reads. */
export const sourceLinkSaid = (source: TSourceLink): string => `${source.package}:${source.path}#L${source.line}`;

/** Where a file is held: the top of the git checkout that holds it, and its path from that top. */
export type TRepositoryLocation = { readonly top: string; readonly path: string };
