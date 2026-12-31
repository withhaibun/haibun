/**
 * The graph as an accessible document: an TGraphRenderer whose medium is semantic HTML. It is given the same placed
 * nodes and links every renderer is given: a node arrives typed and titled, a link as a directed predicate-labelled
 * statement: so the accessible reading and the WebGL view can't drift.
 *
 * Two-way: every draw rewrites the document and a status line announces what changed (a live region assistive tech
 * reads without moving focus), while the entries drive the graph through the host's own entries, activating an entry
 * opens the node, focusing one highlights it: the same paths a pointer takes.
 *
 * The reading is a script: one list in the order records were made, each line naming its actor where it has one,
 * with what it points at beneath it and a way to each of those. It states a stretch at a time and
 * carries on from where it stopped, so a graph of any size is readable and a repaint doesn't build all of it. All text
 * lands via textContent, so node names don't need escaping.
 *
 * It states what the picture shows of each node as the picture shows it: a node by what its chip reads, the active node as
 * the current entry, a node the reader dropped as pinned, a node a focus or a preview dims as dimmed, the title of each box
 * drawn around a group, and that the graph is busy while what it shows still changes.
 */
import type { TNodeNote } from "../../../domains/graph-model.js";
import { ARIA_PART } from "../../../domains/aria.js";
import { setAccessible } from "../../components/accessible-attributes.js";
import { onPointed } from "../../components/pointed.js";
import { linkEndId, type FGLink, type FGNode } from "../domains/graph-types.js";
import { DRAWN_IN_MONOCHROME, READ_STATE } from "../domains/views.js";
import { html, render } from "lit";
import { ACTION_STATUS_MARKS, REFERENCE_MARK_STYLE, TASK_STATE_MARKS, type TEventMarkerStyle } from "../../derivations/status-mark.js";
import type { OfferedStep } from "../../controllers/pane-access-controller.js";
import { stepControl } from "../../components/step-control.js";
import { referenceTpl } from "../../components/reference-statement.js";
import { graphSummary } from "./renderer.js";
import type { TDrawn, TGraphRenderer } from "../ports.js";
import type { TOffscreenShown } from "./offscreen-objects.js";
import type { FocusState } from "../derivations/focus-policy.js";
import { actionStatusOf, estimatedEffortOf, forecastOf, inReadOfNode, isReference, referenceOfNode, taskStatesOf } from "../derivations/node-presenters.js";
import { SHU_ATTR } from "../../../domains/elements.js";
import { graphEdgeKey, SHU_CONCERNS, SHU_TARGETS } from "../../../domains/concern-targets.js";
import { CONCERN_ATTRIBUTE, concernSelector, targetSelector } from "@haibun/core/lib/domains/domain-definition.js";
import { orderTimeOf } from "../derivations/time-axis.js";
import { DAY_MS } from "@haibun/core/lib/actuality/domains/record-time.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

const HTML_BUTTON = "button";
const CLICK_EVENT = "click";

