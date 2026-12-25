/**
 * Findings held to a baseline file that only shrinks. The file records how many of each finding each file holds. A count
 * above its record fails and names the finding to fix. The file is a file snapshot of the counts, so a count below its record
 * fails as a snapshot does, and `vitest run -u` writes the lower counts, so the file holds each gain. A count above its record
 * fails before the snapshot is compared, so an update doesn't raise a record.
 */
import { existsSync, readFileSync } from "node:fs";
import { expect } from "vitest";
import * as z from "zod";
import { CORE_SCHEMAS, SCHEMA_KEY, SCHEMA_PACKAGES, schemaHrefFor } from "../adapters/schema-href.js";

/** Findings by the file that holds them, each finding with its count. */
export type TFindings = Record<string, Record<string, number>>;
/** One finding in a file, at the line it starts on where it has one, with the name of the declaration that holds it where a rule states it. */
export type TFound = { file: string; finding: string; line?: number; name?: string };
/** Each finding as its file and what it found, so a rule whose findings must be none states them in its failure. */
export const described = (found: readonly TFound[]): string[] => found.map(({ file, finding }) => `${file} ${finding}`);

/** The JSON schema of a baseline file: an optional `$schema` string beside each file's positive integer finding counts. */
export const BaselineFileSchema = z.object({ [SCHEMA_KEY]: z.string().optional() }).catchall(z.record(z.string(), z.number().int().positive()));

/** How long a rule test that reads every source of the repository may take: a read of thousands of files, longer under a
 *  parallel run than a unit test's default. */
export const REPOSITORY_SCAN_MS = 30_000;

type TBaselineInput = {
	/** The JSON file that records the findings. */
	baselineFile: string;
	/** What removes a finding the record doesn't hold. */
	fix: string;
} & ({ findings: TFindings } | { found: readonly TFound[] });

/** The findings a check holds to its baseline: counted already, or each found at its line, which a count that exceeds its
 *  record lists. */
type TBaselineCheck = TBaselineInput & {
	/** The test file by its path from the repository root, which an update runs. */
	testFile: string;
	/** When set, only files in this set were scanned: fail on exceeding counts and skip the full-repository snapshot check. */
	scopedFiles?: ReadonlySet<string>;
};

/** The findings a check warns on against its baseline without failing or updating a snapshot. */
type TBaselineWarning = TBaselineInput & {
	/** Receives the formatted warning when a count exceeds its record. */
	warn: (message: string) => void;
};
type TDifference = { file: string; finding: string; found: number; recorded: number };

/** The command that writes a test's baseline with the findings that remain. */
export const lowerCommand = (testFile: string): string => `npx vitest run ${testFile} -u`;

/** How a count differs from its record: it exceeds the record, or it is lower than the record. */
type TDirection = "exceeds" | "lower";

/** Each count of `from` that differs from its count in `against` in `direction`. */
function differences(from: TFindings, against: TFindings, direction: TDirection): TDifference[] {
	const files = [...new Set([...Object.keys(from), ...Object.keys(against)])].sort();
	return files.flatMap((file) => {
		const found = from[file] ?? {};
		const recorded = against[file] ?? {};
		return [...new Set([...Object.keys(found), ...Object.keys(recorded)])]
			.sort()
			.map((finding) => ({ file, finding, found: found[finding] ?? 0, recorded: recorded[finding] ?? 0 }))
			.filter(({ found, recorded }) => (direction === "exceeds" ? found > recorded : found < recorded));
	});
}

/** The line of a count that differs from its record: its file, its finding, and the record and the count it becomes. */
export const differenceLine = ({ file, finding, found, recorded }: TDifference): string => `  ${file}: ${finding} ${recorded} -> ${found}`;
/** The line of a finding's site: its file and the line it is at. */
export const siteLine = ({ file, line, name }: TFound): string => `    ${file}:${line}${name === undefined ? "" : ` ${name}`}`;
/** The refusal of counts that exceed the record in a baseline file, which names the file and the fix. */
export const exceedingCountsRefusal = (baselineFile: string, fix: string): string => `These counts exceed what ${baselineFile} records. Fix each: ${fix}.`;
/** The warning of counts that exceed the record in a baseline file, which names the file and the fix. */
export const exceedingCountsWarning = (baselineFile: string, fix: string): string => `Warning: these counts exceed what ${baselineFile} records (${fix}):`;
/** The refusal of a baseline file that doesn't hold findings by file, each with a positive whole count. */
export const unreadableBaselineRefusal = (baselineFile: string): string => `${baselineFile} doesn't hold findings by file, each finding with a positive whole count`;
/** The refusal of a baseline file that records findings the rule no longer finds, which names the file. */
export const emptyBaselineRefusal = (baselineFile: string): string => `${baselineFile} records findings the rule no longer finds: delete it, so the rule states an empty result`;
/** A count that exceeds its record, and the line of each finding of its kind in its file. */
const exceedingLines = (over: TDifference, sites: readonly TFound[]): string[] => [
	differenceLine(over),
	...sites.filter(({ file, finding, line }) => file === over.file && finding === over.finding && line !== undefined).map(siteLine),
];

