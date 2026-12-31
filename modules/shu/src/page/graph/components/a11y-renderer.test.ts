// @vitest-environment jsdom
import { SHU_ATTR, SHU_TAG } from "../../../domains/elements.js";
/**
 * The accessible document: the same draw feed every renderer gets, read as semantic HTML. These pin the reading
 * (type groups, or ONE time-ordered list in a lane view), the two-way wiring (activate opens, focus highlights),
 * the status line's delta announcements, and that focus survives a repaint.
 */
import { describe, it, expect, vi } from "vitest";
import { itemAt } from "@haibun/core/lib/domains/item-at.js";
import { A11yRenderer, linkEndsOutsideRefusal, MONOCHROME_STATED, RESCHEDULE_STEP_MS, type TA11yRendererDeps, type TReadingMarks } from "./a11y-renderer.js";
import { ARIA_PART } from "../../../domains/aria.js";
import { READ_STATE } from "../domains/views.js";
import { TASK_STATE, TASK_STATES_FIELD } from "@haibun/core/lib/records/domains/task-state.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { ACTION_STATUS_MARKS } from "../../derivations/status-mark.js";
import type { FGLink, FGNode } from "../domains/graph-types.js";
import { REFUSAL_CAUSE } from "@haibun/core/lib/domains/refusal.js";
import { REFERENCE_CAUSE_FIELD } from "../../derivations/reference.js";
import { graphEdgeKey, pageConcern, SHU_CONCERNS, SHU_TARGETS } from "../../../domains/concern-targets.js";
import { concernSelector, targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { OfferedStep } from "../../controllers/pane-access-controller.js";
import { lockedStepTitle } from "../../components/step-control.js";
import { ACTION_STATUS } from "@haibun/core/lib/domains/action-status.js";

const nodes: FGNode[] = [
	{ id: "c1", name: "a note", type: "Note", z: 36 },
	{ id: "p1", name: "the agent", type: "Principal", z: 0 },
	{ id: "c2", name: "a reply", type: "Note", z: 72 },
];
const links: FGLink[] = [{ source: "c1", target: "p1", predicate: "attributedTo" }];

function harness(over: Partial<TA11yRendererDeps> = {}) {
	const region = document.createElement("nav");
	document.body.replaceChildren(region);
	const onActivate = vi.fn();
	const onEdgeActivate = vi.fn();
	const onFocus = vi.fn();
	const onReschedule = vi.fn<TA11yRendererDeps["onReschedule"]>();
	const marks: TReadingMarks = { active: null, tierOf: () => "resting", pinned: () => false, shows: () => true, drawnHeightPx: () => null, offscreen: { objects: new Set() } };
	const deps: TA11yRendererDeps = {
		region: () => region,
		bars: () => null,
		order: () => null,
		labelOf: (n) => n.name,
		marks: () => marks,
		found: () => [],
		notesOf: () => undefined,
		groups: () => [],
		groupOf: () => undefined,
		monochrome: () => false,
		leadsNowhere: () => false,
		essentialsOf: ({ name, type }) => `${name} · ${type}`,
		onActivate,
		onEdgeActivate,
		onFocus,
		reschedulable: () => false,
		rescheduleOffer: () => undefined,
		onReschedule,
		...over,
	};
	return { renderer: new A11yRenderer(deps), region, onActivate, onEdgeActivate, onFocus, onReschedule };
}

describe("A11yRenderer: the graph as an accessible document", () => {
	it("states of a node that a press opens nothing of that it leads nowhere, and offers no press on it or on an edge's way to it, until it leads somewhere", () => {
		let nowhere = new Set(["p1"]);
		const { renderer, region } = harness({ leadsNowhere: ({ id }) => nowhere.has(id) });
		const offered = () => [...region.querySelectorAll('[data-node-id="p1"]')].map((way) => way.getAttribute(ARIA_PART.disabled));
		renderer.draw({ nodes, links });
		expect([statesOf(region, "p1"), statesOf(region, "c1"), offered()]).toEqual([[READ_STATE.nowhere], [], ["true", "true"]]);
		nowhere = new Set();
		renderer.draw({ nodes, links });
		expect([statesOf(region, "p1"), offered()]).toEqual([[], [null, null]]);
	});

	it("states after an edge what the edge states beneath its predicate, whole", () => {
		const { renderer, region } = harness({ notesOf: ({ predicate }) => (predicate === "attributedTo" ? ["allows Read:public", "ends 2050"] : undefined) });
		renderer.draw({ nodes, links: [...links, { source: "c2", target: "p1", predicate: "seenBy" }] });
		const reads = [...region.querySelectorAll("li li")].map(({ textContent }) => textContent);
		expect(reads.filter((line) => line.includes("allows Read:public; ends 2050"))).toEqual([expect.stringContaining("attributedTo")]);
	});

	it("states under a node each line of its note whole, and the way to each record the note names, which has no node of its own", () => {
		const { renderer, region, onActivate } = harness();
		const note = {
			title: "This browser's key",
			lines: [{ drawn: "allows read, +1", whole: "allows read, write" }],
			names: [{ as: "held by", record: { label: "Principal", id: "did:key:page" } }],
		};
		renderer.draw({ nodes: nodes.map((node) => (node.id === "c1" ? { ...node, name: note.title, note } : node)), links: [] });
		expect([...region.querySelectorAll("li li")].map(({ textContent }) => textContent)).toEqual(["allows read, write", "held by did:key:page"]);
		region.querySelector<HTMLElement>('li li [data-node-id="did:key:page"]')?.click();
		expect(onActivate).toHaveBeenCalledWith("did:key:page");
	});

	it("states on each node's entry, as its tooltip, what the picture states of the node under the pointer", () => {
		const { renderer, region } = harness({ essentialsOf: ({ id }) => `essentials of ${id}` });
		renderer.draw({ nodes, links });
		expect(region.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["graph-node"]("c1")))?.title).toBe("essentials of c1");
	});

	it("gives each task the view places controls that move its start and end a day at a time, through the reschedule a drag makes", () => {
		const { renderer, region, onReschedule, onActivate } = harness({ reschedulable: (n) => n.type === "Note" });
		renderer.draw({ nodes, links });
		const later = region.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["graph-task-later"]("c1")));
		const earlier = region.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["graph-task-earlier"]("c2")));
		expect(later?.textContent).toBe("a day later");
		expect(later?.getAttribute("aria-label"), "its accessible name adds the task it moves").toBe("move a note a day later");
		expect(region.querySelector(targetSelector(SHU_TARGETS["graph-task-later"]("p1"))), "a node the view doesn't place as a task has none").toBeNull();
		later?.click();
		earlier?.click();
		expect(onReschedule.mock.calls.map((call) => [call[0].id, call[1]])).toEqual([
			["c1", RESCHEDULE_STEP_MS],
			["c2", -RESCHEDULE_STEP_MS],
		]);
		expect(onActivate, "a reschedule doesn't open the task").not.toHaveBeenCalled();
	});

	it("draws the lock on the controls that move a task whose write the page may not call, and states the action it lacks", () => {
		const locked = new OfferedStep("TaskStepper-editTask", true, ActionSchema.parse("Task:write"), () => undefined);
		const { renderer, region } = harness({ reschedulable: () => true, rescheduleOffer: ({ type }) => (type === "Note" ? locked : undefined) });
		renderer.draw({ nodes, links });
		const drawn = (id: string) =>
			(["graph-task-earlier", "graph-task-later"] as const).map((control) => {
				const button = region.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS[control](id)));
				return { locked: button?.querySelector(".lock-mark") !== null, title: button?.title, name: button?.getAttribute("aria-label") };
			});
		const said = (task: string, words: string) => {
			const title = lockedStepTitle(`move ${task} ${words}`, "Task:write");
			return { locked: true, title, name: title };
		};
		expect(drawn("c1")).toEqual([said("a note", "a day earlier"), said("a note", "a day later")]);
		expect(
			drawn("p1").map((control) => control.locked),
			"a task whose write the page may call has none",
		).toEqual([false, false]);
	});

	it("keeps a reader's focus on a reschedule control across the draw the reschedule leads to", () => {
		const { renderer, region } = harness({ reschedulable: () => true });
		renderer.draw({ nodes, links });
		region.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["graph-task-later"]("c2")))?.focus();
		renderer.draw({ nodes, links });
		expect(document.activeElement).toBe(region.querySelector(targetSelector(SHU_TARGETS["graph-task-later"]("c2"))));
	});

	it("reads as one script, in the order things happened, each line naming its actor, after the lifelines the view draws", () => {
		// A reading is a script, not a filing: the same events grouped into piles left a reader to reassemble them, and
		// what a reader wants is what happened, in order.
		const dated: FGNode[] = [
			{ id: "c2", name: "a reply", type: "Note", __t: 300 },
			{ id: "p1", name: "the agent", type: "Principal", __t: 100 },
			{ id: "c1", name: "a note", type: "Note", __t: 200 },
		];
		const bars = [
			{ id: "p1", label: "the agent", nodeIds: ["c1", "c2"] },
			{ id: "p2", label: "the registry", nodeIds: [] },
		];
		const { renderer, region } = harness({ bars: () => bars });
		renderer.draw({ nodes: dated, links: [{ source: "c1", target: "p1", predicate: "attributedTo" }] });
		expect(
			[...region.querySelectorAll(`${targetSelector(SHU_TARGETS["polymorphic-a11y-lanes"])} li`)].map((li) => li.textContent),
			"each lifeline the picture draws, a lifeline that a line doesn't stand on too",
		).toEqual(["the agent", "the registry"]);
		const lists = region.querySelectorAll("ol");
		expect(lists.length, "one reading, not a pile per type").toBe(1);
		const speaker = (li: Element) => [...li.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent?.trim() ?? "")[0] ?? "";
		expect([...itemAt(lists, 0).children].map(speaker), "the actor of each line, where a line has one").toEqual(["", "the agent:", "the agent:"]);
		expect(
			[...itemAt(lists, 0).querySelectorAll(":scope > li > [data-node-id]")].map((b) => b.getAttribute("data-node-id")),
			"oldest first, whatever type each is",
		).toEqual(["p1", "c1", "c2"]);
		const edge = itemAt(lists, 0).querySelector("ul li");
		expect(edge?.textContent, "and what a line links to, under it").toBe("attributedTo → the agent");
		expect(edge?.querySelector("[data-node-id]")?.getAttribute("data-node-id"), "which is the way to that node: a reader follows the graph by its own relationships").toBe("p1");
	});

	it("summarises a fan instead of transcribing it, and reports a repeated edge once with its count", () => {
		// A cluster stands for the records it holds and points at every one of them. Listed, that is hundreds of lines
		// under one entry that a reader can't read.
		const members = Array.from({ length: 9 }, (_, at) => ({ id: `m${at}`, name: `member ${at}`, type: "SeqPath" }) as FGNode);
		const cluster: FGNode = { id: "cl", name: "+9 more", type: "SeqPath" };
		const { renderer, region } = harness();
		renderer.draw({
			nodes: [cluster, ...members],
			links: [...members.map((m) => ({ source: "cl", target: m.id, predicate: "clusterOf" })), { source: "cl", target: "m0", predicate: "clusterOf" }],
		});
		const under = [...(region.querySelector("li")?.querySelectorAll("ul li") ?? [])].map((li) => li.textContent);
		expect(under.length, "six lines and what is left, rather than every one of them").toBe(7);
		expect(under[0], "the same edge twice is listed once, with how many times").toBe("clusterOf → member 0 (×2)");
		expect(under.at(-1), "and a member isn't quietly dropped").toBe("… and 3 more");
	});

	it("goes on from where it stopped, so a member isn't out of a reader's reach", () => {
		// A reader who cannot see the picture has only this. Stating a first slice and stopping would put the rest
		// beyond them; stating all of it would build tens of thousands of lines on every repaint.
		const many: FGNode[] = Array.from({ length: 460 }, (_, at) => ({ id: `n${at}`, name: `record ${at}`, type: "SeqPath", __t: at }));
		const { renderer, region } = harness();
		renderer.draw({ nodes: many, links: [] });
		const readOn = () => region.querySelector<HTMLButtonElement>(targetSelector(SHU_TARGETS["polymorphic-a11y-read-on"]));
		expect(region.querySelectorAll("ol > li").length, "two hundred lines, and the way on").toBe(201);
		expect(readOn()?.textContent, "which states how much further it goes").toBe("read on: 260 more, in the same order");
		expect(region.querySelector("ol")?.getAttribute("aria-label"), "and the list states where it has got to").toContain("200 of 460 so far");
		expect(region.querySelector('[role="status"]')?.textContent, "while the status line states the whole").toContain("460 nodes");

		readOn()?.click();
		expect(region.querySelectorAll("ol > li").length, "the reading carries on from where it was").toBe(401);
		expect(readOn()?.textContent).toBe("read on: 60 more, in the same order");
		readOn()?.click();
		expect(region.querySelectorAll("ol > li").length, "to the end of it, where a control isn't left to press").toBe(460);
		expect(readOn(), "the way on is gone once every member is listed").toBeNull();
	});

	it("reports what can be opened: every node is an entry that acts, and the rest is text", () => {
		const { renderer, region } = harness();
		renderer.draw({ nodes, links });
		const acting = [...region.querySelectorAll("ol > li > button")];
		expect(
			acting.map((b) => b.querySelector(".reading-label")?.textContent),
			"one for each drawn node, named by its label; undated records read by name",
		).toEqual(["a note", "a reply", "the agent"]);
		expect(
			acting.map((b) => b.querySelector(".reading-type")?.textContent),
			"each states its type beside its label, apart from its states",
		).toEqual(["Note", "Note", "Principal"]);
		expect(
			acting.every((b) => b.hasAttribute("data-node-id")),
			"and each states which node it opens",
		).toBe(true);
		expect(region.querySelector('button[aria-label*="copy" i]'), "the region doesn't offer another control to press: the text is copied by selecting it").toBeNull();
	});

	it("gives each node's own entry its page target once, though an edge from another node's line leads to it too", () => {
		const { renderer, region } = harness();
		renderer.draw({ nodes, links });
		const byTarget = (target: string) => region.querySelectorAll(targetSelector(target));
		expect(region.querySelectorAll("[data-node-id='p1']").length, "the agent is reached from the note's line as well as its own").toBeGreaterThan(1);
		const holders = nodes.map(({ id }) => byTarget(SHU_TARGETS["graph-node"](id)).length);
		expect(holders, "one entry for each node holds its page target").toEqual(nodes.map(() => 1));
		expect(byTarget(SHU_TARGETS["graph-node-line"]).length, "and each node's line carries the line's page target").toBe(nodes.length);
	});

	it("activating an entry opens the node and focusing one highlights it: the pointer's own paths", () => {
		const { renderer, region, onActivate, onFocus } = harness();
		renderer.draw({ nodes, links });
		const button = region.querySelector<HTMLElement>('[data-node-id="c1"]');
		button?.click();
		expect(onActivate).toHaveBeenCalledWith("c1");
		button?.focus();
		expect(onFocus).toHaveBeenCalledWith("c1");
	});

	it("chooses an edge separately from following its target, and keeps that choice through a redraw", () => {
		const { renderer, region, onEdgeActivate } = harness();
		renderer.draw({ nodes, links });
		const id = SHU_TARGETS["polymorphic-edge"](graphEdgeKey("c1", "attributedTo", "p1"));
		const edge = region.querySelector<HTMLButtonElement>(targetSelector(id));
		expect(edge?.getAttribute("aria-label")).toBe("read edge attributedTo from c1 to p1");
		edge?.focus();
		renderer.draw({ nodes, links });
		const redrawn = region.querySelector<HTMLButtonElement>(targetSelector(id));
		expect(document.activeElement).toBe(redrawn);
		redrawn?.click();
		expect(onEdgeActivate).toHaveBeenCalledWith("c1", "attributedTo", "p1");
	});

	it("opens the node a press lands on without highlighting it first, so the entries don't reflow from under the press", () => {
		const { renderer, region, onActivate, onFocus } = harness();
		renderer.draw({ nodes, links });
		const entry = region.querySelector<HTMLElement>('ol > li > [data-node-id="c2"]');
		entry?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
		entry?.focus();
		entry?.click();
		expect(onFocus).not.toHaveBeenCalled();
		expect(onActivate).toHaveBeenCalledWith("c2");
		region.querySelector<HTMLElement>('ol > li > [data-node-id="c1"]')?.focus();
		expect(onFocus, "a keyboard reader's focus after the press highlights its node").toHaveBeenCalledWith("c1");
	});

	it("highlights the entry a pointer moves onto, and not an entry a repaint or a reflow moves under a pointer that stays", () => {
		const { renderer, region, onFocus } = harness();
		renderer.draw({ nodes, links });
		const send = (type: string, id: string) => region.querySelector<HTMLElement>(`ol > li > [data-node-id="${id}"]`)?.dispatchEvent(new PointerEvent(type, { bubbles: true }));
		send("pointermove", "c1");
		expect(onFocus).toHaveBeenLastCalledWith("c1");
		send("pointerover", "c2");
		expect(onFocus, "the entries moved under the pointer").toHaveBeenCalledTimes(1);
		send("pointermove", "c2");
		expect(onFocus, "the pointer moved onto the entry").toHaveBeenLastCalledWith("c2");
		region.dispatchEvent(new PointerEvent("pointerleave"));
		expect(onFocus, "the pointer left the reading").toHaveBeenLastCalledWith(undefined);
	});

	it("the status line announces the whole graph first, then only what changed", () => {
		const { renderer, region } = harness();
		renderer.draw({ nodes, links });
		const status = region.querySelector('[role="status"]');
		expect(status?.textContent).toBe("3 nodes (2 Note, 1 Principal) and 1 links");
		renderer.draw({ nodes: [...nodes, { id: "p2", name: "a second agent", type: "Principal", z: 10 }], links });
		expect(status?.textContent).toBe("1 added, 0 removed, 4 nodes (2 Note, 2 Principal) and 1 links");
	});

	it("the status line states that the picture is drawn in monochrome, where it is", () => {
		const { renderer, region } = harness({ monochrome: () => true });
		renderer.draw({ nodes, links });
		expect(region.querySelector('[role="status"]')?.textContent).toBe(`3 nodes (2 Note, 1 Principal) and 1 links${MONOCHROME_STATED}`);
	});

	it("a repaint keeps the reader's place: the focused entry is focused again on the new document", () => {
		const { renderer, region } = harness();
		renderer.draw({ nodes, links });
		region.querySelector<HTMLElement>('[data-node-id="c2"]')?.focus();
		renderer.draw({ nodes, links });
		expect(document.activeElement?.getAttribute("data-node-id")).toBe("c2");
	});

	it("keeps a node's entry on the document through a repaint, so a press a repaint lands within still opens the node", () => {
		const { renderer, region, onActivate } = harness();
		renderer.draw({ nodes, links });
		const entry = region.querySelector<HTMLElement>('ol > li > [data-node-id="c2"]');
		const watch = new MutationObserver(() => undefined);
		watch.observe(region, { childList: true, subtree: true });
		renderer.draw({ nodes: [...nodes, { id: "p2", name: "a second agent", type: "Principal", z: 10 }], links });
		const removed = watch.takeRecords().flatMap((record) => [...record.removedNodes]);
		expect(
			removed.filter((node) => node.contains(entry)),
			"the entry and the elements holding it stay on the document",
		).toEqual([]);
		entry?.click();
		expect(onActivate).toHaveBeenCalledWith("c2");
	});

	it("states the active node as the current entry, moves it to the next node made active, and doesn't state an entry current while the active node isn't drawn", () => {
		let active: string | null = "c1";
		const { renderer, region } = harness({
			marks: () => ({ active, tierOf: () => "resting", pinned: () => false, shows: () => true, drawnHeightPx: () => null, offscreen: { objects: new Set() } }),
		});
		renderer.draw({ nodes, links });
		const current = () => [...region.querySelectorAll('ol > li > [aria-current="true"]')].map((b) => b.getAttribute("data-node-id"));
		expect(current()).toEqual(["c1"]);
		active = "p1";
		renderer.mark();
		expect(current()).toEqual(["p1"]);
		active = null;
		renderer.mark();
		expect(current()).toEqual([]);
	});

	it("states the active node and each found one, however far along the reading they stand, in the reading's order", () => {
		const many = Array.from({ length: 1_000 }, (_, at): FGNode => ({ id: `n-${at}`, name: `node ${String(at).padStart(4, "0")}`, type: "Note", z: 0 }));
		let [active, found]: [string | null, string[]] = [null, []];
		const { renderer, region } = harness({
			marks: () => ({ active, tierOf: () => "resting", pinned: () => false, shows: () => true, drawnHeightPx: () => null, offscreen: { objects: new Set() } }),
			found: () => found,
		});
		const stated = () => [...region.querySelectorAll("ol > li > [data-node-id]")].map((entry) => entry.getAttribute("data-node-id"));
		renderer.draw({ nodes: many, links: [] });
		const opens = stated();
		expect(opens).not.toContain("n-900");
		[active, found] = ["n-900", ["n-950", "n-800", "undrawn"]];
		renderer.mark();
		expect(stated()).toEqual([...opens, "n-800", "n-900", "n-950"]);
		expect(region.querySelector('[aria-current="true"]')?.getAttribute("data-node-id")).toBe("n-900");
	});

	/** The states an entry holds as chips, in order, and the label that names it. */
	const statesOf = (region: Element, id: string): string[] =>
		[...region.querySelectorAll(`ol > li > [data-node-id="${id}"] [data-state]`)].map((chip) => chip.getAttribute("data-state") ?? "");
	const labelOf = (region: Element, id: string): string | null | undefined => region.querySelector(`ol > li > [data-node-id="${id}"] .reading-label`)?.textContent;

	it("states a task's states as one chip each in its entry, before what the picture shows of it, and names the entry by its label alone", () => {
		const task: FGNode = { id: "t1", name: "mix", type: "Action", z: 0, properties: { [TASK_STATES_FIELD]: [TASK_STATE.open, TASK_STATE.blocked] } };
		const { renderer, region } = harness({
			marks: () => ({ active: null, tierOf: () => "dimmed", pinned: () => false, shows: () => true, drawnHeightPx: () => null, offscreen: { objects: new Set() } }),
		});
		renderer.draw({ nodes: [task], links: [] });
		expect(statesOf(region, "t1")).toEqual([TASK_STATE.open, TASK_STATE.blocked, READ_STATE.dimmed]);
		expect(labelOf(region, "t1")).toBe("mix");
	});

	it("states the actionStatus of a record that holds no task state as a chip with its mark", () => {
		const done: FGNode = { id: "t2", name: "mix", type: "Action", z: 0, properties: { [TASK_STATES_FIELD]: [], [LinkRelations.ACTION_STATUS.rel]: ACTION_STATUS.completed } };
		const { renderer, region } = harness();
		renderer.draw({ nodes: [done], links: [] });
		expect(statesOf(region, "t2")).toEqual(["completed"]);
		expect(region.querySelector('[data-node-id="t2"] [data-state="completed"]')?.textContent).toContain(ACTION_STATUS_MARKS.completed.symbol.glyph);
	});

	it("states a record the store doesn't hold as a reference, with the remedy that opens the document its cause states, or its type's records", () => {
		const absent: FGNode = { id: "heat-oven", name: "heat-oven", type: "Action", properties: { _reference: true } };
		const { renderer, region } = harness();
		renderer.draw({ nodes: [absent], links: [] });
		expect(statesOf(region, "heat-oven")).toEqual([READ_STATE.reference]);
		const opens = () => JSON.parse(region.querySelector(concernSelector(pageConcern("reference-remedy")))?.getAttribute("linkTarget") ?? "null");
		expect(opens()).toEqual({ domain: "Action" });
		const document = { persistedAs: "File", id: "recipes.md" };
		const cause = { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: "Action", id: "heat-oven" }, definedBy: { record: document, held: false, featureRuns: false } };
		renderer.draw({ nodes: [{ ...absent, properties: { ...absent.properties, [REFERENCE_CAUSE_FIELD]: cause } }], links: [] });
		expect(opens()).toEqual(document);
	});

	it("states a node a focus or a preview dims, and a node the reader dropped, and stops stating either once it doesn't hold", () => {
		let dimmed = new Set(["c2"]);
		let pinned = new Set(["p1"]);
		const { renderer, region } = harness({
			marks: () => ({
				active: null,
				tierOf: (n) => (dimmed.has(n.id) ? "dimmed" : "full"),
				pinned: (id) => pinned.has(id),
				shows: () => true,
				drawnHeightPx: () => null,
				offscreen: { objects: new Set() },
			}),
		});
		renderer.draw({ nodes, links });
		expect(statesOf(region, "c2")).toEqual([READ_STATE.dimmed]);
		expect(statesOf(region, "p1")).toEqual([READ_STATE.pinned]);
		expect(statesOf(region, "c1")).toEqual([]);
		[dimmed, pinned] = [new Set(), new Set()];
		renderer.mark();
		expect([statesOf(region, "c2"), statesOf(region, "p1")]).toEqual([[], []]);
	});

	it("states a node the picture doesn't show, as a pan or a zoom leaves it, and stops once the picture shows it again", () => {
		let shown = new Set(["c1", "p1"]);
		const { renderer, region } = harness({
			marks: () => ({ active: null, tierOf: () => "full", pinned: () => false, shows: (id) => shown.has(id), drawnHeightPx: () => null, offscreen: { objects: new Set() } }),
		});
		renderer.draw({ nodes, links });
		expect([statesOf(region, "c1"), statesOf(region, "c2")]).toEqual([[], [READ_STATE.outOfPicture]]);
		shown = new Set(["c2"]);
		renderer.mark();
		expect([statesOf(region, "c1"), statesOf(region, "c2")]).toEqual([[READ_STATE.outOfPicture], []]);
	});

	it("states the height each node is drawn at, as the camera rests after a zoom, and drops it where the camera can't measure it", () => {
		let height: number | null = 12.4;
		const { renderer, region } = harness({
			marks: () => ({ active: null, tierOf: () => "full", pinned: () => false, shows: () => true, drawnHeightPx: () => height, offscreen: { objects: new Set() } }),
		});
		renderer.draw({ nodes, links });
		const drawn = () => region.querySelector(`[${SHU_ATTR.DATA_DRAWN_HEIGHT}]`)?.getAttribute(SHU_ATTR.DATA_DRAWN_HEIGHT) ?? null;
		expect(drawn()).toBe("12");
		height = 30;
		renderer.mark();
		expect(drawn()).toBe("30");
		height = null;
		renderer.mark();
		expect(drawn()).toBeNull();
	});

	it("states the work a node's record estimates, and nothing for a node that estimates none", () => {
		const { renderer, region } = harness();
		const estimated: FGNode = { id: "e1", name: "plan", type: "Action", z: 0, properties: { [LinkRelations.ESTIMATED_DURATION.rel]: "P1DT4H" } };
		renderer.draw({ nodes: [estimated, nodes[0] as FGNode], links: [] });
		const effortOf = (id: string) => region.querySelector(`[data-node-id="${id}"] .reading-effort`)?.textContent ?? null;
		expect([effortOf("e1"), effortOf("c1")]).toEqual(["1 d 4 h", null]);
	});

	it("states the start and end a node's record forecasts, and nothing for a node that forecasts none", () => {
		const { renderer, region } = harness();
		const forecast: FGNode = {
			id: "f1",
			name: "row",
			type: "Action",
			z: 0,
			properties: {
				[LinkRelations.FORECAST_START.rel]: "2026-12-10T09:00:00.000Z",
				[LinkRelations.FORECAST_END.rel]: "2026-12-10T11:00:00.000Z",
				[LinkRelations.FORECAST_AGENT.rel]: "did:key:zWorker",
			},
		};
		renderer.draw({ nodes: [forecast, nodes[0] as FGNode], links: [] });
		const forecastOf = (id: string) => region.querySelector(`[data-node-id="${id}"] .reading-forecast`)?.textContent ?? null;
		expect([forecastOf("f1"), forecastOf("c1")]).toEqual(["forecast 2026-12-10T09:00:00.000Z to 2026-12-10T11:00:00.000Z", null]);
	});

	it("states why a node's record is placed nowhere by its schedule", () => {
		const { renderer, region } = harness();
		const unplaced: FGNode = { id: "u1", name: "row", type: "Action", z: 0, properties: { [LinkRelations.FORECAST_UNPLACED.rel]: "the row u1 states no effort" } };
		renderer.draw({ nodes: [unplaced], links: [] });
		expect(region.querySelector('[data-node-id="u1"] .reading-forecast')?.textContent).toBe("unplaced: the row u1 states no effort");
	});

	it("states the objects marked at the picture's edge, and the record they are linked to", () => {
		const { renderer, region } = harness({
			marks: () => ({
				active: null,
				tierOf: () => "full",
				pinned: () => false,
				shows: () => true,
				drawnHeightPx: () => null,
				offscreen: { record: "c1", objects: new Set(["p1"]) },
			}),
		});
		renderer.draw({ nodes, links });
		expect([statesOf(region, "c1"), statesOf(region, "p1"), statesOf(region, "c2")]).toEqual([[READ_STATE.joinedAtEdge], [READ_STATE.atEdge], []]);
	});

	it("names each node by what its chip reads, which is the value that places its depth where chips read that", () => {
		const { renderer, region } = harness({ labelOf: (n) => `${n.z}` });
		renderer.draw({ nodes, links });
		expect([...region.querySelectorAll("ol > li > [data-node-id] .reading-label")].map((b) => b.textContent)).toEqual(["36", "72", "0"]);
		expect(region.querySelector("ol ul li")?.textContent, "and the way to a node names it the same").toBe("attributedTo → 0");
	});

	it("states the title of each box the picture draws around a group, and doesn't state a title while the view doesn't group", () => {
		let groups = ["Note", "Principal"];
		const { renderer, region } = harness({ groups: () => groups });
		renderer.draw({ nodes, links });
		const titles = () => [...region.querySelectorAll(`${targetSelector(SHU_TARGETS["polymorphic-a11y-groups"])} li`)].map((li) => li.textContent);
		expect(titles()).toEqual(groups);
		groups = [];
		renderer.draw({ nodes, links });
		expect(titles()).toEqual([]);
	});

	it("states on each node's entry the group the picture draws it in", () => {
		const { renderer, region } = harness({ groupOf: (n) => (n.id === "c1" ? "Alice" : undefined) });
		renderer.draw({ nodes, links });
		const entry = (id: string) => region.querySelector(concernSelector({ concern: SHU_CONCERNS["graph-node"], key: id }))?.textContent;
		expect(entry("c1")).toContain("in group Alice");
		expect(entry("c2")).not.toContain("in group");
	});

	it("states the graph busy while what it shows still changes, and at rest otherwise", () => {
		const { renderer, region } = harness();
		renderer.busy(true);
		expect(region.getAttribute("aria-busy")).toBe("true");
		renderer.busy(false);
		expect(region.getAttribute("aria-busy")).toBe("false");
	});

	it("keeps the reader's focus on their entry while it states what changed in the picture", () => {
		const { renderer, region } = harness();
		renderer.draw({ nodes, links });
		region.querySelector<HTMLElement>('[data-node-id="c2"]')?.focus();
		renderer.mark();
		expect(document.activeElement?.getAttribute("data-node-id")).toBe("c2");
	});

	it("a link naming an undrawn node is a defect, exactly as in every other medium", () => {
		const { renderer } = harness();
		expect(() => renderer.draw({ nodes, links: [{ source: "c1", target: "missing", predicate: "inReplyTo" }] })).toThrow(linkEndsOutsideRefusal("inReplyTo", "c1", "missing"));
	});
});

describe("the steps of the active record", () => {
	it("offers none in the reading, and opens the record's column when its keyboard reader activates the entry", () => {
		const { renderer, region, onActivate } = harness({
			marks: () => ({ active: "c1", tierOf: () => "full", pinned: () => false, shows: () => true, drawnHeightPx: () => null, offscreen: { objects: new Set() } }),
		});
		renderer.draw({ nodes, links });
		renderer.mark();
		expect(region.querySelector(`[${SHU_ATTR.ARIA_CURRENT}="true"]`)?.getAttribute("data-node-id"), "the reading states the active node").toBe("c1");
		expect([...region.querySelectorAll(SHU_TAG.RECORD_STEPS)], "the reading holds no steps of its own; the record's column offers them").toEqual([]);
		region.querySelector<HTMLButtonElement>(`[data-node-id="c1"]`)?.click();
		expect(onActivate).toHaveBeenCalledWith("c1");
	});
});