/** What the medium needs from its host. */
export type TA11yRendererDeps = {
	/** The DOM region this renderer owns: it manages the region's whole subtree. */
	region(): HTMLElement | null | undefined;
	/** The lanes the active view's actors head, each with the records on it in the order the layout places them, null when the view's
	 *  lanes are not actors. The reading names each line's lane, as the picture draws it. */
	bars(): ReadonlyArray<{ id: string; label: string; nodeIds: readonly string[] }> | null;
	/** The order a lane view places its records in, lane by lane and along time, which the reading follows so it reads as the picture
	 *  does; null off a lane view, where the reading follows the order records were made. */
	order(): readonly string[] | null;
	/** What a node's chip reads, which names its entry: its name, or the value that places its depth where chips read that. */
	labelOf(n: FGNode): string;
	/** What the picture states of a node under the pointer, which its entry states as its tooltip: its name, its type and its time. */
	essentialsOf(n: FGNode): string;
	/** What the picture shows of the nodes now. */
	marks(): TReadingMarks;
	/** What an edge states beneath its predicate, undefined where it states nothing. */
	notesOf(l: FGLink): readonly string[] | undefined;
	/** The title of each box the picture draws around a group, empty while the view doesn't group its nodes. */
	groups(): readonly string[];
	/** The nodes a search found, which the reading states wherever they stand in it. */
	found(): readonly string[];
	/** The title of the group the picture draws node `n` in, undefined where it draws no groups. */
	groupOf(n: FGNode): string | undefined;
	/** Whether the picture is drawn in monochrome, which the reading states, since a type is then distinguished by its badge and group. */
	monochrome(): boolean;
	/** Whether a press on node `n` opens nothing, which its entry states in place of offering the press. */
	leadsNowhere(n: FGNode): boolean;
	/** Open the node: the same entry a pointer click drives. */
	onActivate(id: string): void;
	/** Open an edge's source: the relation is a separate choice from following its target node. */
	onEdgeActivate(sourceId: string, predicate: string, targetId: string): void;
	/** Highlight the node a reader points at in the visual media, as a pointer over the picture does, or end the highlight where they point at none. */
	onFocus(id: string | undefined): void;
	/** Whether the view places node `n` as a task a reader reschedules, as the gantt view does each bar. */
	reschedulable(n: FGNode): boolean;
	/** The write a reschedule of task `n` calls, as the graph's host offers it, whose lock its controls draw; undefined where its type states none. */
	rescheduleOffer(n: FGNode): OfferedStep | undefined;
	/** Move task `n`'s start and end by `deltaMs`: the same reschedule a pointer's drag of its bar makes. */
	onReschedule(n: FGNode, deltaMs: number): void;
	/** Optional accessible text summary appended for spatial views (`VIEW.map`, `VIEW.globe`). */
	spatialSummary?: () => string | undefined;
};

/** What the picture shows of the nodes: the active node, each node's focus tier, the nodes the reader dropped, and the objects outside the picture that
 *  are marked at its edge, with the record they are linked to. */
export type TReadingMarks = {
	active: string | null;
	tierOf: (n: FGNode) => FocusState;
	pinned: (id: string) => boolean;
	/** Whether the picture shows the node, inside the canvas and clear of what covers it. */
	shows: (id: string) => boolean;
	/** The height in px the picture draws the node at, or null before the camera can measure it. */
	drawnHeightPx: (id: string) => number | null;
	offscreen: TOffscreenShown;
};

const NODE_ID_ATTR = "data-node-id";
/** The refusal for a link whose end is a node the picture doesn't draw. */
export const linkEndsOutsideRefusal = (predicate: string, source: string, target: string): string =>
	`A11yRenderer: the link ${predicate} from ${source} to ${target} ends at a node that isn't among the nodes drawn`;
/** What the reading's status adds where the picture is drawn in monochrome. */
export const MONOCHROME_STATED = `, ${DRAWN_IN_MONOCHROME}: each type is distinguished by its badge and its group`;
const EDGE_KEY_ATTR = "data-edge-key";
const DIMMED: FocusState = "dimmed";

