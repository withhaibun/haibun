/** Controls the tap action machine and its signals for views, and the copy a tap applies. */
import { pageTapAction } from "../root.js";
import { copyContent } from "../../browser/controllers/clipboard-controller.js";
import type { TCopied } from "../../ports.js";
import { COPY_RESULT, TAP_ACTION_EVENT, TAP_ACTION_RUNS, type TCopyResult, type TTapActionEvent, type TTapActionState } from "../../machines/tap-action.js";
import type { Machine } from "@haibun/core/lib/machines/machine.js";

export { COPY_RESULT, TAP_ACTION_EVENT, TAP_ACTION_RUNS, type TCopyResult, type TTapActionEvent, type TTapActionState };

export const getPageTapAction = (): Machine<TTapActionState, TTapActionEvent> => pageTapAction();

/** Copies what a view copies, its text or its text and HTML, once it is computed, to the page's clipboard, and states what the copy did on
 *  the tap action machine. */
export const copyToClipboard = (content: string | TCopied | null | Promise<TCopied | null>): void => {
	const copied = (result: TCopyResult, of?: string) => getPageTapAction().dispatch({ type: TAP_ACTION_EVENT.COPIED, copied: result, of });
	void Promise.resolve(content).then((held) => {
		const copy = typeof held === "string" ? { text: held } : held;
		if (copy === null || copy.text === "") return copied(COPY_RESULT.empty);
		return copyContent(copy).then((taken) => (taken ? copied(COPY_RESULT.copied, copy.of) : copied(COPY_RESULT.refused)));
	});
};
