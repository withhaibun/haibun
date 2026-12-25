/** Where a reader was at each entry of the browser's history, over a history held in memory. */
import { describe, expect, it } from "vitest";
import { Cell } from "@haibun/core/lib/machines/cell.js";
import { HeldHistory } from "../../test/held-history.js";
import { NO_PLACES, type TPlaces } from "../domains/entry-places.js";
import { EntryPlaces } from "./entry-places.js";

/** The places of a page whose one pane stands at the row `row`. */
const at = (row: number): TPlaces => ({ query: { set: {}, scrolled: { rows: row }, focused: false } });

/** A page that opens on `history`, and what it adds and reads there. */
function aPage(history: HeldHistory) {
	const returned = new Cell<TPlaces>(NO_PLACES);
	const reader = { places: NO_PLACES };
	const places = new EntryPlaces({ address: history, returned, shown: () => reader.places });
	history.onArrival(() => places.arrived());
	return {
		/** Moves the reader to `row`. */
		reads: (row: number) => void (reader.places = at(row)),
		returned: () => returned.get(),
		push: (address: string) => history.push(address, places.next()),
		ends: () => places.stop(),
	};
}

describe("the places of the history's entries", () => {
	it("returns a reader on Back and Forward to where they left each entry, and nowhere at an entry they add", () => {
		const history = new HeldHistory("https://site.example/spa");
		const page = aPage(history);
		page.reads(40);
		page.push("#?col=a");
		expect(page.returned()).toEqual(NO_PLACES);
		page.reads(7);
		history.go(-1);
		expect(page.returned()).toEqual(at(40));
		page.reads(41);
		history.go(1);
		expect(page.returned()).toEqual(at(7));
		history.go(-1);
		expect(page.returned()).toEqual(at(41));
	});

	it("starts an entry a link adds from the page as it is, and forgets the entries it replaces", () => {
		const history = new HeldHistory("https://site.example/spa");
		const page = aPage(history);
		page.reads(1);
		page.push("#?col=a");
		page.reads(2);
		history.go(-1);
		page.reads(3);
		history.follow("#?col=b");
		expect(page.returned()).toEqual(NO_PLACES);
		history.go(-1);
		expect(page.returned()).toEqual(at(3));
	});

	it("returns a reader after a reload to the entry they reloaded, and on Back to the entries before it", () => {
		const history = new HeldHistory("https://site.example/spa");
		const page = aPage(history);
		page.reads(40);
		page.push("#?col=a");
		page.reads(7);
		history.leave();
		page.ends();
		const again = aPage(history);
		expect(again.returned()).toEqual(at(7));
		history.go(-1);
		expect(again.returned()).toEqual(at(40));
	});
});
