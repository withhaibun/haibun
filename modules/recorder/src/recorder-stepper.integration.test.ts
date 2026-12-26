/** A recording of a page that a person moves to a file of the host and back: the feature file states nothing of the file. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, expect, it } from "vitest";
import { AStepper, declareSteps } from "@haibun/core/lib/astepper.js";
import { OK } from "@haibun/core/lib/domains/protocol.js";
import { findStepper, getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { DEF_PROTO_OPTIONS, passWithDefaults, reachingFiles } from "@haibun/core/lib/test/lib.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import WebPlaywright from "@haibun/web-playwright";
import { BrowserFactory } from "@haibun/web-playwright/adapters/browser-factory.js";
import { PAGE_USE } from "@haibun/web-playwright/pipelines/page-hold.js";
import StorageMem from "@haibun/storage-mem/storage-mem.js";
import { RecorderStepper } from "./recorder-stepper.js";

const [SITE, HELD] = [`data:text/html,${encodeURIComponent("<button>Site</button>")}`, "a button of the file"];

/** What a person does in the browser: opens a file of the host, presses its button, and does the same in a page of a site. */
class Person extends AStepper {
	static opens = "";
	description = "A person at the browser";
	steps = declareSteps({
		browses: {
			description: "Opens a file of the host and then a page of a site in the recorded page, and presses the button of each.",
			gwta: "a person opens a file and then a site",
			action: async () => {
				const { session } = findStepper<WebPlaywright>(this.getWorld().runtime.steppers as AStepper[], WebPlaywright.name);
				for (const address of [Person.opens, SITE])
					await session.withPage(async (page) => {
						await page.goto(address);
						await page.getByRole("button").click();
					}, PAGE_USE.open);
				return OK;
			},
		},
	});
}

afterAll(() => BrowserFactory.closeBrowsers());

it("records what a person does in a page that a step may read, and nothing of a file they open", { timeout: 30_000 }, async () => {
	const dir = testTempDir("recorder-");
	const [recorded, held] = [join(dir, "recorded.feature"), join(dir, "held.html")];
	writeFileSync(held, `<button>${HELD}</button>`);
	Person.opens = pathToFileURL(held).href;
	const moduleOptions = { [getStepperOptionName(WebPlaywright, "STORAGE")]: StorageMem.name, [getStepperOptionName(WebPlaywright, "HEADLESS")]: "true" };
	const lines = `record interactions to "${recorded}"\na person opens a file and then a site\nstop recording`;
	await passWithDefaults(lines, [RecorderStepper, WebPlaywright, StorageMem, Person], { ...DEF_PROTO_OPTIONS, options: reachingFiles({ write: [dir] }), moduleOptions });
	const written = readFileSync(recorded, "utf8");
	expect(written).toContain("Site");
	expect(written).not.toContain(HELD);
	expect(written).not.toContain(held);
});
