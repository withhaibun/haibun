import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	BaselineFileSchema,
	countFindings,
	differenceLine,
	emptyBaselineRefusal,
	exceedingCountsRefusal,
	exceedingCountsWarning,
	expectWithinBaseline,
	siteLine,
	type TFound,
	unreadableBaselineRefusal,
	warnWithinBaseline,
} from "./baseline.js";

const TEST_FILE = "scripts/rule.test.ts";
const FIX = "fix the finding";
const UNPOSITIONED = "unpositioned";
const IMPORTS = "imports a view";
const FOUND: TFound[] = [
	{ file: "a.ts", finding: UNPOSITIONED },
	{ file: "b.ts", finding: IMPORTS, line: 7 },
	{ file: "b.ts", finding: IMPORTS, line: 9 },
];
const RECORDED = { "a.ts": { [UNPOSITIONED]: 1 }, "b.ts": { [IMPORTS]: 2 } };

let dir = "";
const baselineFile = () => join(dir, "rule.baseline.json");
const check = (found: readonly TFound[]) => expectWithinBaseline({ baselineFile: baselineFile(), found, testFile: TEST_FILE, fix: FIX });
/** Writes a baseline as the snapshot writes it: sorted, tab-indented, ending in a newline. */
const record = (findings: unknown) => writeFileSync(baselineFile(), `${JSON.stringify(findings, null, "\t")}\n`);

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "haibun-baseline-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("findings held to a baseline", () => {
	it("count each finding by its file and its name", () => {
		expect(countFindings(FOUND)).toEqual(RECORDED);
	});

	it("pass where each count equals its record", async () => {
		record(RECORDED);
		await expect(check(FOUND)).resolves.toBeUndefined();
	});

	it("fail where a count exceeds its record, listing the line of each finding of its kind in its file, and leave the record", async () => {
		const exceeded = { ...RECORDED, "b.ts": { [IMPORTS]: 1 } };
		record(exceeded);
		await expect(check(FOUND)).rejects.toThrow(
			[exceedingCountsRefusal(baselineFile(), FIX), differenceLine({ file: "b.ts", finding: IMPORTS, found: 2, recorded: 1 }), ...FOUND.slice(1).map(siteLine)].join("\n"),
		);
		expect(JSON.parse(readFileSync(baselineFile(), "utf-8"))).toEqual(exceeded);
	});

	it("read a baseline file that doesn't exist as no findings: pass an empty result, fail a finding, and write no file", async () => {
		await expect(check([])).resolves.toBeUndefined();
		await expect(check(FOUND.slice(0, 1))).rejects.toThrow(differenceLine({ file: "a.ts", finding: UNPOSITIONED, found: 1, recorded: 0 }));
		expect(existsSync(baselineFile()), "an absent baseline stays absent").toBe(false);
	});

	it("fail where every count reaches zero, until the baseline file is deleted", async () => {
		record(RECORDED);
		await expect(check([])).rejects.toThrow(emptyBaselineRefusal(baselineFile()));
	});

	it("fail where a finding in a file the baseline doesn't name appears", async () => {
		record(RECORDED);
		await expect(check([...FOUND, { file: "c.ts", finding: UNPOSITIONED }])).rejects.toThrow(differenceLine({ file: "c.ts", finding: UNPOSITIONED, found: 1, recorded: 0 }));
	});

	it("reject a baseline that doesn't hold positive whole counts by file", async () => {
		record({ "a.ts": { [UNPOSITIONED]: 0 } });
		await expect(check(FOUND)).rejects.toThrow(unreadableBaselineRefusal(baselineFile()));
	});

	it("accept a top-level $schema string and reject a $schema that isn't a string", async () => {
		record({ $schema: "./haibun-core-baseline.schema.json", ...RECORDED });
		await expect(check(FOUND)).resolves.toBeUndefined();
		record({ $schema: 7, ...RECORDED });
		await expect(check(FOUND)).rejects.toThrow(unreadableBaselineRefusal(baselineFile()));
	});

	it("matches haibun-core-baseline.schema.json, so an editor checks a baseline file as readBaseline reads it", async () => {
		const schema = `${JSON.stringify(BaselineFileSchema.toJSONSchema({ target: "draft-2020-12" }), null, 2)}\n`;
		await expect(schema).toMatchFileSnapshot("../../../haibun-core-baseline.schema.json");
	});
});

describe("findings warned against a baseline", () => {
	it("warn without failing when a count exceeds its record, leaving the record unchanged", () => {
		const exceeded = { ...RECORDED, "b.ts": { [IMPORTS]: 1 } };
		record(exceeded);
		const warn = vi.fn();
		warnWithinBaseline({ baselineFile: baselineFile(), found: FOUND, fix: FIX, warn });
		expect(warn).toHaveBeenCalledTimes(1);
		expect(warn.mock.calls[0]?.[0]).toBe(
			[exceedingCountsWarning(baselineFile(), FIX), differenceLine({ file: "b.ts", finding: IMPORTS, found: 2, recorded: 1 }), ...FOUND.slice(1).map(siteLine)].join("\n"),
		);
		expect(JSON.parse(readFileSync(baselineFile(), "utf-8"))).toEqual(exceeded);
	});

	it("do not warn or fail when counts match or fall below their record", () => {
		record(RECORDED);
		const warn = vi.fn();
		warnWithinBaseline({ baselineFile: baselineFile(), found: FOUND, fix: FIX, warn });
		warnWithinBaseline({ baselineFile: baselineFile(), found: FOUND.slice(0, 1), fix: FIX, warn });
		expect(warn).not.toHaveBeenCalled();
	});
});
