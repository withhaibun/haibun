import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll } from "vitest";
import { runUntilKilled } from "../../test/killed-process.js";
import { describePartNames, describeRenames, describeStoreUpdates } from "../../test/store-update-conformance.js";
import { describeValueRenames } from "../../test/value-rename-conformance.js";
import { opensFile } from "./updated-layer.test-fake.js";

const directory = mkdtempSync(join(tmpdir(), "haibun-updates-"));
afterAll(() => rmSync(directory, { recursive: true, force: true }));

let files = 0;
describeStoreUpdates("SqliteQuadLayer", true, () => {
	const path = join(directory, `${++files}.sqlite`);
	return Promise.resolve({ opens: opensFile(path), killed: (n) => runUntilKilled(fileURLToPath(new URL("./updated-layer.test-fake.ts", import.meta.url)), [path, String(n)]) });
});
describePartNames("SqliteQuadLayer", () => Promise.resolve({ opens: opensFile(join(directory, `${++files}.sqlite`)) }));
describeRenames("SqliteQuadLayer", () => Promise.resolve({ opens: opensFile(join(directory, `${++files}.sqlite`)) }));
describeValueRenames("SqliteQuadLayer", false, () => Promise.resolve({ opens: opensFile(join(directory, `${++files}.sqlite`)) }));
