/**
 * The request that opens the axioms pane beside the pane that holds `from`, through the event a view of any bundle opens a pane
 * with: a step's why and a view's explain both open it, each with what the pane reads.
 */
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import type { TPaneOpen } from "../derivations/pane-kinds.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";

/** What the axioms pane reads: the derivation recorded for a step's record, the derivation of a test requirement's verdict, or the records a
 *  view presents. */
export type TAxiomsOf = { step: string } | { requirement: TIndividualAddress } | { records: readonly TRecordName[] };

/** Requests the axioms pane, labelled `label`, that reads `of`, beside the pane that holds `from`. */
export function openAxiomsPane(from: EventTarget, label: string, of: TAxiomsOf): void {
	const detail: TPaneOpen = { pane: { paneType: "component", tag: SHU_TAG.GRAPH_SOURCE, label, data: { ...of } }, addToSelection: false };
	from.dispatchEvent(new CustomEvent(SHU_EVENT.PANE_OPEN, { detail, bubbles: true, composed: true }));
}
