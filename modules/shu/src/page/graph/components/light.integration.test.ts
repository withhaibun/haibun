/**
 * What a reader's interactions do to the light of the drawn marks, in a real browser: a hover, a preview, a type put away, the boxes of groups and the
 * end of a search each change it bit by bit, so the reader sees what changes, and the scene rests once the light is at its aim.
 */
import { EFFECT_MS } from "../domains/effects.js";
import { beforeAll, expect, test } from "vitest";
import { SHU_TAG } from "../../../domains/elements.js";
import { mountPolymorphicPage, quadsNamed, type TMountedPage, type TQuadFed } from "../../../test/polymorphic-page.js";
import { Access } from "@haibun/core/lib/domains/access-levels.js";

const [LETTER, REPLY, PERSON] = ["letter", "reply", "person"];
const PERSON_TYPE = "Person";
const QUADS: TQuadFed[] = [
	...quadsNamed([LETTER, REPLY]),
	...quadsNamed([PERSON]).map((quad): TQuadFed => ({ ...quad, namedGraph: PERSON_TYPE })),
	{ subject: REPLY, namedGraph: "Email", predicate: "inReplyTo", object: LETTER, objectType: "Email", timestamp: 0, accessLevel: Access.confidential },
];
/** How long the light is watched: past the wait of a repaint and the glide of a layout. */
const WATCHED_MS = 2500;

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	await mounted.feed(QUADS);
	await mounted.atRest();
	return () => mounted.close();
}, 90_000);

type TLit = { opacity: number };
/** The parts of the scene that the test acts on and reads. */
type TWatched = {
	nodeMap: Map<string, { __visual?: TLit }>;
	model: { hiddenGraphs: string[] };
	enclosureCtl: { enclosures: Map<string, { boxMat: TLit }>; goingOut: Set<{ boxMat: TLit }> };
	searchOverlay: { labels(): readonly TLit[] };
	setHoveredNode(id: string | null): void;
	setPreview(preview: { type: string } | null): void;
	setConfig(patch: { grouped: boolean }): void;
	setSearch(search: { words: string[]; ids: string[] } | null): void;
	arrangeModel(model: { hiddenGraphs: string[] }): void;
};
type TActs = "hover" | "leave" | "preview" | "unpreview" | "hide" | "show" | "group" | "ungroup" | "search" | "clear";

/** Does `act`, and returns the light of the person's node, the brightest group box and the search's mark in every frame from then on, in thousandths. */
const watched = (act: TActs): Promise<{ node: number[]; box: number[]; search: number[] }> =>
	mounted.page.evaluate(
		async ({ tag, act, person, letter, type, ms }) => {
			const { scene } = document.querySelector(tag) as unknown as { scene: TWatched };
			const acts: Record<TActs, () => void> = {
				hover: () => scene.setHoveredNode(letter),
				leave: () => scene.setHoveredNode(null),
				preview: () => scene.setPreview({ type: "Email" }),
				unpreview: () => scene.setPreview(null),
				hide: () => scene.arrangeModel({ ...scene.model, hiddenGraphs: [type] }),
				show: () => scene.arrangeModel({ ...scene.model, hiddenGraphs: [] }),
				group: () => scene.setConfig({ grouped: true }),
				ungroup: () => scene.setConfig({ grouped: false }),
				search: () => scene.setSearch({ words: ["letter"], ids: [letter] }),
				clear: () => scene.setSearch(null),
			};
			const seen: { node: number[]; box: number[]; search: number[] } = { node: [], box: [], search: [] };
			const thousandths = (marks: Array<TLit | undefined>): number => Math.round(1000 * Math.max(0, ...marks.map((mark) => mark?.opacity ?? 0)));
			const { enclosureCtl, searchOverlay } = scene;
			const until = performance.now() + ms;
			acts[act]();
			while (performance.now() < until) {
				seen.node.push(thousandths([scene.nodeMap.get(person)?.__visual]));
				seen.box.push(thousandths([...enclosureCtl.enclosures.values(), ...enclosureCtl.goingOut].map(({ boxMat }) => boxMat)));
				seen.search.push(thousandths([...searchOverlay.labels()]));
				await new Promise(requestAnimationFrame);
			}
			return seen;
		},
		{ tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, act, person: PERSON, letter: LETTER, type: PERSON_TYPE, ms: WATCHED_MS },
	);

/** Asserts that `lights` goes from its first value to its last by values between them, each nearer the last than the one before. */
function eases(lights: readonly number[], what: string): void {
	const [first, last] = [lights[0] ?? Number.NaN, lights.at(-1) ?? Number.NaN];
	expect(first, `${what} changes the light`).not.toBe(last);
	const between = lights.filter((light) => light !== first && light !== last);
	expect(between.length, `${what} passes between ${first} and ${last}`).toBeGreaterThan(0);
	const sorted = [...lights].sort((a, b) => (first < last ? a - b : b - a));
	expect(lights, `${what} doesn't turn back`).toEqual(sorted);
}

test.each<[TActs, TActs, "node" | "box" | "search"]>([
	["hover", "leave", "node"],
	["preview", "unpreview", "node"],
	["hide", "show", "node"],
	["group", "ungroup", "box"],
	["search", "clear", "search"],
])("eases the light as a reader does %s and then %s, and rests after each", { timeout: 60_000 }, async (does, undoes, mark) => {
	const [there, back] = [(await watched(does))[mark], (await watched(undoes))[mark]];
	eases(there, does);
	if (undoes !== "show") eases(back, undoes); // a node that comes back wears its welcome glow, and eases in only where the regulator lets decoration run
	expect(back.at(-1), "the light is what it was").toBe(there[0]);
	await mounted.atRest();
	expect(mounted.errors()).toEqual([]);
});

