/**
 * A fault a page draws, read after each line of a feature over a page of plain HTML that states a fault target in a panel's shadow root:
 * a fault no line reads fails the line after which it leaves, or the feature's last line where it stays; a line that locates the fault,
 * its host or another element of its shadow root reads it, a line that waits for it to be gone reads it, and a line that locates a region
 * around it doesn't; a fault whose element states its cause in other words, a fault drawn again with the same cause, and a fault a reload
 * draws again are one fault; and a page the session adopted isn't read.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type BrowserContext, type Locator } from "playwright";
import { failWithDefaults, freePort, passWithDefaults, TEST_BASE_OPTIONS } from "@haibun/core/lib/test/lib.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import { AStepper, declareSteps, type TFeatureStep, type TResolvedFeature } from "@haibun/core/lib/steps/domains/stepper.js";
import { declareTargets } from "@haibun/core/lib/domains/declared-at.js";
import { SHU_VOCABULARY } from "@haibun/core/lib/domains/vocabularies.js";
import WebPlaywright from "../web-playwright-stepper.js";
import { BrowserFactory } from "../adapters/browser-factory.js";
import { PageFaults, type TUnreadFault, unreadFaultSaid } from "./page-faults.js";

const { targets, concerns, declarations } = declareTargets(SHU_VOCABULARY, {
	"fault-cause": { keyed: false, fault: true, description: "The cause a panel states where something failed" },
	"fault-remedy": { keyed: false, description: "The remedy beside a fault's cause" },
	panel: { keyed: false, description: "The panel whose shadow root holds a fault" },
	region: { keyed: false, description: "The region around the panel" },
	draw: { keyed: false, description: "The control that draws the fault" },
	redraw: { keyed: false, description: "The control that draws the fault again with the same cause" },
	reword: { keyed: false, description: "The control that states the drawn fault's cause in other words" },
	withdraw: { keyed: false, description: "The control that withdraws the fault" },
	"withdraw-later": { keyed: false, description: "The control that withdraws the fault a moment later" },
});

/** A stepper whose page states the targets `declarations` declares. */
class PageTargetsStepper extends AStepper {
	description = "Declares the page targets of the test page";
	cycles = { getConcerns: () => ({ targets: declarations }) };
	steps = declareSteps({});
}

const CAUSE = "the record isn't held here";
const drawn = `<p data-concern="${concerns["fault-cause"]}">${CAUSE}</p><button data-concern="${concerns["fault-remedy"]}">read again</button>`;
const PAGE = `<main data-concern="${concerns.region}"><div data-concern="${concerns.panel}" id="panel"></div></main>
<button data-concern="${concerns.draw}" onclick="draw()">draw</button><button data-concern="${concerns.redraw}" onclick="draw()">redraw</button>
<button data-concern="${concerns.reword}" onclick="reword()">reword</button><button data-concern="${concerns.withdraw}" onclick="withdraw()">withdraw</button><button data-concern="${concerns["withdraw-later"]}" onclick="setTimeout(withdraw, 300)">later</button>
<script>const root = document.getElementById("panel").attachShadow({ mode: "open" }); function draw() { root.innerHTML = ${JSON.stringify(drawn)}; } function reword() { root.firstChild.textContent = "the record isn't held on this page"; } function withdraw() { root.innerHTML = ""; }</script>`;

/** The path of the page that draws the fault as it loads. */
const DRAWN_AT_LOAD = "/drawn";
/** The path of a page that draws two faults, each an element that states its cause in a shadow tree of its own beside a style. */
const DRAWN_BY_COMPONENTS = "/components";
const COMPONENT_CAUSES = ["the first record isn't held", "the second record isn't held"];
const COMPONENTS = `<main data-concern="${concerns.region}">${COMPONENT_CAUSES.map(() => `<x-cause data-concern="${concerns["fault-cause"]}"></x-cause>`).join("")}</main>
<script>${JSON.stringify(COMPONENT_CAUSES)}.forEach((cause, at) => { document.querySelectorAll("x-cause")[at].attachShadow({ mode: "open" }).innerHTML = "<style>b {}</style><b>" + cause + "</b>"; });</script>`;

