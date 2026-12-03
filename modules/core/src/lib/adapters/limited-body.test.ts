import { describe, expect, it } from "vitest";
import { limitedBody } from "./limited-body.js";

const LIMIT = 8;
const bytes = (length: number): Uint8Array => new Uint8Array(length).fill(1);
/** A response whose body arrives in `pieces`, with the length its header states where it states one. */
const responseOf = (pieces: readonly Uint8Array[], stated?: number): Response =>
	new Response(
		new ReadableStream({
			start: (controller) => {
				for (const piece of pieces) controller.enqueue(piece);
				controller.close();
			},
		}),
		{ headers: stated === undefined ? {} : { "content-length": String(stated) } },
	);

describe("a body read to a stated size", () => {
	it("reads a body at or below the limit whole, across its pieces", async () => {
		expect(await limitedBody(responseOf([bytes(3), bytes(5)]), LIMIT)).toEqual(bytes(LIMIT));
	});

	it("refuses a body whose pieces pass the limit, and one whose stated length passes it before a piece is read", async () => {
		expect(await limitedBody(responseOf([bytes(5), bytes(4)]), LIMIT)).toBeUndefined();
		expect(await limitedBody(responseOf([], LIMIT + 1), LIMIT)).toBeUndefined();
	});
});