/** A button that is the way to node `id`: activating it opens the node, focusing it hovers the node. */
const wayTo = (doc: Document, id: string): HTMLButtonElement => {
	const b = doc.createElement(HTML_BUTTON);
	b.type = HTML_BUTTON;
	b.setAttribute(NODE_ID_ATTR, id);
	return b;
};
/** A node's line of the script, holding the entry that is the way to the node. */
const newLine = (doc: Document, id: string): { li: HTMLLIElement; entry: HTMLButtonElement } => {
	const li = doc.createElement("li");
	li.setAttribute(CONCERN_ATTRIBUTE.concern, SHU_CONCERNS["graph-node-line"]);
	const entry = wayTo(doc, id);
	// The node's own entry carries its page target; an edge's way to the same node, under another node's line, doesn't.
	entry.setAttribute(CONCERN_ATTRIBUTE.concern, SHU_CONCERNS["graph-node"]);
	entry.setAttribute(CONCERN_ATTRIBUTE.key, id);
	li.append(entry);
	return { li, entry };
};
/** The concern and the task of the reschedule control `el` is, or null where it isn't one, so a draw keeps a reader's focus on it. */
function rescheduleFocused(el: Element | null): { concern: string; key: string } | null {
	const concern = el?.getAttribute(CONCERN_ATTRIBUTE.concern);
	const key = el?.getAttribute(CONCERN_ATTRIBUTE.key);
	if (concern === undefined || concern === null || key === undefined || key === null) return null;
	return RESCHEDULE_CONTROLS.some((c) => c.concern === concern) ? { concern, key } : null;
}
const idOfEvent = (e: Event): string | undefined => (e.target as Element | null)?.closest(`[${NODE_ID_ATTR}]`)?.getAttribute(NODE_ID_ATTR) ?? undefined;

/** How far one press of a reschedule control moves a task's start and end: one day, in milliseconds. */
export const RESCHEDULE_STEP_MS = DAY_MS;

/** The reschedule controls of a task's line: each by its concern, the direction it moves the task, and the words on the control. */
const RESCHEDULE_CONTROLS = [
	{ concern: SHU_CONCERNS["graph-task-earlier"], sign: -1, words: "a day earlier" },
	{ concern: SHU_CONCERNS["graph-task-later"], sign: 1, words: "a day later" },
] as const;

/** The class of the group that holds a task's reschedule controls, and of the control that opens a reference's type. */
const CONTROLS_CLASS = "reading-controls";

/** The controls that move task `n`'s start and end, each a press at a time. Each one's text states its effect, and its title and accessible name add the task it moves. */
function rescheduleControls(doc: Document, n: FGNode, name: string, offered: OfferedStep | undefined, onReschedule: TA11yRendererDeps["onReschedule"]): HTMLSpanElement {
	const group = doc.createElement("span");
	group.className = CONTROLS_CLASS;
	const control = ({ concern, sign, words }: (typeof RESCHEDULE_CONTROLS)[number]) => {
		const moves = `move ${name} ${words}`;
		return html`<button type="button" data-concern=${concern} data-concern-key=${n.id} ${stepControl(offered, { title: moves, name: moves }, () => onReschedule(n, sign * RESCHEDULE_STEP_MS))}>${words}</button>`;
	};
	render(RESCHEDULE_CONTROLS.map(control), group);
	return group;
}

/** The statement of a reference node, with its remedy, in a span the reading holds beside the node's entry. */
function referenceStatement(doc: Document, n: FGNode): HTMLSpanElement | undefined {
	const cause = referenceOfNode(n);
	if (cause === undefined) return undefined;
	const holder = doc.createElement("span");
	holder.className = CONTROLS_CLASS;
	render(referenceTpl(cause), holder);
	return holder;
}

/** One state of a node's entry: the word, and the mark the state has where it has one. */
type TReadState = { state: string; mark?: TEventMarkerStyle };

/** The attribute of a state's chip that names the state, by which a feature and a style read it. */
const STATE_ATTR = "data-state";

/** One part of a node's entry, under the class `reading-<kind>`: the group the picture draws it in, its estimated effort, or its forecast or why it is placed nowhere. */
function readingPart(doc: Document, kind: "group" | "effort" | "forecast", text: string): HTMLSpanElement {
	const span = doc.createElement("span");
	span.className = `reading-${kind}`;
	span.textContent = text;
	return span;
}

/** The chip of one state: its mark, hidden from assistive technology, and its word, which assistive technology reads as part of the entry. */
function stateChip(doc: Document, { state, mark }: TReadState): HTMLSpanElement {
	const chip = doc.createElement("span");
	chip.className = "reading-state";
	chip.setAttribute(STATE_ATTR, state);
	if (mark !== undefined) {
		const symbol = doc.createElement("span");
		setAccessible(symbol, { "aria-hidden": "true" });
		symbol.style.color = mark.color;
		symbol.textContent = mark.symbol.glyph;
		chip.append(symbol, " ");
	}
	chip.append(state);
	return chip;
}

