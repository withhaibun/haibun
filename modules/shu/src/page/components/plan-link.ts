/** The link that plans a path to a record or a goal, which each view that shows one offers in the same words. */
import type { TemplateResult } from "lit";
import type { TPageConcern } from "../../domains/concern-targets.js";
import { paneHref } from "../derivations/pane-kinds.js";
import { linkTpl } from "./ref-navigation.js";

/** The label of the link that plans a path. */
export const PLAN_A_PATH_SAID = "Plan a path here";

/** Returns the link that opens the paths to `plan`, a criterion's address or a goal's domain, in a pane of their own. */
export const planLinkTpl = (plan: string, concern: TPageConcern): TemplateResult => linkTpl(paneHref({ paneType: "path", plan }), PLAN_A_PATH_SAID, { concern });
