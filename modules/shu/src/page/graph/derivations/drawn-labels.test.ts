import { describe, expect, it } from "vitest";
import { LABEL_NEED, labelsToDraw, LEAST_LABEL_PX, mayDraw, PX_PER_LABEL, type TLabelCandidate } from "./drawn-labels.js";

const CANVAS = { left: 100, top: 50, width: 1_000, height: 800 };
const ROOM = (CANVAS.width * CANVAS.height) / PX_PER_LABEL;
/** A label in the middle of a mark 60 px wide and 12 px high, at `x` and `y` of the canvas. */
const labelAt = (id: string, x: number, y: number, over: Partial<TLabelCandidate<string>> = {}): TLabelCandidate<string> => {
	const middle = { x: CANVAS.left + x, y: CANVAS.top + y };
	const box = { x: [middle.x - 30, middle.x + 30], y: [middle.y - 6, middle.y + 6] } as const;
	return { of: id, id, need: LABEL_NEED.none, links: 0, rank: { group: 20, order: 20, depth: 0 }, box, covers: true, ...over };
};
/** `count` labels, each clear of every other. */
const clear = (count: number): TLabelCandidate<string>[] =>
	Array.from({ length: count }, (_, i) => labelAt(`n${i}`, 35 + (i % 14) * 70, 7 + Math.floor(i / 14) * 13, { links: i }));

describe("the labels a picture draws", () => {
	it("are no more than its size has room for, however many records it holds, and those of the most linked records", () => {
		for (const count of [ROOM + 1, ROOM * 2]) {
			const drawn = labelsToDraw(clear(count), CANVAS);
			expect(drawn).toHaveLength(ROOM);
			expect(drawn).toContain(`n${count - 1}`);
			expect(drawn).not.toContain("n0");
		}
	});

	it("leave out one whose middle another mark covers, and one off the canvas", () => {
		const nearer = { rank: { group: 20, order: 20, depth: -1 } };
		expect(labelsToDraw([labelAt("under", 100, 100), labelAt("over", 110, 100, nearer), labelAt("away", 2_000, 100)], CANVAS)).toEqual(["over"]);
		expect(labelsToDraw([labelAt("over", 110, 100, nearer), labelAt("under", 100, 100)], CANVAS), "whichever is held first").toEqual(["over"]);
	});

	it("keep every label a person needs: the chosen beyond the room, and what a search lights before any other", () => {
		const others = clear(ROOM + 5);
		const lit = labelAt("lit", 35, 7, { need: LABEL_NEED.lit });
		const chosen = Array.from({ length: ROOM + 3 }, (_, i) => labelAt(`chosen${i}`, 500, 500, { need: LABEL_NEED.chosen }));
		expect(labelsToDraw([...others, lit], CANVAS)).toContain("lit");
		expect(labelsToDraw([...others, ...chosen], CANVAS), "one may lie beneath another").toHaveLength(chosen.length);
	});

	it("are too small to draw below the least height, unless a person needs them", () => {
		expect([mayDraw(LABEL_NEED.none, LEAST_LABEL_PX), mayDraw(LABEL_NEED.none, LEAST_LABEL_PX - 0.1), mayDraw(LABEL_NEED.lit, 1)]).toEqual([true, false, true]);
	});
});
