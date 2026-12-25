/**
 * The changes that turn one sequence into another, such as the lines of two versions of a file, or the words of two versions of a
 * text. The members that both sequences hold in the same order stay, as many as can (their longest common subsequence), so a change
 * covers only what differs. The result depends on the two sequences alone, so each process that compares them reads the same changes.
 */
import { itemAt } from "../domains/item-at.js";

/** One change: the `removed` members of the first sequence at `at` are replaced by the `added` members of the second at `from`. */
export type TSequenceChange = { readonly at: number; readonly removed: number; readonly from: number; readonly added: number };

/** The most cells of the table that two sequences are compared in, one for each pair of their members that differ in place. Two
 *  sequences past it are compared at their ends alone, so a comparison ends in a bounded time. A caller that compares many pairs divides it among them. */
export const SEQUENCE_CELLS = 4_000_000;

/** Returns the changes that turn `before` into `after`, in order, compared in a table of fewer than `most` cells. No two of them touch,
 *  and a member that both sequences start or end with isn't in one. */
export function sequenceChanges<T>(before: readonly T[], after: readonly T[], most = SEQUENCE_CELLS): TSequenceChange[] {
	const shorter = Math.min(before.length, after.length);
	let start = 0;
	while (start < shorter && before[start] === after[start]) start++;
	let ended = 0;
	while (ended < shorter - start && before[before.length - 1 - ended] === after[after.length - 1 - ended]) ended++;
	const [rows, columns] = [before.length - start - ended, after.length - start - ended];
	if (rows === 0 && columns === 0) return [];
	const width = columns + 1;
	if (rows === 0 || columns === 0 || rows * columns >= most) return [{ at: start, removed: rows, from: start, added: columns }];
	// The cell of a row and a column holds how many members the two sequences have in common from that row and that column to their ends.
	const cells = new Uint32Array((rows + 1) * width);
	const common = (row: number, column: number): number => itemAt(cells, row * width + column);
	const alike = (row: number, column: number): boolean => before[start + row] === after[start + column];
	for (let row = rows - 1; row >= 0; row--)
		for (let column = columns - 1; column >= 0; column--)
			cells[row * width + column] = alike(row, column) ? common(row + 1, column + 1) + 1 : Math.max(common(row + 1, column), common(row, column + 1));
	const changes: TSequenceChange[] = [];
	let [row, column] = [0, 0];
	while (row < rows || column < columns) {
		const [at, from] = [row, column];
		while ((row < rows || column < columns) && !(row < rows && column < columns && alike(row, column))) {
			if (column === columns || (row < rows && common(row + 1, column) >= common(row, column + 1))) row++;
			else column++;
		}
		if (row > at || column > from) changes.push({ at: start + at, removed: row - at, from: start + from, added: column - from });
		while (row < rows && column < columns && alike(row, column)) {
			row++;
			column++;
		}
	}
	return changes;
}
