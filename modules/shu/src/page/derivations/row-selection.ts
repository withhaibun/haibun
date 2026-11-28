/**
 * The records a press on one record of a list selects: a press with ctrl adds the record to the selection or takes it out, a press on
 * the one record selected clears the selection, and any other press selects the record alone. The table and the cards of the index
 * read this one rule.
 */

/** Returns the selection after a press on `id` over `selected`, with ctrl where `adding` states it. */
export function selectedAfter(selected: ReadonlySet<string>, id: string, adding: boolean): Set<string> {
	if (adding) {
		const next = new Set(selected);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		return next;
	}
	return selected.has(id) && selected.size === 1 ? new Set() : new Set([id]);
}
