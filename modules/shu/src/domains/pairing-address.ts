/**
 * The address of the page that pairs a browser's key, with the actions a pairing there requests. The pairing page reads them from its
 * address, so a link without them leads to a page that can't pair.
 */
import { DELEGATIONS_READ_ACTION, PAIR_ACTIONS_PARAM } from "@haibun/core/lib/domains/authority-types.js";
import { readAction } from "@haibun/core/lib/domains/actions.js";
import { Access, type Visibility } from "@haibun/core/lib/domains/resources.js";
import { PAGE_REPORT_ACTIONS } from "../page/domains/page-calls.js";

/** The actions a page that reads up to `level` uses: the read of what was delegated to its key, that read, and its reports to actuality. */
export const readingPageActions = (level: Visibility): string[] => [DELEGATIONS_READ_ACTION, readAction(level), ...PAGE_REPORT_ACTIONS];

/** Returns `path`, a deployment's pairing page, with the actions of a page that reads up to confidential, or as it is where its fragment already names
 *  some. */
// C-DECISION: the link a page without access shows pairs for reading. A step's own action is requested where the person runs that step.
export const pairingAddress = (path: string): string =>
	path.includes("#") ? path : `${path}#${PAIR_ACTIONS_PARAM}=${encodeURIComponent(readingPageActions(Access.confidential).join(","))}`;
