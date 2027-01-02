/**
 * The one source of a type's colour: a chip, a link's mark, the SVG render and the 3D scene call `colorForType(typeName)`, so a
 * type has one colour across views and a reader recognizes it in each.
 *
 * A type's colour starts at the place its name's hash gives it, so it is the same after a reload. The page's catalog then gives
 * each of its types a colour of its own (`giveTypeColors`), since two names can hash to one place.
 */
import { itemAt } from "@haibun/core/lib/domains/item-at.js";

/** 36 earth colours, each light enough for dark text at 7:1, and each far in hue from those beside it. Cool and rose hues are greyer, and none is the taupe of a surface. */
export const TYPE_PALETTE: readonly [string, ...string[]] = [
	"#f9bdb7",
	"#8fb6ab",
	"#e9dcea",
	"#ccd49f",
	"#9fadca",
	"#fadac6",
	"#b4d5d9",
	"#da95af",
	"#d0eacf",
	"#cfcae3",
	"#c7a868",
	"#d4e4ee",
	"#f8beaf",
	"#8db6b0",
	"#ebdce7",
	"#c3d6a4",
	"#a4abc9",
	"#f7dcc3",
	"#b5d4dc",
	"#dd94a5",
	"#d6e6db",
	"#d3c8e1",
	"#beac68",
	"#d5e3f0",
	"#f6c0a8",
	"#8cb6b5",
	"#eddce5",
	"#bad9ab",
	"#a9a9c8",
	"#f3dec1",
	"#b6d3df",
	"#df959a",
	"#d4e6de",
	"#d7c7de",
	"#b5b06b",
	"#d8e2f0",
];

/** Returns the place a type's name gives it in the palette (djb2), the same in each page. */
function placeOf(typeName: string): number {
	let hash = 5381;
	for (let i = 0; i < typeName.length; i++) hash = (hash * 33) ^ typeName.charCodeAt(i);
	return (hash >>> 0) % TYPE_PALETTE.length;
}

/** The colours the page's catalog gave its types. */
let given: ReadonlyMap<string, string> = new Map();

/** Gives each of `types` the nearest free colour after the place its name gives it, in their order, so the first 36 are distinct. The types a view shows from the start come first. */
export function giveTypeColors(types: readonly string[]): void {
	const colors = new Map<string, string>();
	let taken = new Set<number>();
	for (const type of types) {
		if (taken.size === TYPE_PALETTE.length) taken = new Set();
		let place = placeOf(type);
		while (taken.has(place)) place = (place + 1) % TYPE_PALETTE.length;
		taken.add(place);
		colors.set(type, itemAt(TYPE_PALETTE, place));
	}
	given = colors;
}

/** Returns the colour of a type: the one the catalog gave it, or that of its name's place where the catalog doesn't declare it. */
export const colorForType = (typeName: string): string => given.get(typeName) ?? itemAt(TYPE_PALETTE, placeOf(typeName));
