/** The link that plans a path to a record or a goal, which each view that shows one offers in the same words. */
import type { TemplateResult } from "lit";
import type { TPageConcern } from "../../domains/concern-targets.js";
import { linkTpl } from "./ref-navigation.js";

/** The label of the link that plans a path. */
export const PLAN_A_PATH_SAID = "Plan a path here";

/** Returns the link to `href`, where the Unification view plans the path. */
export const planLinkTpl = (href: string, concern: TPageConcern): TemplateResult => linkTpl(href, PLAN_A_PATH_SAID, { concern });