/** How many lines a reading states at a time. Not a limit on what can be read: the reading goes on from where it
 *  stopped, one press at a time, so a reader reaches any of it without a repaint ever building all of it. */
const READING_LINES = 200;

/** How many of a node's edges a reading states before it states how many are left. A record that stands for hundreds of
 *  others (a cluster) points at every one of them, and transcribing that is not a reading of anything. */
const EDGE_LINES = 6;

/** One edge as a reading states it: what it is, what it points at, and how many times it points there. */
type TEdgeLine = { predicate: string; targetId: string; targetName: string; count: number; notes: readonly string[] };

/** A node's edges as a reading states them: the same edge twice is listed once with its count, a few are stated, and how
 *  many are left is stated, so an edge isn't dropped quietly. */
function linesFor(edges: Map<string, TEdgeLine> | undefined): { shown: TEdgeLine[]; rest: number } {
	const said = edges ? [...edges.values()] : [];
	return { shown: said.slice(0, EDGE_LINES), rest: Math.max(0, said.length - EDGE_LINES) };
}

/** The nodes in the order a reading states them: the order `placed` gives where the view places them in one, else oldest first, a node
 *  without a time after every dated one and by name where two happened at once, so a reading is stable between draws. */
const readingOrder = (group: FGNode[], placed: readonly string[] | null): FGNode[] => {
	const at = new Map(placed?.map((id, i) => [id, i]));
	const byPlace = (n: FGNode): number => at.get(n.id) ?? Number.POSITIVE_INFINITY;
	return [...group].sort((a, b) => byPlace(a) - byPlace(b) || orderTimeOf(a.__t) - orderTimeOf(b.__t) || a.name.localeCompare(b.name));
};

export class A11yRenderer implements TGraphRenderer {
	private lastIds = new Set<string>();
	/** The nodes of the last draw that a press opens nothing of. */
	private nowhere: ReadonlySet<string> = new Set();
	/** How much of the reading is stated now, and the draw it was stated from: a reader asks for more of the same
	 *  reading, which is the last one drawn rather than a new one. */
	private reading = READING_LINES;
	private lastDrawn?: TDrawn;
	private wired: HTMLElement | null = null;
	private statusEl?: HTMLElement;
	private contentEl?: HTMLElement;
	/** The script the content holds: its list, each node's line by id with the entry that is the way to the node, and the
	 *  line that reads on past where the script stops. */
	private script?: { list: HTMLOListElement; lines: Map<string, { li: HTMLLIElement; entry: HTMLButtonElement }>; readOn?: HTMLLIElement };
	/** Whether the region states that what the graph shows still changes. */
	private busyNow: boolean | undefined;

	constructor(private readonly deps: TA11yRendererDeps) {}

	rebuildNodes(): void {
		// node shapes are a visual concern; the document rebuilds whole at every draw
	}

	/** The persistent frame inside the region: ONE status live region (recreating a live region misses announcements:
	 *  assistive tech watches an existing element for changes) and one content holder, wired with delegated listeners
	 *  once per region element. */
	private frame(region: HTMLElement): { status: HTMLElement; content: HTMLElement } {
		if (this.wired !== region || !this.statusEl || !this.contentEl) {
			this.wired = region;
			region.textContent = "";
			const doc = region.ownerDocument;
			this.statusEl = doc.createElement("p");
			setAccessible(this.statusEl, { role: "status" });
			this.contentEl = doc.createElement("div");
			this.script = undefined;
			region.append(this.statusEl, this.contentEl);
			// A press on an entry opens its node, and the focus the press gives the entry doesn't highlight the node first: a
			// highlight restates the other entries dimmed, which reflows the list, and the entry would move from under the
			// press before it ends, so the press would end on another element and wouldn't open the node.
			let pressing = false;
			region.addEventListener("pointerdown", () => {
				pressing = true;
			});
			region.addEventListener(CLICK_EVENT, (e) => {
				pressing = false;
				const id = idOfEvent(e);
				if (id) this.deps.onActivate(id);
			});
			const pointedId = (e: Event): string | undefined => {
				const pressed = pressing && e.type === "focusin";
				if (pressed) pressing = false;
				return pressed ? undefined : idOfEvent(e);
			};
			onPointed(region, pointedId, (id) => this.deps.onFocus(id));
		}
		return { status: this.statusEl, content: this.contentEl };
	}

