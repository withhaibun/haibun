/**
 * What a page waits for: the bounded `until` over a locator property, the in-frame scope, the pointer targets, the
 * scroll-away target that is gone, and the body's text. Each wait is composed by the waypoints in
 * @haibun/web-playwright/waypoints over `variable {target}.count` and `variable {target}.visible`, evaluated at the page;
 * the features below state those wayfare steps inline, the unit-level harness leaving the waypoint libraries unresolved.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";

import { failWithDefaults, passWithDefaults, TEST_BASE_OPTIONS } from "@haibun/core/lib/test/lib.js";
import Haibun from "@haibun/core/steps/haibun-stepper.js";
import WayfareStepper from "@haibun/core/steps/wayfare-stepper.js";
import { FEATURE_HEADING } from "@haibun/core/lib/domains/feature-headings.js";
import LogicStepper from "@haibun/logic/logic-stepper.js";
import { getStepperOptionName } from "@haibun/core/lib/domains/util.js";
import VariablesStepper from "@haibun/core/steps/variables-stepper.js";
import StorageMem from "@haibun/storage-mem/storage-mem-stepper.js";
import WebPlaywright from "./web-playwright-stepper.js";
import {
	DOMAIN_PAGE_LABEL,
	DOMAIN_PAGE_LOCATOR,
	DOMAIN_PAGE_ROLE,
	DOMAIN_PAGE_CONCERN,
	CLICK_MODE,
	ROLE_NAMED,
	TARGET_EXACTLY,
	TARGET_MATCHING,
} from "./domains/web-playwright.js";
import { BrowserFactory } from "./adapters/browser-factory.js";
import { typedTerm } from "@haibun/core/lib/steps/domains/binding.js";
import { slottedContentNote } from "./pipelines/page-input.js";

/** The bound of a page's waits in these features. A page action waits within it for its target to be visible, enabled and still, and a bound of 500 ms
 *  assumed a host that does so in that time: on a host that ran the whole file after a cold browser start, a click on a visible checkbox exceeded it in 4 of the 12 tests,
 *  and none of them passed or failed on what it states. A refusal the features expect also takes the whole bound, so it is no longer than a test's own timeout allows. */
const TIMEOUT_MS = 3000;
/** The variable each inlined wayfare names, matching the waypoints' own. */
const TARGET = "web page target";
const bodySet = `given ${TARGET} as ${typedTerm(DOMAIN_PAGE_LOCATOR, "body")}`;
const waitCount = (bound: string): string => `until variable ${TARGET}.count is more than "0" within "${bound}"`;
const waitGone = (bound: string): string => `until variable ${TARGET}.visible is "false" within "${bound}"`;
const steppers = [WebPlaywright, VariablesStepper, StorageMem, LogicStepper, Haibun];

afterAll(async () => {
	await BrowserFactory.closeBrowsers();
});

const moduleOptions = { [getStepperOptionName(WebPlaywright, "HEADLESS")]: "true", [getStepperOptionName(WebPlaywright, "TIMEOUT")]: String(TIMEOUT_MS) };