/** The findings sorted by file and by finding, as the baseline file writes them. */
function sorted(findings: TFindings): TFindings {
	return Object.fromEntries(
		Object.entries(findings)
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([file, counts]) => [file, Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)))]),
	);
}

function readBaselineRecord(baselineFile: string): { findings: TFindings; schema?: string } {
	const parsed = BaselineFileSchema.safeParse(JSON.parse(readFileSync(baselineFile, "utf-8")));
	if (!parsed.success) throw new Error(unreadableBaselineRefusal(baselineFile));
	const schema = typeof parsed.data.$schema === "string" ? parsed.data.$schema : undefined;
	const entries = Object.entries(parsed.data).filter(
		(entry): entry is [string, Record<string, number>] => entry[0] !== SCHEMA_KEY && typeof entry[1] === "object" && !Array.isArray(entry[1]),
	);
	return { findings: Object.fromEntries(entries), schema };
}

/** The findings a baseline file records. */
export function readBaseline(baselineFile: string): TFindings {
	return readBaselineRecord(baselineFile).findings;
}

function resolveBaseline(check: TBaselineInput): { sites: readonly TFound[]; findings: TFindings; previous: { findings: TFindings; schema?: string } | undefined } {
	const sites = "found" in check ? check.found : [];
	const findings = "found" in check ? countFindings(check.found) : check.findings;
	const previous = existsSync(check.baselineFile) ? readBaselineRecord(check.baselineFile) : undefined;
	return { sites, findings, previous };
}

/** Fails where a count exceeds its record in the baseline file, and otherwise holds the file as a file snapshot of the counts: a lower
 *  count fails as a snapshot that differs does, until an update writes it. A baseline file that doesn't exist records no finding,
 *  so its rule states an empty result, and a rule whose findings reach zero fails until its baseline file is deleted. */
export async function expectWithinBaseline(check: TBaselineCheck): Promise<void> {
	const { baselineFile, testFile, fix, scopedFiles } = check;
	const { sites, findings, previous } = resolveBaseline(check);
	const exceeding = differences(findings, previous === undefined ? {} : previous.findings, "exceeds");
	if (exceeding.length > 0) throw new Error([exceedingCountsRefusal(baselineFile, fix), ...exceeding.flatMap((over) => exceedingLines(over, sites))].join("\n"));
	if (scopedFiles !== undefined || previous === undefined) return;
	if (Object.keys(findings).length === 0) throw new Error(emptyBaselineRefusal(baselineFile));
	const schema = schemaHrefFor(baselineFile, SCHEMA_PACKAGES.core, CORE_SCHEMAS.baseline) ?? previous.schema;
	const written = schema === undefined ? sorted(findings) : { [SCHEMA_KEY]: schema, ...sorted(findings) };
	await expect(`${JSON.stringify(written, null, "\t")}\n`, `the counts are lower than ${baselineFile} records: write them with ${lowerCommand(testFile)}`).toMatchFileSnapshot(
		baselineFile,
	);
}

/** Warns where a count exceeds its record in the baseline file without failing or comparing lower counts against a snapshot. */
export function warnWithinBaseline(check: TBaselineWarning): void {
	const { baselineFile, fix, warn } = check;
	const { sites, findings, previous } = resolveBaseline(check);
	if (previous === undefined) return;
	const exceeding = differences(findings, previous.findings, "exceeds");
	if (exceeding.length > 0) {
		warn([exceedingCountsWarning(baselineFile, fix), ...exceeding.flatMap((over) => exceedingLines(over, sites))].join("\n"));
	}
}

/** Findings counted by file, from each finding's file and name. */
export function countFindings(found: readonly TFound[]): TFindings {
	const findings: TFindings = {};
	for (const { file, finding } of found) {
		const counts = (findings[file] ??= {});
		counts[finding] = (counts[finding] ?? 0) + 1;
	}
	return findings;
}
