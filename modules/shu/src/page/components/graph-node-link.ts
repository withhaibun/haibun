/** What a press on a node of a projected graph opens. */
import { openDeclaration } from "../controllers/file-controller.js";
import { chooseStep } from "../controllers/step-choice.js";
import type { TGraphNode } from "../domains/graph.js";
import { deepLinkOf, followDeepLink } from "./ref-navigation.js";

/** The refusal of a node whose address names no pane of the page. */
export const nodeLinkRefusal = (id: string, href: string): string => `graph node ${id} links ${href}, which names no pane of the page`;

/** Opens what `node` leads to: the form of a step, a declaration's source, or beside the pane that holds `from` the pane its address names. */
export function openGraphNode(from: Element, { id, link }: TGraphNode): void {
	if ("method" in link) return chooseStep(from, { method: link.method });
	if ("source" in link) return openDeclaration(from, link.source);
	const addressed = deepLinkOf(link.href);
	if (addressed === null) throw new Error(nodeLinkRefusal(id, link.href));
	followDeepLink(from, addressed);
}