describe("wait for", () => {
	it("reports the function and file of an uncaught page error at the step that caused it", { timeout: 20_000 }, async () => {
		const message = "the page failed while opening a record";
		const page = `<button onclick="throwFromPage()">Open record</button><script>function throwFromPage() { throw new Error(${JSON.stringify(message)}); }</script>`;
		const server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(page));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const click = 'click "Open record"';
		const content = [`go to the "http://127.0.0.1:${port}/" webpage`, "An uncaught error includes its function and file in the failed step.", click].join("\n");
		try {
			const result = await failWithDefaults([{ path: "/features/page-error.feature", content }], steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
			const failed = result.featureResults[0]?.stepResults.find((step) => !step.ok);
			expect(failed?.in).toBe(click);
			expect(JSON.stringify(failed)).toContain(message);
			expect(JSON.stringify(failed)).toMatch(/at throwFromPage.*http:\/\/127\.0\.0\.1:/);
		} finally {
			server.close();
		}
	});

	it("activates a clipped control through accessibility without moving focus, while pointer clicks and disabled controls refuse", { timeout: 20_000 }, async () => {
		const html = `<style>#guide { position:absolute; width:1px; height:1px; clip-path:inset(50%); } #guide:focus-within { width:auto; height:auto; clip-path:none; }</style>
<button autofocus data-concern="t:focus">Keep focus</button><div id="guide"><button data-concern="t:open" onclick="this.dataset.opened='true'">Open record</button></div>
<button disabled data-concern="t:disabled" data-opened="false" onclick="this.dataset.opened='true'">Unavailable</button>`;
		const server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(html));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const target = "clipped control";
		const pointer = `click ${target}`;
		const disabled = `click disabled using ${CLICK_MODE.accessibility}`;
		const lines = [
			`go to the "http://127.0.0.1:${port}/" webpage`,
			`given ${target} as ${DOMAIN_PAGE_ROLE}:"button named exactly Open record"`,
			`given focus as ${DOMAIN_PAGE_CONCERN}:"t:focus"`,
			`given disabled as ${DOMAIN_PAGE_CONCERN}:"t:disabled"`,
			`until variable focus.focused is "true" within "${TIMEOUT_MS}ms"`,
			`click ${target} using ${CLICK_MODE.accessibility}`,
			`variable ${target}.attribute.data-opened is "true"`,
			'variable focus.focused is "true"',
			`unknown whether ${pointer}`,
			`unknown whether ${disabled}`,
			'variable disabled.attribute.data-opened is "false"',
		];
		try {
			const result = await passWithDefaults([{ path: "/features/activation.feature", content: lines.join("\n") }], steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
			expect(result.ok, JSON.stringify(result.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
		} finally {
			server.close();
		}
	});

	it("checks that a canvas is blank, and leaves one that isn't on the page or that has no 2D context unknown", { timeout: 20_000 }, async () => {
		const canvases = ["blank", "drawn", "webgl"].map((id) => `<canvas id="${id}" data-testid="${id}"></canvas>`).join("");
		const draw = "drawn.getContext('2d').fillRect(0, 0, 5, 5); webgl.transferControlToOffscreen();";
		const server = createServer((_request, response) =>
			response
				.writeHead(200, { "content-type": "text/html" })
				.end(`${canvases}<script>const [drawn, webgl] = ["drawn", "webgl"].map((id) => document.getElementById(id)); ${draw}</script>`),
		);
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const isEmpty = (id: string) => `canvas "#${id}" is empty`;
		const lines = [
			`go to the "http://127.0.0.1:${port}/" webpage`,
			isEmpty("blank"),
			`not that ${isEmpty("drawn")}`,
			...["webgl", "missing"].map((id) => `unknown whether not that ${isEmpty(id)}`),
		];
		try {
			const result = await passWithDefaults([{ path: "/features/canvas.feature", content: lines.join("\n") }], steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
			expect(result.ok, result.failure?.error.message).toBe(true);
		} finally {
			server.close();
		}
	});

	it("takes an element a line names in place, whose text holds quotes and the words between two statements", { timeout: 20_000 }, async () => {
		const page = `<label>Bread and "butter"<input></label><button onclick="this.textContent = document.querySelector('input').value">Save and close</button>`;
		const server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(page));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const lines = [
			`go to the "http://127.0.0.1:${port}/" webpage`,
			`enter "soup" into ${typedTerm(DOMAIN_PAGE_LABEL, 'Bread and "butter"')} and click ${typedTerm(DOMAIN_PAGE_ROLE, `button${ROLE_NAMED}Save and close`)}`,
			`wait for ${typedTerm(DOMAIN_PAGE_LOCATOR, 'button:has-text("soup")')}`,
		];
		try {
			const result = await passWithDefaults([{ path: "/features/in-place.feature", content: lines.join("\n") }], steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
			expect(result.ok, result.failure?.error.message).toBe(true);
		} finally {
			server.close();
		}
	});

	it("waits for a concern's element until the bound its until states, and fails where the element doesn't appear within it", { timeout: 20_000 }, async () => {
		const until = `until variable absent.count is more than "0" within "${TIMEOUT_MS}ms"`;
		const features = [{ path: "/features/wait.feature", content: `given absent as t:absent\n${until}\n` }];
		const res = await failWithDefaults(features, steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
		const failed = res.featureResults[0]?.stepResults.find((step) => !step.ok);
		expect(failed?.in, "the waited-for comparison is the step that failed").toBe(`variable absent.count is more than "0"`);
		expect(JSON.stringify(failed), "and the refusal states the comparison that didn't hold").toContain("differs");
	});

	it("doesn't match an absent element's attribute as an empty value", { timeout: 20_000 }, async () => {
		const page = '<a data-concern="t:available" href="/assets/view.js">View</a>';
		const server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(page));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const present = 'matches available.attribute.href with "*.js"';
		const absent = 'matches absent.attribute.href with "*"';
		const content = [
			`go to the "http://127.0.0.1:${port}/" webpage`,
			`given available as ${DOMAIN_PAGE_CONCERN}:"t:available"`,
			`given absent as ${DOMAIN_PAGE_CONCERN}:"t:absent"`,
			`until ${present} within "${TIMEOUT_MS}ms"`,
			`until ${absent} within "${TIMEOUT_MS}ms"`,
		].join("\n");
		try {
			const res = await failWithDefaults([{ path: "/features/attributes.feature", content }], steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
			const steps = res.featureResults[0]?.stepResults ?? [];
			expect(steps.find((step) => step.in === present)?.ok, "the existing URL matches its extension").toBe(true);
			expect(steps.find((step) => step.in === absent)?.ok, "a missing target doesn't match the empty string").toBe(false);
		} finally {
			server.close();
		}
	});

	it("orders an attribute's value by the number it states, and doesn't order one that states no number", { timeout: 20_000 }, async () => {
		const page = '<p data-concern="t:drawn" data-drawn-height="48.5" data-name="tall">Row</p>';
		const server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(page));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const holds = ['variable drawn.attribute.data-drawn-height is more than "40"', 'variable drawn.attribute.data-drawn-height is less than "100"'];
		const refuted = ['variable drawn.attribute.data-drawn-height is more than "100"', 'variable drawn.attribute.data-name is more than "1"'];
		const content = [
			`go to the "http://127.0.0.1:${port}/" webpage`,
			`given drawn as ${DOMAIN_PAGE_CONCERN}:"t:drawn"`,
			`wait for drawn`,
			...holds,
			...refuted.map((line) => `not that ${line}`),
		].join("\n");
		try {
			const res = await passWithDefaults([{ path: "/features/ordered.feature", content }], steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
			expect(res.ok, JSON.stringify(res.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
		} finally {
			server.close();
		}
	});

	it("waits within the document an iframe shows, where the container is the iframe", { timeout: 20_000 }, async () => {
		const server = createServer((_request, response) => response.end("<iframe srcdoc='<p data-concern=t:framed>In the frame</p>'></iframe>"));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const inFrame = `in the frame, variable framed.count is more than "0"`;
		const inPage = `variable framed.count is more than "0"`;
		const content = [`go to the "http://127.0.0.1:${port}/" webpage`, "given framed as t:framed", 'given the frame as page-locator:"iframe"', inFrame, inPage].join("\n");
		try {
			const res = await failWithDefaults([{ path: "/features/frame.feature", content }], steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
			const outcome = (line: string) => res.featureResults[0]?.stepResults.findLast((step) => step.in === line)?.ok;
			expect(outcome(inFrame), "found in the frame").toBe(true);
			expect(outcome(inPage), "and not in the page that frames it").toBe(false);
		} finally {
			server.close();
		}
	});

	it("points at a target as a reader does, and leaves it for the next target pointed at", { timeout: 20_000 }, async () => {
		const page = `<button data-concern="t:chip">a chip</button><button data-concern="t:elsewhere">elsewhere</button><p data-concern="t:preview" hidden>The preview</p>
<script>const chip = document.querySelector('[data-concern="t:chip"]'), preview = document.querySelector('[data-concern="t:preview"]');
chip.addEventListener("mouseenter", () => preview.hidden = false); chip.addEventListener("mouseleave", () => preview.hidden = true);</script>`;
		const server = createServer((_request, response) => response.end(page));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const shown = `until variable preview.visible is "true" within "5s"`;
		const gone = `until variable preview.visible is "false" within "5s"`;
		const content = [
			`go to the "http://127.0.0.1:${port}/" webpage`,
			...["chip", "elsewhere", "preview"].map((id) => `given ${id} as t:${id}`),
			"hover over chip",
			shown,
			"hover over elsewhere",
			gone,
		].join("\n");
		try {
			const res = await failWithDefaults([{ path: "/features/hover.feature", content }], steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
			const outcome = (inner: string) => res.featureResults[0]?.stepResults.findLast((step) => step.in === inner)?.ok;
			expect(
				[outcome(`variable preview.visible is "true"`), outcome(`variable preview.visible is "false"`)],
				"the preview shows while the pointer is on the chip, and goes when it leaves",
			).toEqual([true, true]);
		} finally {
			server.close();
		}
	});

	it("reads an element in view where a person sees the whole of it without scrolling, by the window, by each element that clips it, and by an open popover alone", {
		timeout: 20_000,
	}, async () => {
		const scrolls = "position:fixed;margin:0;inset:auto;top:0;left:0;height:4rem;overflow-y:auto";
		const listed = (names: readonly string[]) => names.map((name) => `<button style="display:block;height:3rem">${name}</button>`).join("");
		const clipping = `<div style="height:1rem;overflow:hidden"><div id=pop popover style="${scrolls}">${listed(["Raised", "Sunk"])}</div></div>`;
		const page = `<div style="height:4rem;margin-top:8rem;overflow-y:auto">${listed(["Near", "Clipped"])}</div>${clipping}<button style="margin-top:300vh">Far</button><script>pop.showPopover()</script>`;
		const server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(page));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const seen = { near: true, clipped: false, raised: true, sunk: false, far: false };
		const lines = Object.entries(seen).flatMap(([name, inView]) => [
			`given the ${name} one as ${DOMAIN_PAGE_ROLE}:"button${ROLE_NAMED}${name}"`,
			`variable the ${name} one.inView is "${inView}"`,
		]);
		try {
			const content = [`go to the "http://127.0.0.1:${port}/" webpage`, ...lines].join("\n");
			const res = await passWithDefaults([{ path: "/features/in-view.feature", content }], steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
			const failed = res.featureResults[0]?.stepResults.filter((step) => !step.ok).map((step) => [step.in, step.errorMessage]);
			expect(res.ok, res.failure?.error.message ?? JSON.stringify(failed)).toBe(true);
		} finally {
			server.close();
		}
	});

	it("locates a name whole where a target states it exactly, or by a glob where it states one, reads a literal of the union as page text or, as a CURIE, as a concern, and reads whether a box is checked, by its own state or its ARIA one", {
		timeout: 20_000,
	}, async () => {
		const page = `<label><input type=checkbox checked>Note</label><label><input type=checkbox>Notebook</label><div role=checkbox aria-checked=true aria-label=Starred></div><div role=group aria-label=Clipped style="width:5em;overflow:hidden"><div style="width:20em">wide</div></div><p data-concern="t:lone">alone</p><p data-concern="shu:actions-bar">the bar</p>`;
		const server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(page));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const lines = [
			"given the bar as shu:actions-bar",
			'variable the bar.count is "1"',
			'variable the bar.text is "the bar"',
			`given the note as ${DOMAIN_PAGE_ROLE}:"checkbox${ROLE_NAMED}${TARGET_EXACTLY}Note"`,
			`given the notes as ${DOMAIN_PAGE_ROLE}:"checkbox${ROLE_NAMED}Note"`,
			`given the notebook as ${DOMAIN_PAGE_LABEL}:"${TARGET_EXACTLY}Notebook"`,
			`given the star as ${DOMAIN_PAGE_ROLE}:"checkbox${ROLE_NAMED}${TARGET_EXACTLY}Starred"`,
			'variable the note.count is "1"',
			'variable the notes.count is "2"',
			'variable the note.checked is "true"',
			'variable the notebook.checked is "false"',
			'variable the star.checked is "true"',
			`given the page as ${DOMAIN_PAGE_LOCATOR}:"html"`,
			`given the clipped group as ${DOMAIN_PAGE_ROLE}:"group${ROLE_NAMED}Clipped"`,
			'variable the page.overflowing is "false"',
			'variable the clipped group.overflowing is "true"',
			`given the note boxes as ${DOMAIN_PAGE_ROLE}:"checkbox${ROLE_NAMED}${TARGET_MATCHING}Note*"`,
			`given the whole note as ${DOMAIN_PAGE_ROLE}:"checkbox${ROLE_NAMED}${TARGET_MATCHING}Note"`,
			'variable the note boxes.count is "2"',
			'variable the whole note.count is "1"',
			'wait until "lone" is gone',
			'wait for "alone"',
			"click the note",
			'variable the note.checked is "false"',
		];
		try {
			const res = await passWithDefaults([{ path: "/features/exactly.feature", content: [`go to the "http://127.0.0.1:${port}/" webpage`, ...lines].join("\n") }], steppers, {
				options: TEST_BASE_OPTIONS,
				moduleOptions,
			});
			const failed = res.featureResults[0]?.stepResults.filter((step) => !step.ok).map((step) => [step.in, step.errorMessage]);
			expect(res.ok, res.failure?.error.message ?? JSON.stringify(failed)).toBe(true);
		} finally {
			server.close();
		}
	});

	it("doesn't wait for a container that isn't on the page to read the elements that are there now, and waits for one that arrives to act within it", {
		timeout: 20_000,
	}, async () => {
		const page = `<script>setTimeout(() => document.body.insertAdjacentHTML("beforeend", '<div data-concern="t:late"><button>inside</button></div>'), 500);</script>`;
		const server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(page));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const content = [
			`go to the "http://127.0.0.1:${port}/" webpage`,
			`given late as ${DOMAIN_PAGE_CONCERN}:"t:late"`,
			`given nowhere as ${DOMAIN_PAGE_CONCERN}:"t:nowhere"`,
			'in late, click "inside"',
			`given absent as unknown whether in nowhere, variable late.count is more than "0"`,
		].join("\n");
		// The browser's own bound is longer than this test's, so a read that waited for the container would exceed the test's.
		const waiting = { ...moduleOptions, [getStepperOptionName(WebPlaywright, "TIMEOUT")]: "60000" };
		try {
			const res = await passWithDefaults([{ path: "/features/now.feature", content }], steppers, { options: TEST_BASE_OPTIONS, moduleOptions: waiting });
			expect(res.ok, JSON.stringify(res.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
		} finally {
			server.close();
		}
	});

	it("refuses a statement within a container that isn't on the page by the container's way and value, and states where a container slots in content a step within it doesn't reach", {
		timeout: 20_000,
	}, async () => {
		const page = `<framed-thing><button>inside</button></framed-thing>
<script>customElements.define("framed-thing", class extends HTMLElement { connectedCallback() { this.attachShadow({ mode: "open" }).innerHTML = '<div role="dialog" aria-label="framed"><slot></slot></div>'; } });</script>`;
		const server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(page));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const missing = 'in the missing, click "inside"';
		const slotted = 'in the dialog, click "inside"';
		const opened = `go to the "http://127.0.0.1:${port}/" webpage`;
		const features = [
			{ path: "/features/missing.feature", content: [opened, `given the missing as ${DOMAIN_PAGE_CONCERN}:"t:nowhere"`, missing].join("\n") },
			{ path: "/features/slotted.feature", content: [opened, `given the dialog as ${DOMAIN_PAGE_ROLE}:"dialog"`, "wait for the dialog", slotted].join("\n") },
		];
		try {
			// A run ends at its first refused feature, so each feature runs on its own.
			const results: Awaited<ReturnType<typeof failWithDefaults>>[] = [];
			for (const feature of features) results.push(await failWithDefaults([feature], steppers, { options: TEST_BASE_OPTIONS, moduleOptions }));
			const refusal = (line: string) =>
				results
					.flatMap((res) => res.featureResults)
					.flatMap((feature) => feature.stepResults)
					.findLast((step) => step.in === line)?.errorMessage;
			expect(refusal(missing), "the container that isn't on the page, by its way and value").toContain(`the container ${DOMAIN_PAGE_CONCERN} t:nowhere isn't on the page`);
			expect(refusal(slotted), "and the container whose content is slotted in from outside its tree").toContain(slottedContentNote(`${DOMAIN_PAGE_ROLE} dialog`));
		} finally {
			server.close();
		}
	});

	it("proves a wait and a read nested in a container's statement within a waypoint's proof, as a feature's own line does", { timeout: 30_000 }, async () => {
		const page = `<section data-concern="t:outer"><div data-concern="t:inner"><p data-concern="t:line">ready</p></div></section>`;
		const server = createServer((_request, response) => response.writeHead(200, { "content-type": "text/html" }).end(page));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const content = [
			`${FEATURE_HEADING.wayfare}: Read the line`,
			...["outer", "inner", "line"].map((id) => `given ${id} as ${DOMAIN_PAGE_CONCERN}:"t:${id}"`),
			`waypoint The line is ready with in outer, until variable line.text is "ready" within "5s"`,
			`${FEATURE_HEADING.wayfare}: Read the line twice within`,
			`waypoint The line reads within both with in outer, in inner, variable line.text contains "read"`,
			`go to the "http://127.0.0.1:${port}/" webpage`,
			"ensure The line is ready",
			"ensure The line reads within both",
		].join("\n");
		try {
			const res = await passWithDefaults([{ path: "/features/nested.feature", content }], [...steppers, WayfareStepper], { options: TEST_BASE_OPTIONS, moduleOptions });
			expect(res.ok, JSON.stringify(res.featureResults[0]?.stepResults.filter((step) => !step.ok).map((step) => [step.in, step.errorMessage]))).toBe(true);
		} finally {
			server.close();
		}
	});

	it("turns the wheel over a target as a reader reading back does, and waits until a target is gone", { timeout: 20_000 }, async () => {
		const page = `<div data-concern="t:log" style="height:100px;overflow:auto"><div style="height:1000px"></div></div><p data-concern="t:latest">The newest line</p>
<script>const log = document.querySelector('[data-concern="t:log"]'); log.scrollTop = 900; log.addEventListener("wheel", () => document.querySelector('[data-concern="t:latest"]').hidden = true);</script>`;
		const server = createServer((_request, response) => response.end(page));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const bind = `given ${TARGET} as ${typedTerm(DOMAIN_PAGE_CONCERN, "t:latest")}`;
		const gone = waitGone(`${TIMEOUT_MS * 2}ms`);
		const content = [
			`go to the "http://127.0.0.1:${port}/" webpage`,
			"given log as t:log",
			"given latest as t:latest",
			bind,
			waitCount(`${TIMEOUT_MS * 2}ms`),
			"scroll log up a screen",
			gone,
		].join("\n");
		try {
			const res = await failWithDefaults([{ path: "/features/gone.feature", content }], steppers, { options: TEST_BASE_OPTIONS, moduleOptions });
			expect(res.ok, JSON.stringify(res.featureResults[0]?.stepResults.filter((step) => !step.ok))).toBe(true);
			expect(
				res.featureResults[0]?.stepResults.findLast((step) => step.in === `variable ${TARGET}.visible is "false"`)?.ok,
				"the wheel reached the log, and the line it hid is gone",
			).toBe(true);
		} finally {
			server.close();
		}
	});
});

describe("see", () => {
	it("holds where the body's text contains the text, and refuses text it doesn't contain with the length of the body's text", { timeout: 20_000 }, async () => {
		const shown = "A long page of text";
		const server = createServer((_request, response) => response.end(`<p>${shown}</p>`));
		await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
		const { port } = server.address() as AddressInfo;
		const seen = `variable ${TARGET}.text contains "page of"`;
		const unseen = `variable ${TARGET}.text contains "absent words"`;
		try {
			const res = await failWithDefaults(
				[{ path: "/features/see.feature", content: [`go to the "http://127.0.0.1:${port}/" webpage`, bodySet, seen, unseen].join("\n") }],
				steppers,
				{ options: TEST_BASE_OPTIONS, moduleOptions },
			);
			const outcome = (line: string) => res.featureResults[0]?.stepResults.findLast((step) => step.in === line);
			expect(outcome(seen)?.ok, "the text the body contains").toBe(true);
			expect(JSON.stringify(outcome(unseen)), "and the refusal names the text and the body's length").toContain(`read ${shown.length} bytes in place`);
		} finally {
			server.close();
		}
	});
});
