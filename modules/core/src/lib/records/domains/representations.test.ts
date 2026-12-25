/** Which representation a type has, and the refusal of a second one. */
import { describe, expect, it } from "vitest";
import { MEDIA_TYPE } from "../../domains/media-types.js";
import { representedRefusal, Representations, type TRepresentation } from "./representations.js";

const LETTER = "Letter";
const inFormat = (mediaType: string): TRepresentation => ({ persistedAs: LETTER, mediaType, text: (id) => Promise.resolve(id) });

describe("the representations the loaded steppers declare", () => {
	it("holds the one of a type, which a read lists as a format of that type", () => {
		const n3 = inFormat(MEDIA_TYPE.n3);
		const representations = new Representations([n3]);
		expect([representations.of(LETTER), representations.of("Parcel")]).toEqual([n3, undefined]);
		expect(representations.formats()).toEqual([{ mediaType: MEDIA_TYPE.n3, of: LETTER }]);
	});

	it("refuses a second one of a type", () => {
		expect(() => new Representations([inFormat(MEDIA_TYPE.n3), inFormat(MEDIA_TYPE.turtle)])).toThrow(representedRefusal(LETTER, MEDIA_TYPE.n3, MEDIA_TYPE.turtle));
	});
});
