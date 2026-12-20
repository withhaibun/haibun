/**
 * The step domains as a view shows them: what the unification's lint found, above the element in which the site's graph presenter draws
 * the domain chain, or what the read states while it reads or where it was refused; and what each node of the chain opens.
 */
import { html, type TemplateResult } from "lit";
import { ref } from "lit/directives/ref.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_TAG, SHU_VIEW_TITLE } from "../../domains/elements.js";
import { openDeclaration } from "../controllers/file-controller.js";
import { graphPresenterTag } from "../controllers/presenter-controller.js";
import { paneHref } from "../derivations/pane-kinds.js";
import type { TGraphNode } from "../domains/graph.js";
import type { StepDomainsController } from "../graph/controllers/step-domains-controller.js";
import { deepLinkOf, followDeepLink, linkTpl } from "./ref-navigation.js";
import { emptyState } from "./empty-state.js";
import { loadRenders } from "./load-renders.js";
import { lintFindingsTpl } from "./lint-findings.js";

/** What the step domains state while the unification is read. */
export const READING_STEP_DOMAINS = "Reading the step domains";

/** The refusal of a chain node that holds no deep link to open, which a projection bug would leave it without. */
export const chainNodeNoLinkRefusal = (id: string): string => `chain node ${id} doesn't have a deep link to open`;

/** The findings section's openness, as the view holds it. */
export type TFindingsOpen = { readonly open: boolean; readonly toggle: (opened: boolean) => void };

/** Opens what `node` stands for, beside the pane that holds `from`: a feature's file in a tab of its own, since the page doesn't show a
 *  feature's source, and every other node's link. */
export function openChainNode(from: Element, node: TGraphNode): void {
	if (node.declaration !== undefined) {
		openDeclaration(node.declaration);
		return;
	}
	const addressed = deepLinkOf(node.link?.href ?? "");
	if (!addressed) throw new Error(chainNodeNoLinkRefusal(node.id));
	followDeepLink(from, addressed);
}

/** The step domains `steps` reads: the lint's findings, open as `findings` states, and the chain's graph. */
export const stepDomainsTpl = (steps: StepDomainsController, findings: TFindingsOpen): TemplateResult =>
	steps.read.render({
		...loadRenders(html`${READING_STEP_DOMAINS}`),
		completed: (u) =>
			html`<div class="step-domains" data-concern=${SHU_CONCERNS["class-browser-steps"]}>
				<div class="findings">${lintFindingsTpl(u.findings, findings.open, findings.toggle)}</div>
				${
					graphPresenterTag()
						? html`<div class="chain-graph" data-concern=${SHU_CONCERNS["domain-chain-graph"]} ${ref(steps.graphRef)}></div>`
						: emptyState({
								message: "The site doesn't declare a graph view that draws the chain.",
								next: html`The ${linkTpl(paneHref({ paneType: "component", tag: SHU_TAG.VIEWS_PICKER, label: SHU_VIEW_TITLE.views }), "views")} it declares.`,
							})
				}
			</div>`,
	});
