/**
 * TargetCountsController: a view's counts of the records a ticker works over, by status. A view follows the types of a ticker's target
 * collection, and the controller counts, for each type that states its status, its records at each status, in one read grouped by the field
 * that states it. It counts a type again as a record of that type is written, and every type as the event stream opens again after a break.
 * Each count is one of the page's live reads, the first included, since the counts stand beside what a reader of the page reads for itself.
 */
import type { ReactiveControllerHost } from "lit";
import { itemAt } from "@haibun/core/lib/util/item-at.js";
import { targetStatuses, type TTargetCounts, type TTargetStatuses } from "../derivations/target-counts.js";
import { typesOfGroups } from "../graph/derivations/graph-filter.js";
import { getConcernCatalog, getRels, typeGroups } from "./catalog-controller.js";
import { LoadController } from "./load-controller.js";
import { pageSelection } from "./page-window-controller.js";
import { densityOf, readOutcome } from "./read-controller.js";
import type { TTakesWindow } from "./selection-controller.js";
import { TypeChangesController } from "./type-changes-controller.js";
import { appAccessLevel } from "./view-query-controller.js";

/** Counts the records of `type` at each status, those in the page's window of time where the count takes it. */
const countRead = ({ type, statusField }: TTargetStatuses, takesWindow: TTakesWindow) =>
	readOutcome(async () => {
		const window = takesWindow() ? pageSelection().window : undefined;
		return itemAt((await densityOf({ label: type, accessLevel: appAccessLevel(), groupBy: statusField, window })).buckets, 0);
	});

export class TargetCountsController {
	/** The types the controller follows, each with the read of its counts, whose refusal a view that lists the counts draws. */
	followed: ReadonlyArray<{ readonly target: TTargetStatuses; readonly count: LoadController<Record<string, number>> }> = [];

	/** `takesWindow` returns whether the counts are of the page's window, as the lists that a view links them to are, or of every time, as what awaits a decision is. */
	constructor(
		private readonly host: ReactiveControllerHost,
		private readonly takesWindow: TTakesWindow,
	) {
		new TypeChangesController(
			host,
			() => new Set(this.followed.map(({ target }) => target.type)),
			(changed) => {
				for (const { target, count } of this.followed) if (changed.has(target.type)) count.reread();
			},
		);
	}

	/** The types the controller follows, each with the counts its last read returned, or without counts before one. */
	get counts(): readonly TTargetCounts[] {
		return this.followed.map(({ target, count }) => ({ ...target, counts: count.page }));
	}

	/** Follows the types `types` names that no group holds back, and counts them where they or their statuses differ from those the controller
	 *  follows. The records of a configuration or instrumentation type are written by the reads themselves, so a change of one isn't a
	 *  change of what a ticker works over, and following them would read again for each read. */
	follow(types: readonly string[]): void {
		const held = typesOfGroups(typeGroups());
		const targets = targetStatuses(
			getConcernCatalog(),
			getRels,
			types.filter((type) => !held.has(type)),
		);
		if (JSON.stringify(targets) === JSON.stringify(this.followed.map(({ target }) => target))) return;
		for (const { count } of this.followed) count.end();
		this.followed = targets.map((target) => ({ target, count: new LoadController(this.host, () => countRead(target, this.takesWindow), undefined, this.takesWindow) }));
		for (const { count } of this.followed) count.reread();
	}
}
