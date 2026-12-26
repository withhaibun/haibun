import { itemAt } from "./item-at.js";

/** The edit distance between two names, which ranks the nearest name to suggest. */
function distance(a: string, b: string): number {
	let row = Array.from({ length: b.length + 1 }, (_, at) => at);
	for (let i = 1; i <= a.length; i += 1) {
		const next = [i];
		for (let j = 1; j <= b.length; j += 1) next.push(Math.min(itemAt(row, j) + 1, itemAt(next, j - 1) + 1, itemAt(row, j - 1) + (a[i - 1] === b[j - 1] ? 0 : 1)));
		row = next;
	}
	return itemAt(row, b.length);
}

/** Returns the one of `names` nearest to `name`, which a refusal of `name` suggests. */
export const nearest = (name: string, names: readonly string[]): string => names.reduce((best, each) => (distance(name, each) < distance(name, best) ? each : best));
