import { describe, expect, it } from "vitest";
import { boxesMeet, boxHolds, type TPxBox } from "./project.js";
import { enlargedLabels, labelsToEnlarge, READABLE_LABEL_PX, type TDrawnLabel } from "./readable-labels.js";

const CANVAS = { left: 0, top: 0, width: 1000, height: 600 };
/** A label at the pixel (`x`, `y`) whose text is 2 px high, so a readable one is 5.5 times as large: 110 px by 11 px, right and down of its pixel. */
const at = (id: string, x: number, y: number, over: Partial<TDrawnLabel> = {}): TDrawnLabel => ({
	id,
	group: "Email",
	links: 0,
	noted: false,
	textPx: 2,
	at: { x, y },
	reach: { x: [0, 20], y: [0, 2] },
	...over,
});
const enlarged = (...labels: TDrawnLabel[]): string[] => [...labelsToEnlarge(labels, CANVAS)].sort();

describe("the boxes of a picture that states notes", () => {
	const heights = (...labels: TDrawnLabel[]): [string, number][] => [...enlargedLabels(labels, CANVAS)];
	it("are all enlarged to the readable height where they have the room", () => {
		expect(heights(at("a", 100, 100, { noted: true }), at("b", 400, 100))).toEqual([
			["a", READABLE_LABEL_PX],
			["b", READABLE_LABEL_PX],
		]);
	});
	it("are all enlarged to one size, at which none touches another, where they have less", () => {
		const [a, b] = [at("a", 100, 100, { noted: true }), at("b", 166, 100, { noted: true })];
		expect(heights(a, b, at("c", 600, 100)), "60 px clear for a box of 20").toEqual([
			["a", 6],
			["b", 6],
			["c", 6],
		]);
	});
	it("keep their natural size where they have no room", () => {
		expect(heights(at("a", 100, 100, { noted: true }), at("b", 121, 100, { noted: true }))).toEqual([]);
	});
});

describe("the labels a resting picture enlarges", () => {
	it("are each label that stands clear of the others", () => {
		expect(enlarged(at("a", 100, 100), at("b", 100, 200), at("c", 400, 100))).toEqual(["a", "b", "c"]);
	});

	it("never cover each other: the node with the most links keeps the place two want", () => {
		expect(enlarged(at("a", 100, 100), at("b", 115, 105, { links: 3 }))).toEqual(["b"]);
	});

	it("name each group before a further label of another", () => {
		const crowd = [at("a", 100, 100, { links: 9 }), at("b", 100, 114, { links: 8 }), at("p", 150, 118, { group: "Person" })];
		expect(enlarged(...crowd)).toEqual(["a", "p"]);
	});

	it("hide a node only to name a group that has no label clear of every node", () => {
		const person = at("p", 100, 100, { group: "Person" });
		const [under, email] = [at("under", 150, 104, { group: "Person" }), at("e", 600, 300)];
		expect(enlarged(person, under, email), "the label that hides none names the group").toEqual(["e", "under"]);
		expect(enlarged(person, at("under", 150, 104), email), "the person hides an Email, and is the one Person").toEqual(["e", "p"]);
	});

	it("take the label of a group that hides no other node, though another of the group holds more links", () => {
		expect(enlarged(at("a", 100, 100, { links: 5 }), at("under", 150, 104, { links: 1 }), at("clear", 600, 300))).toEqual(["clear", "under"]);
	});

	it("leave a label that reads already as it is, and stand clear of it", () => {
		const read = at("read", 100, 100, { textPx: READABLE_LABEL_PX, reach: { x: [0, 110], y: [0, 11] } });
		expect(enlarged(read, at("beneath", 95, 104), at("clear", 400, 400))).toEqual(["clear"]);
	});

	it("stay whole on the canvas: a label that would leave it isn't enlarged, and one the canvas doesn't show is not considered", () => {
		expect(enlarged(at("edge", 950, 300), at("outside", 2000, 300), at("inside", 200, 300))).toEqual(["inside"]);
	});

	it("cover no other enlarged label, and hide a node only to name their group, wherever they stand on a crowded canvas", () => {
		const crowd = Array.from({ length: 1500 }, (_, i) => at(`n${i}`, (i * 397) % CANVAS.width, (i * 211) % CANVAS.height, { group: `g${i % 12}`, links: i % 7 }));
		const chosen = labelsToEnlarge(crowd, CANVAS);
		const boxes = crowd.flatMap(({ id, at: { x, y } }) => (chosen.has(id) ? [{ id, box: { x: [x, x + 110], y: [y, y + 11] } satisfies TPxBox }] : []));
		expect(boxes.length).toBeGreaterThanOrEqual(12);
		for (const one of boxes) expect(boxes.filter((other) => other !== one && boxesMeet(one.box, other.box))).toEqual([]);
		const hiding = boxes.filter(({ id, box }) => crowd.some((other) => other.id !== id && boxHolds(box, { x: other.at.x + 10, y: other.at.y + 1 })));
		const groupOf = new Map(crowd.map(({ id, group }) => [id, group]));
		const first = Map.groupBy(boxes, ({ id }) => groupOf.get(id));
		for (const { id } of hiding) expect(first.get(groupOf.get(id))).toHaveLength(1);
	});
});