const steppers = [WebPlaywright, VariablesStepper, StorageMem, LogicStepper, Haibun, PageTargetsStepper];
const moduleOptions = {
	[getStepperOptionName(WebPlaywright, "STORAGE")]: "StorageMem",
	[getStepperOptionName(WebPlaywright, "HEADLESS")]: "true",
	[getStepperOptionName(WebPlaywright, "TIMEOUT")]: "2000",
};

let server: Server;
let site: string;
beforeAll(async () => {
	const pages: Record<string, string> = { [DRAWN_AT_LOAD]: `${PAGE}<script>draw()</script>`, [DRAWN_BY_COMPONENTS]: COMPONENTS };
	server = createServer(({ url }, response) => response.writeHead(200, { "content-type": "text/html" }).end(pages[url ?? ""] ?? PAGE));
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	site = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
afterAll(async () => {
	await BrowserFactory.closeBrowsers();
	await new Promise((resolve) => server.close(resolve));
});

const opened = () => `go to the "${site}" webpage`;
const featureOf = (lines: string[]) => [{ path: "/features/faults.feature", content: lines.join("\n") }];
const run = (lines: string[]) => passWithDefaults(featureOf(lines), steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
const failing = (lines: string[]) => failWithDefaults(featureOf(lines), steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
const failures = (res: Awaited<ReturnType<typeof run>>) => res.featureResults[0]?.stepResults.filter((step) => !step.ok).map((step) => [step.in, step.errorMessage]);
const unread = (after: string) => unreadFaultSaid({ cause: CAUSE, component: concerns.region, after, target: targets["fault-cause"] });
const DRAW = `click ${targets.draw}`;
const WITHDRAW = `click ${targets.withdraw}`;

describe("a fault a page draws", { timeout: 30_000 }, () => {
	it("fails the line after which it leaves where no line reads it", async () => {
		const res = await failing([opened(), DRAW, WITHDRAW, `wait for ${targets.region}`]);
		expect(failures(res)).toEqual([[WITHDRAW, unread(DRAW)]]);
	});

	it("fails the feature's last line where it stays and no line reads it", async () => {
		const last = `wait for ${targets.region}`;
		const res = await failing([opened(), DRAW, last]);
		expect(failures(res)).toEqual([[last, unread(DRAW)]]);
	});

	it("is judged at the feature's last line, not at a line of another scenario that holds the same place in its scenario", async () => {
		const res = await run(["Scenario: drawn", opened(), DRAW, "Scenario: read", `wait for ${targets["fault-cause"]}`, WITHDRAW]);
		expect(res.ok, JSON.stringify(failures(res))).toBe(true);
	});

	it("fails nothing where a line locates it, its panel, or another element of its shadow root", async () => {
		for (const reading of [targets["fault-cause"], targets.panel, targets["fault-remedy"]]) {
			const res = await run([opened(), DRAW, `wait for ${reading}`, WITHDRAW]);
			expect(res.ok, `${reading}: ${JSON.stringify(failures(res))}`).toBe(true);
		}
	});

	it("is read by a line that waits for it to be gone", async () => {
		const res = await run([opened(), DRAW, `click ${targets["withdraw-later"]}`, `wait until ${targets["fault-cause"]} is gone`]);
		expect(res.ok, JSON.stringify(failures(res))).toBe(true);
	});

	it("isn't read by a line that locates a region around it", async () => {
		const res = await failing([opened(), DRAW, `wait for ${targets.region}`, WITHDRAW, `wait for ${targets.region}`]);
		expect(failures(res)).toEqual([[WITHDRAW, unread(DRAW)]]);
	});

	it("stays one fault where its element states its cause in other words", async () => {
		const res = await run([opened(), DRAW, `wait for ${targets["fault-cause"]}`, `click ${targets.reword}`, WITHDRAW]);
		expect(res.ok, JSON.stringify(failures(res))).toBe(true);
	});

	it("is one fault where it is drawn again with the same cause", async () => {
		const res = await run([opened(), DRAW, `wait for ${targets["fault-cause"]}`, `click ${targets.redraw}`, WITHDRAW]);
		expect(res.ok, JSON.stringify(failures(res))).toBe(true);
	});
});

describe("a fault a page draws as it loads", { timeout: 30_000 }, () => {
	const loaded = () => `go to the "${new URL(DRAWN_AT_LOAD, site)}" webpage`;

	it("is one fault where a reload draws it again, though the document that held its first element is gone", async () => {
		const res = await run([loaded(), `wait for ${targets["fault-cause"]}`, "reload page", `wait for ${targets.region}`]);
		expect(res.ok, JSON.stringify(failures(res))).toBe(true);
	});

	it("fails the feature's last line where no line reads it before or after the reload", async () => {
		const last = `wait for ${targets.region}`;
		const res = await failing([loaded(), "reload page", last]);
		expect(failures(res)).toEqual([[last, unread(loaded())]]);
	});
});

describe("a fault whose element states its cause in a shadow tree", { timeout: 30_000 }, () => {
	it("is identified by the words the page shows, so two causes are two faults", async () => {
		const line = `go to the "${new URL(DRAWN_BY_COMPONENTS, site)}" webpage`;
		const [[at, said] = []] = failures(await failing([line])) ?? [];
		expect(at).toBe(line);
		for (const cause of COMPONENT_CAUSES) expect(said).toContain(unreadFaultSaid({ cause, component: concerns.region, after: line, target: targets["fault-cause"] }));
	});
});

describe("a read of a page that is replaced while it is read", { timeout: 30_000 }, () => {
	const [drew, moved, last] = ["draws", "moves", "ends"].map((line, at) => ({ in: line, seqPath: [0, 1, 0, at + 1] })) as [TFeatureStep, TFeatureStep, TFeatureStep];
	/** The fault that the lines state after a line locates a target whose elements are found once the page is at `path`. */
	const faultsAfterMoveTo = async (path: string): Promise<{ moved: TUnreadFault[]; last: TUnreadFault[] }> => {
		const browser = await chromium.launch();
		try {
			const page = await browser.newPage();
			await page.goto(new URL(DRAWN_AT_LOAD, site).href);
			const faults = new PageFaults();
			await faults.startFeature({
				featureSteps: [drew, moved, last].map((line) => ({ ...line, seqPath: line.seqPath.slice(-1), action: { actionName: "wait" } })),
			} as TResolvedFeature);
			await faults.afterLine(page, [concerns["fault-cause"]], [], drew);
			let going: Promise<unknown> | undefined;
			const leaving = { page: () => page, elementHandles: async () => (await (going ??= page.goto(new URL(path, site).href)), []) } as unknown as Locator;
			return {
				moved: await faults.afterLine(page, [concerns["fault-cause"]], [{ target: "leaving", locator: leaving }], moved),
				last: await faults.afterLine(page, [concerns["fault-cause"]], [], last),
			};
		} finally {
			await browser.close();
		}
	};
	const unreadFault = { cause: CAUSE, component: concerns.region, after: drew.in, target: targets["fault-cause"] };

	it("reads the page that replaces it, whose fault of the same cause is the one kept", async () => {
		expect(await faultsAfterMoveTo(DRAWN_AT_LOAD)).toEqual({ moved: [], last: [unreadFault] });
	});

	it("reports the fault kept for the page that left, where the page that replaces it draws none", async () => {
		expect(await faultsAfterMoveTo("/")).toEqual({ moved: [unreadFault], last: [] });
	});
});

describe("a page the session adopted", { timeout: 30_000 }, () => {
	let owners: BrowserContext;
	let profile: string;
	let endpoint: string;
	beforeAll(async () => {
		const port = await freePort();
		profile = mkdtempSync(join(tmpdir(), "haibun-faults-"));
		owners = await chromium.launchPersistentContext(profile, { headless: true, args: [`--remote-debugging-port=${port}`] });
		endpoint = `http://127.0.0.1:${port}`;
	});
	afterAll(async () => {
		await owners.close();
		rmSync(profile, { recursive: true, force: true });
	});

	it("isn't read, since its faults are its owner's browsing", async () => {
		const res = await run([`connect to the browser endpoint "${endpoint}"`, opened(), DRAW, `wait for ${targets.region}`]);
		expect(res.ok, JSON.stringify(failures(res))).toBe(true);
	});
});
