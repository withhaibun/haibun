/**
 * An unpacked extension loaded into the browser a run launches: its page opens at the origin the step derives from the
 * key its manifest pins, which is the id Chromium gives it. An extension that doesn't pin a key, and one named after a page is
 * open, are refused, stating why.
 */
import { afterAll, describe, expect, it } from "vitest";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { failWithDefaults, passWithDefaults, reachingFiles } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import WebPlaywright, { extensionAfterPageRefusal } from "./web-playwright-stepper.js";
import { manifestWithoutKeyRefusal } from "./pipelines/browser-options.js";
import { partlyReadDirectoryRefusal } from "@haibun/core/lib/steps/domains/host-files.js";
import { unopenedSchemeRefusal } from "./pipelines/page-opening.js";
import { DOTENV } from "@haibun/core/lib/domains/protocol.js";
import { NO_EXTENSION_LOADED } from "./pipelines/extension.js";
import { BrowserFactory } from "./adapters/browser-factory.js";

const EXTENSION = path.resolve(import.meta.dirname, "../test/browser-extension");
const steppers = [WebPlaywright, VariablesStepper, StorageMem, LogicStepper];
/** The profile the browser keeps, given here so the test removes it: a run not given one makes one, removed as it exits. */
const profile = mkdtempSync(path.join(tmpdir(), "haibun-load-extension-"));
const unpinned = mkdtempSync(path.join(tmpdir(), "haibun-unpinned-extension-"));
writeFileSync(path.join(unpinned, "manifest.json"), JSON.stringify({ manifest_version: 3, name: "unpinned", version: "1.0" }));
/** An extension beside a settings file, which the browser would read with the rest of the directory. */
const besideSettings = mkdtempSync(path.join(tmpdir(), "haibun-extension-beside-settings-"));
cpSync(EXTENSION, besideSettings, { recursive: true });
writeFileSync(path.join(besideSettings, DOTENV), "MADE_FOR=a test");
/** An extension whose page opens a file of the host in its own tab. */
const opensAFile = mkdtempSync(path.join(tmpdir(), "haibun-extension-opens-a-file-"));
cpSync(EXTENSION, opensAFile, { recursive: true });
writeFileSync(path.join(opensAFile, "held.html"), '<p id="there">a file of the host</p>');
writeFileSync(path.join(opensAFile, "page.html"), '<script src="page.js"></script>');
writeFileSync(
	path.join(opensAFile, "page.js"),
	`chrome.tabs.getCurrent().then(({ id }) => chrome.tabs.update(id, { url: "${pathToFileURL(path.join(opensAFile, "held.html")).href}" }))`,
);
const options = {
	options: reachingFiles({ read: [EXTENSION, unpinned, besideSettings, opensAFile] }),
	moduleOptions: {
		[getStepperOptionName(WebPlaywright, "STORAGE")]: "StorageMem",
		[getStepperOptionName(WebPlaywright, "HEADLESS")]: "true",
		[getStepperOptionName(WebPlaywright, WebPlaywright.PERSISTENT_DIRECTORY)]: profile,
	},
};

afterAll(async () => {
	await BrowserFactory.closeBrowsers();
	rmSync(unpinned, { recursive: true, force: true });
	rmSync(opensAFile, { recursive: true, force: true });
	rmSync(besideSettings, { recursive: true, force: true });
	rmSync(profile, { recursive: true, force: true });
});

describe("load the browser extension at {where}", () => {
	it("opens the extension's page at the origin its pinned key derives, and shows the extension", { timeout: 60_000 }, async () => {
		const feature = [
			`given extension as load the browser extension at "${EXTENSION}"`,
			'given page as "{extension.origin}/page.html"',
			"go to the page webpage",
			'given web page target as page-locator:"body"',
			'variable web page target.text contains "a page of the test extension"',
			"show the browser extension",
		].join("\n");
		const result = await passWithDefaults([{ path: "/features/load.feature", content: feature }], steppers, options);
		expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
	});

	it("reads no page of a file that the extension's own code opens in the tab", { timeout: 60_000 }, async () => {
		const lines = [
			`given extension as load the browser extension at "${opensAFile}"`,
			'given page as "{extension.origin}/page.html"',
			"go to the page webpage",
			`wait for page-locator:"#there"`,
		];
		const result = await failWithDefaults([{ path: "/features/file.feature", content: lines.join("\n") }], steppers, options);
		expect(JSON.stringify(result.featureResults[0]?.stepResults.find((step) => !step.ok))).toContain(unopenedSchemeRefusal("file:"));
	});

	it("refuses an extension that doesn't pin a key, one in a directory a step may not read whole, one named after a page is open, and a read of one that isn't loaded", {
		timeout: 60_000,
	}, async () => {
		const refusedFor = async (lines: string[]) => {
			const result = await failWithDefaults([{ path: "/features/refused.feature", content: lines.join("\n") }], steppers, options);
			return (result.featureResults[0]?.stepResults.find((step) => !step.ok) as { errorMessage?: string } | undefined)?.errorMessage;
		};
		expect(await refusedFor([`load the browser extension at "${unpinned}"`])).toMatch(manifestWithoutKeyRefusal(unpinned));
		expect(await refusedFor([`load the browser extension at "${besideSettings}"`])).toMatch(partlyReadDirectoryRefusal(besideSettings));
		expect(await refusedFor(["show the browser extension"]), "and a read of an extension actuality hasn't loaded").toMatch(NO_EXTENSION_LOADED);
		expect(await refusedFor(['wait for page-locator:"html"', `load the browser extension at "${EXTENSION}"`])).toMatch(
			extensionAfterPageRefusal(path.relative(path.resolve(), EXTENSION)),
		);
	});
});