test("ends the hover on a record that leaves the graph, with what the picture reads of it", { timeout: 60_000 }, async () => {
	/** What the picture reads of the hovered record, and whether its panel takes a place that the marks at the edge stand clear of. */
	const read = () =>
		mounted.page.evaluate((tag) => {
			const { scene } = document.querySelector(tag) as unknown as { scene: Element & { hoverSubject: string | null } };
			const info = scene.querySelector("#polymorphic-info") as HTMLElement;
			return { hovered: scene.hoverSubject, info: info.hidden ? null : info.textContent };
		}, SHU_TAG.POLYMORPHIC_GRAPH_VIEW);
	await mounted.scene((scene, id) => (scene as unknown as TWatched).setHoveredNode(id), PERSON);
	expect(await read()).toMatchObject({ hovered: PERSON, info: expect.stringContaining(PERSON) });
	await watched("hide");
	expect(await read()).toEqual({ hovered: null, info: null });
	await watched("show");
	await mounted.atRest();
});

test("counts the panel of a hover as no cover from when the hover ends, while it fades", { timeout: 60_000 }, async () => {
	const covers = await mounted.scene((scene, id) => {
		const { offscreenObjects, setHoveredNode } = scene as unknown as TWatched & { offscreenObjects: { deps: { covers(): unknown[] } } };
		const count = (): number => offscreenObjects.deps.covers().length;
		const before = count();
		setHoveredNode.call(scene, id);
		const during = count();
		setHoveredNode.call(scene, null);
		return [during - before, count() - before];
	}, LETTER);
	expect(covers).toEqual([1, 0]);
	await mounted.atRest();
});

test("draws each change at once for a reader who prefers reduced motion", { timeout: 60_000 }, async () => {
	await mounted.page.emulateMedia({ reducedMotion: "reduce" });
	const { node } = await watched("hover");
	expect(new Set(node.slice(1)).size, `within a frame, not over ${EFFECT_MS.light} ms`).toBe(1);
	expect(node.at(-1)).toBeLessThan(1000);
	await watched("leave");
	await mounted.page.emulateMedia({ reducedMotion: "no-preference" });
});

test("lights what stands for what a link names, and a node marks the links to what it stands for", { timeout: 60_000 }, async () => {
	const more = `cluster:${PERSON_TYPE}`;
	await mounted.page.evaluate(
		({ tag, type, person }) => {
			const { scene } = document.querySelector(tag) as unknown as { scene: { model: object; setModel(model: unknown): void } };
			scene.setModel({ ...scene.model, clusters: [{ type, totalCount: 8, sampledCount: 1, omittedCount: 7, sampledSubjects: [person], displayLabels: {} }] });
		},
		{ tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, type: PERSON_TYPE, person: PERSON },
	);
	await mounted.atRest();
	const nodes = [LETTER, REPLY, PERSON, more] as string[];
	/** The nodes that are as bright as the brightest, once the graph rests with the link pointed at. */
	const lit = async (record: { id: string; type?: string } | null) => {
		await mounted.scene((scene, at) => scene.pointRecord(at), record);
		await mounted.atRest();
		return mounted.page.evaluate(
			({ tag, ids }) => {
				const { scene } = document.querySelector(tag) as unknown as { scene: TWatched };
				const lights = ids.map((id) => scene.nodeMap.get(id)?.__visual?.opacity ?? 0);
				return ids.filter((_, at) => (lights[at] ?? 0) >= Math.max(...lights) - 0.01);
			},
			{ tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, ids: nodes },
		);
	};
	for (const [what, record, stands] of [
		["a type", { id: PERSON_TYPE }, [PERSON, more]],
		["a record that isn't drawn", { id: "another-person", type: PERSON_TYPE }, [PERSON, more]],
		["a type the graph doesn't hold", { id: "Invoice" }, nodes],
		["nothing", null, nodes],
	] as const)
		expect(await lit(record), what).toEqual(stands);
	expect(await lit({ id: LETTER, type: "Email" }), "a drawn record is hovered itself").not.toContain(more);
	await lit(null);

	const marked = await mounted.page.evaluate(
		({ tag, more, type }) => {
			const { scene } = document.querySelector(tag) as unknown as { scene: { nodeMap: Map<string, unknown>; statePointed(at: { node?: unknown }): void } };
			const root = [...document.querySelectorAll(`${tag} *`)].find(({ shadowRoot }) => shadowRoot !== null)?.shadowRoot; // a view draws its links in its own root
			const link = root?.appendChild(Object.assign(document.createElement("a"), { href: `#?col=type%3A${type}` })) as HTMLElement;
			scene.statePointed({ node: scene.nodeMap.get(more) });
			const states = [getComputedStyle(link).outlineStyle];
			scene.statePointed({});
			states.push(getComputedStyle(link).outlineStyle);
			link.remove();
			return states;
		},
		{ tag: SHU_TAG.POLYMORPHIC_GRAPH_VIEW, more, type: PERSON_TYPE },
	);
	expect(marked).toEqual(["solid", "none"]);
	expect(mounted.errors()).toEqual([]);
});