	draw({ nodes, links }: TDrawn): void {
		this.lastDrawn = { nodes, links };
		const region = this.deps.region();
		if (!region) throw new Error("A11yRenderer: there is no region element to write the graph's text into");
		const { status, content } = this.frame(region);
		const doc = region.ownerDocument;

		const byId = new Map(nodes.map((n) => [n.id, n]));
		this.nowhere = new Set(nodes.filter((n) => this.deps.leadsNowhere(n)).map(({ id }) => id));
		const groups = this.deps.groups();
		const edgesOf = new Map<string, Map<string, TEdgeLine>>();
		for (const l of links) {
			const s = byId.get(linkEndId(l.source));
			const t = byId.get(linkEndId(l.target));
			if (!s || !t) throw new Error(linkEndsOutsideRefusal(l.predicate, linkEndId(l.source), linkEndId(l.target)));
			// An arrow, not a colon: a colon reads as "this field holds that value", and these are edges: this record
			// points at that one. The reading states which way, since the picture does.
			let lines = edgesOf.get(s.id);
			if (lines === undefined) {
				lines = new Map<string, TEdgeLine>();
				edgesOf.set(s.id, lines);
			}
			const key = `${l.predicate} ${SYMBOLS.leadsTo.glyph} ${t.id}`;
			const already = lines.get(key);
			if (already) already.count++;
			else lines.set(key, { predicate: l.predicate, targetId: t.id, targetName: this.deps.labelOf(t), count: 1, notes: this.deps.notesOf(l) ?? [] });
		}

		const ids = new Set(nodes.map((n) => n.id));
		let added = 0;
		for (const id of ids) if (!this.lastIds.has(id)) added++;
		let removed = 0;
		for (const id of this.lastIds) if (!ids.has(id)) removed++;
		const spatial = this.deps.spatialSummary?.();
		const baseSummary = `${graphSummary({ nodes, links })}${this.deps.monochrome() ? MONOCHROME_STATED : ""}`;
		const summary = spatial === undefined ? baseSummary : `${baseSummary} ${spatial}`;
		status.textContent = this.lastIds.size && (added || removed) ? `${added} added, ${removed} removed, ${summary}` : summary;
		this.lastIds = ids;

		// A repaint must not throw the reader out: note which entry holds focus and restore it on the new document.
		const focusedId = doc.activeElement?.closest(`[${NODE_ID_ATTR}]`)?.getAttribute(NODE_ID_ATTR) ?? null;
		const focusedEdge = doc.activeElement?.getAttribute(EDGE_KEY_ATTR) ?? null;
		const focusedReschedule = rescheduleFocused(doc.activeElement);
		let refocus: HTMLElement | undefined;
		// ONE reading, in the order the view places things, or the order they were made: a script of what happened, each line naming its actor and
		// what it is. Grouping split the same events into piles a reader had to reassemble; a script does not. Before it,
		// the titles of the groups the picture draws (its boxes, or a timeline's section headings), and the lifelines of a view built on actors, each of which
		// the picture labels whether or not a line stands on it.
		const actorOf = new Map<string, string>();
		const bars = this.deps.bars(); // null off a view built on actors, where a line doesn't name one
		if (bars !== null) for (const bar of bars) for (const id of bar.nodeIds) actorOf.set(id, bar.label);
		const titled: Array<[string, string, readonly string[]]> = [
			[SHU_CONCERNS["polymorphic-a11y-groups"], "the groups the picture draws", groups],
			[SHU_CONCERNS["polymorphic-a11y-lanes"], "the lifelines the view draws", bars === null ? [] : bars.map((bar) => bar.label)],
		];
		for (const [concern] of titled) content.querySelector(`:scope > ${concernSelector({ concern })}`)?.remove();
		for (const [concern, label, titles] of titled) {
			if (titles.length === 0) continue;
			const list = doc.createElement("ul");
			list.setAttribute(CONCERN_ATTRIBUTE.concern, concern);
			list.setAttribute(SHU_ATTR.ARIA_LABEL, label);
			for (const title of titles) {
				const li = doc.createElement("li");
				li.textContent = title;
				list.append(li);
			}
			content.insertBefore(list, this.script?.list ?? null);
		}
		const script = readingOrder(nodes, this.deps.order());
		const sought = this.#sought();
		const stated = script.filter(({ id }, at) => at < this.reading || sought.has(id));
		if (this.script === undefined) {
			this.script = { list: doc.createElement("ol"), lines: new Map() };
			content.append(this.script.list);
		}
		const { list, lines } = this.script;
		const counted = stated.length < script.length ? `${stated.length} of ${script.length} so far` : `${script.length}`;
		list.setAttribute(SHU_ATTR.ARIA_LABEL, `the graph as a script, in the order it was made (${counted})`);
		// A node's line stays on the document, the same element, while a draw restates it: a press a repaint lands within ends
		// on the entry it began on and opens the node, where a press across a rebuilt line ends on another element, and is lost.
		const statedIds = new Set(stated.map((n) => n.id));
		for (const [id, { li }] of lines) {
			if (statedIds.has(id)) continue;
			li.remove();
			lines.delete(id);
		}
		this.script.readOn?.remove();
		let next: ChildNode | null = list.firstChild;
		for (const n of stated) {
			const { li, entry } = lines.get(n.id) ?? newLine(doc, n.id);
			lines.set(n.id, { li, entry });
			for (const child of [...li.childNodes]) if (child !== entry) child.remove();
			const who = actorOf.get(n.id);
			if (who) li.insertBefore(doc.createTextNode(`${who}: `), entry);
			if (n.id === focusedId) refocus = entry;
			if (this.deps.reschedulable(n)) {
				const controls = rescheduleControls(doc, n, this.deps.labelOf(n), this.deps.rescheduleOffer(n), (task, deltaMs) => this.deps.onReschedule(task, deltaMs));
				li.append(controls);
				if (focusedReschedule?.key === n.id) refocus = controls.querySelector<HTMLElement>(concernSelector(focusedReschedule)) ?? refocus;
			}
			const reference = referenceStatement(doc, n);
			if (reference !== undefined) li.append(reference);
			const { shown, rest } = linesFor(edgesOf.get(n.id));
			if (shown.length > 0 || n.note !== undefined) {
				const ul = doc.createElement("ul");
				ul.append(...this.#noteLines(doc, n.note));
				for (const edge of shown) {
					// The target is the way to it: a reader who cannot see the picture follows the graph by its own
					// relationships, which is what opening a node and looking at its neighbours is for everyone else.
					const el = doc.createElement("li");
					const edgeKey = JSON.stringify([n.id, edge.predicate, edge.targetId]);
					const relation = doc.createElement(HTML_BUTTON);
					relation.type = HTML_BUTTON;
					relation.setAttribute(EDGE_KEY_ATTR, edgeKey);
					relation.setAttribute(CONCERN_ATTRIBUTE.concern, SHU_CONCERNS["polymorphic-edge"]);
					relation.setAttribute(CONCERN_ATTRIBUTE.key, graphEdgeKey(n.id, edge.predicate, edge.targetId));
					relation.setAttribute(SHU_ATTR.ARIA_LABEL, `read edge ${edge.predicate} from ${n.id} to ${edge.targetId}`);
					relation.textContent = edge.predicate;
					relation.addEventListener(CLICK_EVENT, () => this.deps.onEdgeActivate(n.id, edge.predicate, edge.targetId));
					el.append(relation, doc.createTextNode(` ${SYMBOLS.leadsTo.glyph} `));
					const to = wayTo(doc, edge.targetId);
					this.#offerPress(to, edge.targetId);
					to.textContent = edge.count > 1 ? `${edge.targetName} (${SYMBOLS.times.glyph}${edge.count})` : edge.targetName;
					if (edge.targetId === focusedId && !refocus) refocus = to;
					if (edgeKey === focusedEdge) refocus = relation;
					el.append(to);
					if (edge.notes.length > 0) el.append(doc.createTextNode(`, ${edge.notes.join("; ")}`));
					ul.append(el);
				}
				if (rest > 0) {
					const el = doc.createElement("li");
					el.textContent = `… and ${rest} more`;
					ul.append(el);
				}
				li.append(ul);
			}
			if (li === next) next = li.nextSibling;
			else list.insertBefore(li, next);
		}
		// A reading that stopped somewhere and stated so would leave a reader who cannot see the picture without a way to the
		// rest of it. It goes on from where it stopped instead, a press at a time: the reader can reach every part, and a single
		// repaint doesn't build a document of tens of thousands of lines. Focus stays on the control, which is where the reader
		// is, and it announces how much more there is each time.
		this.script.readOn = undefined;
		if (script.length > stated.length) {
			const readOn = doc.createElement("li");
			const more = doc.createElement(HTML_BUTTON);
			more.type = HTML_BUTTON;
			more.setAttribute(CONCERN_ATTRIBUTE.concern, SHU_CONCERNS["polymorphic-a11y-read-on"]);
			more.textContent = `read on: ${script.length - stated.length} more, in the same order`;
			more.addEventListener(CLICK_EVENT, () => {
				this.reading += READING_LINES;
				if (this.lastDrawn) this.draw(this.lastDrawn);
				this.deps.region()?.querySelector<HTMLElement>(targetSelector(SHU_TARGETS["polymorphic-a11y-read-on"]))?.focus();
			});
			readOn.append(more);
			list.append(readOn);
			this.script.readOn = readOn;
		}
		this.mark();

		refocus?.focus();
	}

	/** The nodes the reading states however far along it they stand, since a reader looks for them: the active node, and the first of those a search found. */
	#sought(): ReadonlySet<string> {
		const { active } = this.deps.marks();
		return new Set([...(active === null ? [] : [active]), ...this.deps.found().slice(0, READING_LINES)]);
	}

