import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it, expect, afterAll, beforeAll } from "vitest";

import { LOOPBACK_INTERFACE } from "@haibun/core/lib/domains/local-origin.js";
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { DEF_PROTO_OPTIONS, failWithDefaults, passWithDefaults } from "@haibun/core/lib/test/lib.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import A11yAxe from "./a11y-axe-stepper.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { BrowserFactory } from "@haibun/web-playwright/BrowserFactory.js";

import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import { EARL_ASSERTION_EDGE, EARL_LABEL, EARL_OUTCOME } from "@haibun/core/lib/domains/earl.js";
import { SEQ_PATH_LABEL, AccessQuery } from "@haibun/core/lib/domains/resources.js";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import WebPlaywright from "@haibun/web-playwright";
import { readUpTo } from "@haibun/core/lib/records/pipelines/record-reads.js";
import { MAX_PAGE_ROWS } from "@haibun/core/lib/domains/hypermedia.js";

const [PASSES, FAILS] = ["passes.html", "fails.html"];
/** A site that serves each page of the test's files. */
const site = createServer((request, response) => response.setHeader("content-type", MEDIA_TYPE.html).end(readFileSync(new URL(`../files/test${request.url}`, import.meta.url))));
const served = (page: string): string => `http://${LOOPBACK_INTERFACE}:${(site.address() as AddressInfo).port}/${page}`;

const protoOptions = {
	...DEF_PROTO_OPTIONS,
	moduleOptions: {
		[getStepperOptionName(WebPlaywright, "STORAGE")]: "StorageMem",
		[getStepperOptionName(A11yAxe, "STORAGE")]: "StorageMem",
		[getStepperOptionName(WebPlaywright, "HEADLESS")]: "true",
	},
};

beforeAll(() => new Promise<void>((resolve) => site.listen(0, LOOPBACK_INTERFACE, resolve)));
afterAll(async () => {
	site.close();
	await BrowserFactory.closeBrowsers();
});

/** A browser launch, a page load and an axe pass take as long as the machine gives them, so each case states a bound it
 *  reaches on a busy machine rather than a quick one. */
const LAUNCHES_A_BROWSER = { timeout: 60_000 };

describe("a11y test from uri", () => {
	it("passes", LAUNCHES_A_BROWSER, async () => {
		const features = [
			{
				path: "/features/test.feature",
				content: `
go to the "${served(PASSES)}" webpage
page is accessible accepting serious "99" moderate "90"
`,
			},
		];

		const res = await passWithDefaults(features, [A11yAxe, WebPlaywright, StorageMem, LogicStepper], protoOptions);
		expect(res.ok).toBe(true);
		expect(res.featureResults[0]?.stepResults[1]?.artifact).toMatchObject({ artifactType: "html" });
	});
	it("fails", LAUNCHES_A_BROWSER, async () => {
		const features = [
			{
				path: "/features/test.feature",
				content: `
go to the "${served(FAILS)}" webpage
page is accessible accepting serious "0" moderate "0"
`,
			},
		];

		const res = await failWithDefaults(features, [A11yAxe, WebPlaywright, StorageMem, LogicStepper], protoOptions);
		expect(res.ok).toBe(false);
		expect(res.featureResults[0]?.stepResults[1]?.artifact).toMatchObject({ artifactType: "html" });
		// Each rule axe applied is an assertion the checking step made, and a violation is a failed result.
		const store = res.world.shared.getStore();
		const failed = (await readUpTo(store, { accessLevel: AccessQuery.all, label: EARL_LABEL.testResult }, MAX_PAGE_ROWS))
			.filter(({ outcome }) => outcome === EARL_OUTCOME.failed)
			.map(({ id }) => String(id));
		expect(failed.length).toBeGreaterThan(0);
		const assertion = itemAt(await store.query({ predicate: EARL_ASSERTION_EDGE.result, object: itemAt(failed, 0), namedGraph: EARL_LABEL.assertion }), 0);
		const step = itemAt(await store.query({ subject: assertion.subject, predicate: EARL_ASSERTION_EDGE.wasStatedBy, namedGraph: EARL_LABEL.assertion }), 0);
		// The world doesn't declare the step type, so the test reads the step's text as a quad.
		expect(await store.get(String(step.object), "stepText", SEQ_PATH_LABEL)).toEqual(expect.stringContaining("page is accessible"));
	});

	it("records nothing of a page that its browser refuses to state what a read of it found", LAUNCHES_A_BROWSER, async () => {
		const REFUSED = "the page became one that a step may not read";
		class RefusesReads extends WebPlaywright {
			override async readPage<T>(read: Parameters<typeof WebPlaywright.prototype.readPage<T>>[0]): Promise<T> {
				await super.readPage(read);
				throw new Error(REFUSED);
			}
		}
		const content = [`go to the "${served(FAILS)}" webpage`, 'page is accessible accepting serious "99" moderate "90"'].join("\n");
		const res = await failWithDefaults([{ path: "/features/test.feature", content }], [A11yAxe, RefusesReads, StorageMem, LogicStepper], protoOptions);
		expect(JSON.stringify(res.failure)).toContain(REFUSED);
		expect(await readUpTo(res.world.shared.getStore(), { accessLevel: AccessQuery.all, label: EARL_LABEL.testResult }, MAX_PAGE_ROWS)).toEqual([]);
	});
});
