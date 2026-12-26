/**
 * An accessibility check of a page: axe's results read through the axe port, each rule's result recorded as an EARL
 * assertion the step made, and the page's serious and moderate violations evaluated against the counts accepted.
 */
import { axeAssertions, evalSeverity, type TSeverity } from "../derivations/axe-earl.js";
import { axeReportHtml } from "../derivations/report.js";
import type { TAxe, TEarlPorts, TReadsPage } from "../ports.js";
import { writeEarlAssertions } from "@haibun/core/lib/records/pipelines/earl-assertions.js";
import { recordTime } from "@haibun/core/lib/actuality/domains/record-time.js";
import { callLevelOf } from "@haibun/core/lib/domains/capability-context.js";
import { EARL_ASSERTION_LEVELS } from "@haibun/core/lib/domains/earl.js";

/** A check's outcome: the page's violations against the counts accepted, and the report a reviewer reads. */
type TPageCheck = { evaluation: ReturnType<typeof evalSeverity>; report: string };

/** Check the page `reads` reads with axe, record each rule's result as an assertion the step whose record is `step` made, at the level the call writes
 *  an assertion at, and evaluate the page's violations against `accepted`. */
export async function checkPage(ports: TEarlPorts & { axe: TAxe }, reads: TReadsPage, accepted: TSeverity, step: string): Promise<TPageCheck> {
	const results = await reads((page) => ports.axe.results(page));
	await writeEarlAssertions(ports.store, axeAssertions(results, step, callLevelOf(EARL_ASSERTION_LEVELS)), recordTime(ports));
	return { evaluation: evalSeverity(results, accepted), report: axeReportHtml(results) };
}
