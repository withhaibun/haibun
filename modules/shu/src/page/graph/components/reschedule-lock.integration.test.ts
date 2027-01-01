/**
 * The controls of the graph's guide that move a task of a gantt chart, in a real browser, on a page whose authority doesn't hold the action that
 * writes the task: each control draws the lock every locked control draws, before a press opens the pane's access.
 */
import { beforeAll, expect, test } from "vitest";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { SHU_TARGETS } from "../../../domains/concern-targets.js";
import { mountPolymorphicPage, type TMountedPage } from "../../../test/polymorphic-page.js";
import { LOCKED_TASK } from "../../../test/polymorphic-routes.js";
import { VIEW } from "../domains/views.js";

const [LOCKED, OPEN] = ["mill the flour", "send the invitation"];
const task = (id: string, namedGraph: string) =>
	[LinkRelations.STARTED_AT_TIME.rel, LinkRelations.ENDED_AT_TIME.rel].map((predicate, at) => ({
		subject: id,
		namedGraph,
		predicate,
		object: `2026-12-0${1 + at}T00:00:00.000Z`,
		timestamp: 0,
		accessLevel: Access.confidential,
	}));

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.scene((scene, viewType) => scene.setConfig({ viewType, readAsDocument: true }), VIEW.gantt);
	await mounted.feed([...task(LOCKED, LOCKED_TASK), ...task(OPEN, "Email")]);
	return () => mounted.close();
}, 120_000);

test("a control that moves a task the page may not write draws the lock at the size of its label, and states the action the page lacks", { timeout: 60_000 }, async () => {
	for (const control of ["graph-task-earlier", "graph-task-later"] as const) {
		const locked = mounted.page.locator(targetSelector(SHU_TARGETS[control](LOCKED)));
		await locked.locator(".lock-mark").waitFor({ timeout: 10_000 });
		expect(await locked.getAttribute("title")).toMatch(/locked: this page's key doesn't hold ErrandStepper/);
		expect(await locked.getAttribute("aria-label")).toMatch(/^move mill the flour .*locked: this page's key doesn't hold ErrandStepper/);
		const [lock, label, xs] = await locked.evaluate((button) => {
			const probe = document.createElement("span");
			probe.style.fontSize = "var(--shu-font-xs)";
			button.append(probe);
			const sizes = [button.querySelector(".lock-mark"), button, probe].map((el) => getComputedStyle(el as Element).fontSize);
			probe.remove();
			return sizes;
		});
		expect([lock, label]).toEqual([xs, xs]);
		expect(
			await mounted.page
				.locator(targetSelector(SHU_TARGETS[control](OPEN)))
				.locator(".lock-mark")
				.count(),
			"a task whose type states no edit has none",
		).toBe(0);
	}
	expect(mounted.errors(), "page errors").toEqual([]);
});
