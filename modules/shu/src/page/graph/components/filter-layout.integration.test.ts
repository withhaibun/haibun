/**
 * A filter change in a real browser. The records the filter leaves are laid out again and framed, so they don't stand on
 * among the space of the records it hid, and `hold`, the head's own toggle, keeps their places and the camera through the
 * next change. Each record's place is read in the layout's units and the framing by where the camera stands and where each
 * record draws on the canvas, both read before the filter changes and again after the layout has come to rest.
 */
import { DAY_MS as DAY } from "@haibun/core/lib/actuality/domains/record-time.js";
import { beforeAll, expect, test } from "vitest";
import { Access, LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { SHU_CONCERNS } from "../../../domains/concern-targets.js";
import { SETTINGS_GROUP } from "../../../domains/elements.js";
import { concernSelector } from "@haibun/core/lib/domains/domain-definition.js";
import type { TCameraPose } from "../domains/graph-types.js";
import type { TGraphPresenter } from "../../ports.js";
import { mountPolymorphicPage, type TMountedPage, type TPlace, type TQuadFed } from "../../../test/polymorphic-page.js";

const VIEW = "shu-polymorphic-graph-view";
/** Eight records the filter keeps (4 each of two types) stand as the graph's hubs; 24 it hides (6 each of four types) are
 *  their leaves. The first filter change hides every leaf and every edge, and the second half of what the first left. */
const KEPT = ["Email", "Note"];
const HID_FIRST = ["Person", "Task", "Agent", "File"];
const TYPES = [...KEPT, ...HID_FIRST];
const PER_TYPE: Record<string, number> = { Email: 4, Note: 4, Person: 6, Task: 6, Agent: 6, File: 6 };
const idOf = (type: string, at: number): string => `${type.toLowerCase()}-${at}`;
const idsOf = (type: string): string[] => Array.from({ length: PER_TYPE[type] ?? 0 }, (_, at) => idOf(type, at));
/** Which kept record each hidden record hangs off, so every hub holds four leaves and two hubs stand a clump apart until the
 *  filter hides the leaves between them. */
const HUB_TYPE: Record<string, string> = { Person: "Email", Task: "Email", Agent: "Note", File: "Note" };
const RECORDS = TYPES.flatMap((type) =>
	Array.from({ length: PER_TYPE[type] ?? 0 }, (unused, at) => {
		const hubType = HUB_TYPE[type];
		return { at, type, id: idOf(type, at), hub: hubType === undefined ? undefined : idsOf(hubType)[at % (PER_TYPE[hubType] ?? 1)] };
	}),
);
/** What places depth under the view's indexed basis: the date each record was written down. */
const GENERATED_AT_TIME = LinkRelations.GENERATED_AT_TIME.rel;
const FIRST_DAY = Date.parse("2026-01-05T00:00:00.000Z");
/** A record's quad, with the type of the record an edge points at, which the harness's plain quad doesn't name. */
type TFed = TQuadFed & { objectType?: string };
/** Each record's name and date, and an edge from its hub: hiding four of the types takes every leaf and every edge out of the
 *  layout, and with the leaves goes the depth their dates spread the graph over. What the filter leaves is 8 hubs standing
 *  where their clumps were, which a layout of them alone packs into a fraction of that space. */
const ALL: TFed[] = RECORDS.flatMap(({ at, type, id, hub }) => {
	const quads: TFed[] = [
		{ accessLevel: Access.confidential, subject: id, namedGraph: type, predicate: "name", object: id, timestamp: 0 },
		{
			accessLevel: Access.confidential,
			subject: id,
			namedGraph: type,
			predicate: GENERATED_AT_TIME,
			object: new Date(FIRST_DAY + (hub === undefined ? 0 : at * 60 * DAY)).toISOString(),
			timestamp: 0,
		},
	];
	if (hub !== undefined)
		quads.push({ accessLevel: Access.confidential, subject: hub, namedGraph: HUB_TYPE[type] ?? type, predicate: "relatesTo", object: id, objectType: type, timestamp: 0 });
	return quads;
});
const SURVIVORS = KEPT.flatMap(idsOf);
/** How far apart two readings of the same place may be for the record to read as having stayed put. A record that moved
 *  with the layout moves by tens of units; the layout's own jitter over a settled frame is nowhere near this. */
const STAYED_PUT_UNITS = 0.5;
/** How far apart two readings of the camera may be for it to read as unmoved. */
const CAMERA_STAYED_PUT_UNITS = 0.001;
/** How far a record must move for the layout to have laid it out again. The records stand tens of units apart. */
const MOVED_UNITS = 0.5;
/** How much closer the camera has to stand once it frames only the records the filter left, against the whole graph. */
const FRAME_CLOSER = 0.6;
/** How much smaller the gaps between the records left have to read as: before the change they stand a clump of leaves apart,
 *  after it the layout's own spacing between two records. */
const GAP_SHRINK = 0.75;

let mounted: TMountedPage;

beforeAll(async () => {
	mounted = await mountPolymorphicPage({ external: true });
	return () => mounted.close();
}, 90_000);

/** The host's side of the graph: what it calls on the view. */
const host = <A>(fn: (embedded: TGraphPresenter, arg: A) => void, arg: A) =>
	mounted.page.evaluate(`(${String(fn)})(document.querySelector(${JSON.stringify(VIEW)}), ${JSON.stringify(arg)})`);

/** Hides whole types through the graph's own filter, which is how a reader pressing a chip hides them. */
const hide = (types: readonly string[]) =>
	mounted.page.evaluate(
		({ view, hidden }) =>
			(document.querySelector(`${view} shu-graph-filter`) as unknown as { setTypeVisibility(types: readonly string[], visible: boolean): void }).setTypeVisibility(hidden, false),
		{ view: VIEW, hidden: types },
	);

/** The head's `hold` toggle, which states whether it holds. */
const holdToggle = () => mounted.page.locator(`${VIEW} [data-concern="${SHU_CONCERNS["polymorphic-hold"]}"]`);

/** Waits until the graph has no layout left to run: a coalesced relayout waits out its debounce, then the scene rests and two
 *  frames place every record at the same point. A settle can come between a layout being queued and its glide. */
const settled = async (): Promise<void> => {
	await mounted.page.waitForFunction((view: string) => {
		const scene = (document.querySelector(view) as unknown as { scene?: { repainter: { pending: boolean } } } | null)?.scene;
		return scene !== undefined && !scene.repainter.pending;
	}, VIEW);
	await mounted.atRest();
};

/** The mean distance from each record to the other record nearest it: the gaps between the records the filter left. Records
 *  a layout packed together stand at its own spacing; records left where a bigger graph had them stand apart. */
const meanGap = (places: Record<string, TPlace>): number => {
	const standing = Object.entries(places);
	return standing.reduce((total, [id, at]) => total + Math.min(...standing.filter(([other]) => other !== id).map(([, neighbour]) => apart(at, neighbour))), 0) / standing.length;
};

const apart = (a: TPlace, b: TPlace): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** How far each of `ids` moved between two readings of its place. */
const movedBy = (before: Record<string, TPlace>, after: Record<string, TPlace>, ids: readonly string[]): Record<string, number> =>
	Object.fromEntries(
		ids.map((id) => {
			const was = before[id];
			const now = after[id];
			if (was === undefined || now === undefined) throw new Error(`the graph drew no ${id} in both readings of its place`);
			return [id, apart(was, now)];
		}),
	);

/** How far the camera's position is from the centre of `places`, which is the distance a fit shortens. */
const cameraDistance = (pose: TCameraPose, places: Record<string, TPlace>): number => {
	const each = Object.values(places);
	const centre = (axis: keyof TPlace): number => each.reduce((total, p) => total + p[axis], 0) / each.length;
	return apart(pose.p, { x: centre("x"), y: centre("y"), z: centre("z") });
};

/** The canvas's box on the page, which a framing keeps every record inside. */
const canvasBox = async (): Promise<{ x: number; y: number; w: number; h: number }> =>
	mounted.page.evaluate((view: string) => {
		const canvas = document.querySelector(`${view} canvas`);
		if (canvas === null) throw new Error("the view draws no canvas");
		const at = canvas.getBoundingClientRect();
		return { x: at.x, y: at.y, w: at.width, h: at.height };
	}, VIEW);

test("places each filter disclosure beside its chips, with shown/total on the line below its name", { timeout: 30_000 }, async () => {
	await host((embedded, quads) => embedded.setQuads(quads), ALL);
	await mounted.draws(RECORDS.length);
	const filter = mounted.page.locator(`${VIEW} shu-graph-filter`);
	const settings = mounted.page.locator(`${VIEW} ${concernSelector({ concern: SHU_CONCERNS["polymorphic-settings"], key: SETTINGS_GROUP.filters })}`);
	await settings.click();
	const properties = filter.locator("details").filter({ hasText: "properties" });
	await properties.locator("summary").click();
	for (const name of ["classes", "properties"]) {
		const section = filter.locator("details").filter({ hasText: name });
		const boxes = await section.evaluate((details) => {
			const name = details.querySelector("summary > span:first-child");
			const count = details.querySelector("summary .filter-count");
			const chips = details.querySelector("shu-chip-group");
			if (!name || !count || !chips) throw new Error("the disclosure has no name, count, or chips to measure");
			const label = name.getBoundingClientRect();
			const tally = count.getBoundingClientRect();
			const row = chips.getBoundingClientRect();
			return { nameTop: label.top, nameBottom: label.bottom, nameRight: label.right, countTop: tally.top, rowTop: row.top, rowLeft: row.left };
		});
		expect(Math.abs(boxes.nameTop - boxes.rowTop), `${name}'s name and chips begin on the same row`).toBeLessThan(5);
		expect(boxes.rowLeft, `${name}'s chips stand beside its name`).toBeGreaterThanOrEqual(boxes.nameRight);
		expect(boxes.countTop, `${name}'s count is on the next line`).toBeGreaterThanOrEqual(boxes.nameBottom);
	}
	await settings.click();
});

test("narrows the graph and lays the records left out again and frames them, and keeps them put with hold on", { timeout: 180_000 }, async () => {
	// Depth from each record's date, through the view's own option, so no later patch of the view's options changes it.
	await host((graph, basis) => (graph as unknown as { setOption(change: Record<string, unknown>): void }).setOption({ zBasis: basis }), "indexed");
	await host((embedded, quads) => embedded.setQuads(quads), ALL);
	await mounted.draws(RECORDS.length);
	await mounted.atRest();

	await settled();
	const drawnBefore = await mounted.places(RECORDS.map((record) => record.id));
	const placesBefore = await mounted.places(SURVIVORS);
	const cameraBefore = await mounted.cameraHeld();

	await hide(HID_FIRST);
	await mounted.draws(SURVIVORS.length);
	await settled();
	const placesAfter = await mounted.places(SURVIVORS);
	const cameraAfter = await mounted.cameraHeld();
	expect(
		Object.entries(movedBy(placesBefore, placesAfter, SURVIVORS)).filter(([, distance]) => distance < MOVED_UNITS),
		"a record the filter left standing where the whole graph had put it",
	).toEqual([]);
	expect(meanGap(placesAfter), `the gaps between the ${SURVIVORS.length} records left, once ${HID_FIRST.length} of ${TYPES.length} types were hidden`).toBeLessThan(
		GAP_SHRINK * meanGap(placesBefore),
	);
	expect(cameraDistance(cameraAfter, placesAfter), "the camera's distance to the records it frames, once the fit landed").toBeLessThan(
		FRAME_CLOSER * cameraDistance(cameraBefore, drawnBefore),
	);
	const box = await canvasBox();
	const drawnAfter = await mounted.projections(SURVIVORS);
	expect(
		Object.entries(drawnAfter).filter(([, at]) => at.x < box.x || at.x > box.x + box.w || at.y < box.y || at.y > box.y + box.h),
		"a record the framing leaves outside the canvas",
	).toEqual([]);

	await holdToggle().click();
	expect(await holdToggle().getAttribute("aria-pressed"), "the head states that the view holds its places").toBe("true");

	await hide(["Note"]);
	await mounted.draws(idsOf("Email").length);
	await settled();
	const placesHeld = await mounted.places(idsOf("Email"));
	const cameraHeld = await mounted.cameraHeld();
	expect(
		Object.entries(movedBy(placesAfter, placesHeld, idsOf("Email"))).filter(([, distance]) => distance > STAYED_PUT_UNITS),
		"a record the layout moved while the view held its places",
	).toEqual([]);
	expect(apart(cameraHeld.p, cameraAfter.p), "the camera moved while the view held its places").toBeLessThan(CAMERA_STAYED_PUT_UNITS);
	expect(apart(cameraHeld.t, cameraAfter.t), "what the camera looks at, moved while the view held its places").toBeLessThan(CAMERA_STAYED_PUT_UNITS);
	expect(mounted.errors()).toEqual([]);
});
