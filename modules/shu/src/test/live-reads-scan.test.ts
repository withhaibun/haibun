/** What a view reads again as the event stream reports a change takes its turn among the page's live reads. */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { described, REPOSITORY_SCAN_MS } from "@haibun/core/lib/test/baseline.js";
import { sourceFiles } from "@haibun/core/lib/test/repository-files.js";
import { readsAtOnce } from "./live-reads-scan.js";

const REPOSITORY = join(import.meta.dirname, "..", "..", "..", "..");
const FIX = "ask for the read by `reread` of its load, or by `again` of a LiveReadController or the page's live reads";

describe("what a change of the stream reads again", () => {
	it("takes its turn among the page's live reads", { timeout: REPOSITORY_SCAN_MS }, () => {
		const files = sourceFiles(REPOSITORY, ["modules/shu/src/page"]);
		expect(described(readsAtOnce(REPOSITORY, files)), FIX).toEqual([]);
	});

	it("is found in the function a subscription is given and in each function of the file it calls, and not where another function reads", () => {
		const repository = mkdtempSync(join(tmpdir(), "live-reads-"));
		const file = "view.ts";
		writeFileSync(
			join(repository, file),
			`class View {
	readonly #changes = new TypeChangesController(this, () => this.types, () => this.#load.reread());
	readonly #later = () => this.reads();
	connected() { subscribeBatchedEvents({ onBatch: () => this.#later(), onReconnect: () => void this.#load.refresh() }); }
	reads() { void this.#load.run(); }
	opened() { void this.#page.run(); }
}
`,
		);
		expect(readsAtOnce(repository, [file]).map(({ finding, line }) => [finding, line])).toEqual([
			["calls run as the stream reports a change", 5],
			["calls refresh as the stream reports a change", 4],
		]);
	});
});
