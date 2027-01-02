/**
 * A node a reader drags, in a real browser: in each layout that lets a reader place its nodes, for each scope of a drag, whether the node is selected and whether a record arrives while it is held. What the reader
 * sees is one rule: a node follows the pointer and stays where it is dropped, with the nodes of the drag's scope, and the picture doesn't move under it.
 */
import { beforeAll, expect, test } from "vitest";
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { DRAG_SCOPE } from "../domains/layout-options.js";
import { VIEW, VIEW_TYPES, type ViewType } from "../domains/views.js";
import { mountPolymorphicPage, quadsNamed, type TMountedPage, type TQuadFed } from "../../../test/polymorphic-page.js";

/** A chain of three, whose middle node is dragged, and a node linked to none. */
const [FIRST, MIDDLE, LAST, ALONE] = ["n-a", "n-b", "n-c", "n-e"] as const;
const IDS = [FIRST, MIDDLE, LAST, ALONE];
const link = (subject: string, object: string): TQuadFed => ({
	subject,
	namedGraph: "Email",
	predicate: "inReplyTo",
	object,
	objectType: "Email",
	timestamp: 0,
	accessLevel: Access.confidential,
});
const QUADS = [...quadsNamed(IDS), link(FIRST, MIDDLE), link(MIDDLE, LAST)];
/** The layouts whose nodes a reader places: in the others each record's own time or place does. */
const COMPUTED: readonly string[] = [VIEW.gantt, VIEW.calendar, VIEW.sequence, VIEW.map, VIEW.globe];
const LAYOUTS = VIEW_TYPES.filter((view) => !COMPUTED.includes(view));
const MOVED = { x: 60, y: 30 };
/** The moments a node is taken at. */
const MOMENTS = ["at rest", "selected", "as a record arrives"] as const;
type TPoint = { x: number; y: number };

let mounted: TMountedPage;
beforeAll(async () => {
	mounted = await mountPolymorphicPage();
	return () => mounted.close();
}, 90_000);

/** Where each node is drawn now, without a wait, since a drag holds the scene from rest. */
const drawn = (): Promise<Record<string, TPoint>> =>
	mounted.page.evaluate((ids) => {
		const { scene } = document.querySelector("shu-polymorphic-graph-view") as unknown as { scene: { pick: { project(id: string): TPoint | null } } };
		return Object.fromEntries(ids.flatMap((id) => [scene.pick.project(id)].flatMap((at) => (at === null ? [] : [[id, { x: at.x, y: at.y }]]))));
	}, IDS);
/** Gives the scene one record more, as the stream does. */
const arrives = (id: string): Promise<void> =>
	mounted.page.evaluate(
		(quad) => {
			const { scene } = document.querySelector("shu-polymorphic-graph-view") as unknown as { scene: { model: { quads: unknown[] }; setModel(model: unknown): void } };
			const quads = [...scene.model.quads, quad];
			scene.setModel({ ...scene.model, quads, visibleQuads: quads });
		},
		quadsNamed([id])[0],
	);
/** How far each node was moved on the screen, to the pixel. */
const movedFrom = (before: Record<string, TPoint>, after: Record<string, TPoint>) =>
	Object.fromEntries(IDS.map((id) => [id, { x: Math.round((after[id]?.x ?? 0) - (before[id]?.x ?? 0)), y: Math.round((after[id]?.y ?? 0) - (before[id]?.y ?? 0)) }]));

