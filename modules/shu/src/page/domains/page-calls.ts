/**
 * The steps the page calls on channels of its own, each with the action it requires, which the page states before it reads
 * actuality's steps. A page reports a diagnostic and sends its occurrences from its start, a reload among them, and a call's
 * proof signs under the action the page states for its method, so such a call is signed once the page holds its key and its
 * delegations, whether or not the page has read actuality's steps (TX20).
 * And the first action a page lacks of those any call requires (`lackedOf`).
 */
import { MONITOR_STEPPER } from "../../domains/stepper-names.js";
import { actionsRequired, requiredAction, type TAction, type TRequirements } from "@haibun/core/lib/domains/actions.js";
import { Access } from "@haibun/core/lib/domains/resources.js";
import { stepMethodName } from "@haibun/core/lib/steps/domains/step-method.js";

/** The monitor's step that takes a page's diagnostic. */
export const CLIENT_LOG = { stepper: MONITOR_STEPPER, step: "logClient" } as const;
export const CLIENT_LOG_METHOD = stepMethodName(CLIENT_LOG.stepper, CLIENT_LOG.step);
/** The action that reporting a diagnostic to actuality requires. A page is delegated this action with its other actions. */
export const CLIENT_LOG_ACTION = requiredAction(CLIENT_LOG.stepper, CLIENT_LOG.step, {});

/** The monitor's step that takes a page's batch of occurrences, the action it requires, and the read of what actuality records, at
 *  which it reads, since a blip reaches actuality's telemetry. */
export const RECORD_BLIPS = { stepper: MONITOR_STEPPER, step: "recordClientBlips" } as const;
export const RECORD_BLIPS_METHOD = stepMethodName(RECORD_BLIPS.stepper, RECORD_BLIPS.step);
export const RECORD_BLIPS_ACTION = requiredAction(RECORD_BLIPS.stepper, RECORD_BLIPS.step, {});
export const RECORD_BLIPS_READS_AT = Access.confidential;
/** The actions of a page's reports to actuality, its diagnostics and its occurrences, which a page is delegated with its other actions. */
export const PAGE_REPORT_ACTIONS = [CLIENT_LOG_ACTION, RECORD_BLIPS_ACTION];

/** The action each of the page's own calls requires, by its method: the diagnostic's and the occurrences'. The module leaves
 *  discovery's to the registry's controller, since discovery's module carries the schemas of every step, which a view's
 *  bundle that reports a diagnostic doesn't load. */
export const PAGE_CALL_ACTIONS: Readonly<Record<string, string>> = { [CLIENT_LOG_METHOD]: CLIENT_LOG_ACTION, [RECORD_BLIPS_METHOD]: RECORD_BLIPS_ACTION };

/** Returns the first action the page lacks of those a call of `step` requires, as the gate of the call reads them, or undefined where one delegation holds each. */
// C-DECISION: a page that hasn't read what it holds, as one that carries a record of actuality or whose site doesn't respond, lacks nothing it can state, so it locks
// no control, and a call states its own refusal.
export const lackedOf = (
	authority: { held(): unknown; may(action: string): boolean; lacksUnderOne(step: TRequirements): TAction | undefined },
	step: TRequirements,
): TAction | undefined => (authority.held() === undefined ? undefined : (actionsRequired(step).find((action) => !authority.may(action)) ?? authority.lacksUnderOne(step)));
