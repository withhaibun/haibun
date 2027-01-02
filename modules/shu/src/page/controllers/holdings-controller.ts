/**
 * What the page's key holds, by category, and what steps reach from there, as a read that follows actuality: it is read again in its turn among the page's live reads as a record of a type
 * that a holder holds is written, as a step ends, and where a reader chooses another level or another window of time. The Unification view reads it for its forward direction, and the permissions
 * panel for the groups of what is held. A page that lacks the action of the read is refused on the page, as a form of the step is, without a request.
 */
import type { ReactiveControllerHost } from "lit";
import type { THoldings } from "@haibun/core/lib/domains/holdings.js";
import { RPC_METHOD } from "../../domains/elements.js";
import { currentSubject } from "../derivations/current-subject.js";
import { withOpenWork, type THoldingCounts } from "../derivations/holding-said.js";
import { holdingReads } from "../derivations/unification-read.js";
import { COLUMN_PARAM } from "../domains/route.js";
import { outcomeOf, type TCallOutcome } from "../pipelines/call-step.js";
import { callableStep } from "./authority-controller.js";
import { catalog } from "./catalog-controller.js";
import { hasConduit } from "./conduit-controller.js";
import { LoadController } from "./load-controller.js";
import { pageSelection } from "./page-window-controller.js";
import { paneOfEntry } from "./pane-controller.js";
import { holdingsRead } from "./read-controller.js";
import { domainsOfType, statesReads } from "./registry-controller.js";
import { route } from "./route-controller.js";
import { currentSubjectState } from "./subject-controller.js";
import { TypeChangesController } from "./type-changes-controller.js";

/** Returns what the page holds, with the records it has open among the open work: the record of each column and the record it is on. A render that reads it draws again as either changes. */
export function heldWithOpen(held: THoldingCounts): THoldingCounts {
	const columns = route()
		[COLUMN_PARAM].map(paneOfEntry)
		.flatMap((pane) => (pane.paneType === "entity" ? [{ persistedAs: pane.persistedAs, id: pane.id }] : []));
	const subject = currentSubject(currentSubjectState.get());
	const open = [...columns, ...(subject === null ? [] : [{ persistedAs: subject.label, id: subject.id }])];
	return withOpenWork(
		held,
		open.map((record) => ({ ...record, domains: domainsOfType(record.persistedAs) })),
	);
}

const NO_TYPES: ReadonlySet<string> = new Set();

export class HoldingsController extends LoadController<THoldings> {
	/** `ended`, where the view states it, receives the outcome of each read that ends as the current read. A view that shows a summary of what is held doesn't follow actuality. */
	constructor(host: ReactiveControllerHost, { ended, follows = true }: { ended?: (outcome: TCallOutcome<THoldings>) => void; follows?: boolean } = {}) {
		const read = async (signal: AbortSignal): Promise<TCallOutcome<THoldings>> => {
			const step = await outcomeOf(() => callableStep(RPC_METHOD.SHOW_HOLDINGS));
			if (!step.ok) return step;
			statesReads(signal, holdingReads);
			return await holdingsRead(pageSelection(), signal);
		};
		super(host, read, ended, () => true);
		if (!follows) return;
		new TypeChangesController(
			host,
			() => (this.pending ? NO_TYPES : holdingReads(catalog().concerns.persisted)),
			() => this.reread(),
		);
	}

	/** Reads what is held where it wasn't read before. A page without a conduit, a standalone HTML, has no site to read. */
	open(): void {
		if (this.pending && hasConduit()) void this.run();
	}
}