const SCOPES = [
	[DRAG_SCOPE.one, MIDDLE, [MIDDLE]],
	[DRAG_SCOPE.component, MIDDLE, [FIRST, MIDDLE, LAST]],
] as const;
test.each(LAYOUTS.flatMap((layout) => SCOPES.map(([scope, held, moves]) => [layout, scope, held, moves] as const)))(
	"in the %s layout, a drag of scope %s leaves %s where it is dropped",
	{ timeout: 60_000 },
	async (layout, dragScope, held, moves) => {
		for (const moment of MOMENTS) {
			await mounted.page.mouse.move(1100, 5);
			await mounted.scene((scene) => scene.setSelectedSubject(null));
			await mounted.feed(QUADS);
			await mounted.scene((scene, config) => scene.setConfig(config), { viewType: layout, dragScope });
			await mounted.scene((scene, id) => scene.setSelectedSubject(id), moment === "selected" ? held : null);
			await mounted.scene((scene) => scene.fitGraph());
			const before = await mounted.projections(IDS);
			const at = before[held] as TPoint;
			await mounted.page.mouse.move(at.x, at.y);
			await mounted.page.mouse.down();
			if (moment === "as a record arrives") await arrives(`n-${layout}-${dragScope}`);
			await mounted.page.mouse.move(at.x + MOVED.x, at.y + MOVED.y, { steps: 6 });
			await mounted.framesOver(2);
			const following = movedFrom(before, await drawn());
			await mounted.page.mouse.up();
			await mounted.atRest();
			const near = ({ x, y }: TPoint) => ({ x: expect.closeTo(x, -0.5), y: expect.closeTo(y, -0.5) });
			const stays = (ids: readonly string[]) => Object.fromEntries(ids.map((id) => [id, near((moves as readonly string[]).includes(id) ? MOVED : { x: 0, y: 0 })]));
			expect(following, `${moment}: held`).toEqual(stays(IDS));
			// The layout makes room for a record that arrived among the nodes the reader didn't drag.
			const settled = moment === "as a record arrives" ? moves : IDS;
			expect(movedFrom(before, await drawn()), `${moment}: dropped`).toMatchObject(stays(settled));
		}
		expect(mounted.errors()).toEqual([]);
	},
);

test("a node taken while a change of layout moves it follows the pointer and stays where it is dropped, and the others reach their places", { timeout: 60_000 }, async () => {
	const layout = (viewType: ViewType) => mounted.scene((scene, config) => scene.setConfig(config), { viewType, dragScope: DRAG_SCOPE.one });
	await mounted.scene((scene) => scene.setSelectedSubject(null));
	await mounted.feed(QUADS);
	await layout(VIEW.lr);
	await mounted.atRest();
	await layout(VIEW.td);
	// The press and the moves are made within the frame of the page that finds the nodes gliding, since the glide ends before a mouse outside the page arrives.
	const { at, held } = await mounted.page.evaluate(
		async ({ id, by }) => {
			type TPick = { deps: { tweening(): boolean }; drag: { draggedId: string | null }; project(id: string): { x: number; y: number } | null };
			const { scene } = document.querySelector("shu-polymorphic-graph-view") as unknown as { scene: { pick: TPick; ctx: { canvas: HTMLCanvasElement } } };
			while (!scene.pick.deps.tweening()) await new Promise(requestAnimationFrame);
			const at = scene.pick.project(id);
			if (at === null) throw new Error(`the scene doesn't place ${id}`);
			const send = (type: string, x: number, y: number) =>
				scene.ctx.canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: x, clientY: y }));
			send("pointerdown", at.x, at.y);
			for (const share of [0.3, 0.6, 1]) {
				await new Promise(requestAnimationFrame);
				send("pointermove", at.x + by.x * share, at.y + by.y * share);
			}
			const held = scene.pick.drag.draggedId;
			send("pointerup", at.x + by.x, at.y + by.y);
			return { at: { x: at.x, y: at.y }, held };
		},
		{ id: MIDDLE, by: MOVED },
	);
	expect(held, "the pressed node is held").toBe(MIDDLE);
	await mounted.atRest();
	const after = await drawn();
	expect(Math.hypot((after[MIDDLE]?.x ?? 0) - at.x - MOVED.x, (after[MIDDLE]?.y ?? 0) - at.y - MOVED.y), "where it was dropped").toBeLessThan(4);
	expect((after[FIRST] as TPoint).y, "the others are laid out from the top").not.toBeCloseTo((after[LAST] as TPoint).y, -1);
	expect(mounted.errors()).toEqual([]);
});