	/** State on each entry what the picture shows of its node now, in place, so the entry a reader is on keeps their focus. An
	 *  entry holds one line within the reading's width, so a change of its marks doesn't move the entries after it from under a
	 *  pointer that presses one, and the centre of a long entry stays within the reading. */
	mark(): void {
		const drawn = this.lastDrawn;
		const content = this.contentEl;
		if (drawn === undefined || content === undefined) return;
		const { active, tierOf, pinned, shows, drawnHeightPx, offscreen } = this.deps.marks();
		if ([...this.#sought()].some((id) => this.lastIds.has(id) && this.script?.lines.has(id) === false)) return this.draw(drawn);
		const byId = new Map(drawn.nodes.map((n) => [n.id, n]));
		const doc = content.ownerDocument;
		for (const entry of content.querySelectorAll<HTMLElement>(`ol > li > [${NODE_ID_ATTR}]`)) {
			const id = entry.getAttribute(NODE_ID_ATTR);
			const n = id === null ? undefined : byId.get(id);
			if (n === undefined) throw new Error(`A11yRenderer: a list entry refers to node ${id}, which wasn't in the last draw`);
			const states: TReadState[] = [
				...taskStatesOf(n).map((state) => ({ state, mark: TASK_STATE_MARKS[state] })),
				...[actionStatusOf(n)].flatMap((status) => (status === undefined ? [] : [{ state: status, mark: ACTION_STATUS_MARKS[status] }])),
				...[inReadOfNode(n)].flatMap((state) => (state === undefined ? [] : [{ state }])),
				...(isReference(n) ? [{ state: READ_STATE.reference, mark: REFERENCE_MARK_STYLE }] : []),
				...(pinned(n.id) ? [{ state: READ_STATE.pinned }] : []),
				...(tierOf(n) === DIMMED ? [{ state: READ_STATE.dimmed }] : []),
				...(shows(n.id) ? [] : [{ state: READ_STATE.outOfPicture }]),
				...(this.nowhere.has(n.id) ? [{ state: READ_STATE.nowhere }] : []),
				...(offscreen.objects.has(n.id) ? [{ state: READ_STATE.atEdge }] : offscreen.record === n.id ? [{ state: READ_STATE.joinedAtEdge }] : []),
			];
			this.#offerPress(entry, n.id);
			entry.title = this.deps.essentialsOf(n);
			const label = doc.createElement("span");
			label.className = "reading-label";
			label.setAttribute(CONCERN_ATTRIBUTE.concern, SHU_CONCERNS["graph-node-label"]);
			label.textContent = this.deps.labelOf(n);
			const chips = doc.createElement("span");
			chips.className = "reading-states";
			chips.append(...states.map((state) => stateChip(doc, state)));
			const type = doc.createElement("span");
			type.className = "reading-type";
			type.textContent = n.type;
			const effort = estimatedEffortOf(n);
			const forecast = forecastOf(n);
			const group = this.deps.groupOf(n);
			entry.replaceChildren(
				label,
				type,
				...(group === undefined ? [] : [readingPart(doc, "group", `in group ${group}`)]),
				...(effort === undefined ? [] : [readingPart(doc, "effort", effort)]),
				...(forecast === undefined ? [] : [readingPart(doc, "forecast", forecast)]),
				...(states.length === 0 ? [] : [chips]),
			);
			const height = drawnHeightPx(n.id);
			if (height === null) entry.removeAttribute(SHU_ATTR.DATA_DRAWN_HEIGHT);
			else entry.setAttribute(SHU_ATTR.DATA_DRAWN_HEIGHT, String(Math.round(height)));
			if (n.id === active) entry.setAttribute(SHU_ATTR.ARIA_CURRENT, "true");
			else entry.removeAttribute(SHU_ATTR.ARIA_CURRENT);
		}
	}

	/** Returns a line for each thing a node's note states, whole, and one for each record it names, with the way to it. */
	#noteLines(doc: Document, note: TNodeNote | undefined): HTMLLIElement[] {
		const line = (...said: (string | Node)[]): HTMLLIElement => {
			const li = doc.createElement("li");
			li.append(...said);
			return li;
		};
		const named = ({ as, record }: TNodeNote["names"][number]): HTMLLIElement => {
			const way = wayTo(doc, record.id);
			way.textContent = record.id;
			return line(`${as} `, way);
		};
		return note === undefined ? [] : [...note.lines.map(({ whole }) => line(whole)), ...note.names.map(named)];
	}

	/** States on `way`, a way to the node `id`, whether a press opens it. A way that opens nothing keeps its focus, which highlights the node. */
	#offerPress(way: HTMLElement, id: string): void {
		setAccessible(way, this.nowhere.has(id) ? { [ARIA_PART.disabled]: "true" } : {}, [ARIA_PART.disabled]);
	}

	/** State whether what the graph shows still changes: a reader waits while the region is busy, and a live region's change
	 *  is announced once it isn't. */
	busy(on: boolean): void {
		if (on === this.busyNow) return;
		const region = this.deps.region();
		if (!region) throw new Error("A11yRenderer: there is no region element to mark as busy");
		this.busyNow = on;
		setAccessible(region, { [ARIA_PART.busy]: String(on) });
	}
}
