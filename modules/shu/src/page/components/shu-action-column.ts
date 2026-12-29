/**
 * <shu-action-column>: an action a caller holds or a step requires, by what it allows and who holds it here, as
 * <shu-permission> states them.
 */
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { html, css, type TemplateResult } from "lit";
import * as z from "zod";
import { ActionSchema, type TAction } from "@haibun/core/lib/domains/actions.js";
import { hbnTerm } from "@haibun/core/lib/domains/vocabularies.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import type { ShuPermission } from "./shu-permission.js";
import "./shu-permission.js";

const StateSchema = z.object({ action: ActionSchema.or(z.literal("")) });

export class ShuActionColumn extends ShuElement<typeof StateSchema> {
	/** The action, and the steps it allows. */
	summarizeForContext(): TLinkedData | null {
		const { action } = this.state;
		const permission = this.permission;
		if (!action || permission === null) return null;
		return { "@id": `action:${action}`, "@type": hbnTerm("Action"), name: action, allows: permission.allows };
	}

	static styles = [
		shuBaseStyles,
		css`
			:host {
				display: block;
				overflow: auto;
				font-size: var(--shu-font-md);
			}
			.action-column {
				padding: var(--shu-space-4);
			}
			h4 {
				margin: 0 0 var(--shu-space-3);
				font-size: var(--shu-font-lg);
			}
			ul {
				margin: 0;
				padding-left: var(--shu-space-5);
			}
		`,
	];

	constructor() {
		super(StateSchema, { action: "" });
	}

	private get permission(): ShuPermission | null {
		return this.shadowRoot?.querySelector<ShuPermission>(SHU_TAG.PERMISSION) ?? null;
	}

	/** Called by the pane afterAttach hook with the action. */
	async open(action: TAction): Promise<void> {
		this.setState({ action });
		await this.updateComplete;
		await this.permission?.read();
		await this.permission?.updateComplete;
	}

	render(): TemplateResult {
		const { action } = this.state;
		if (!action) return html``;
		return html`<div class="action-column">
			<h4><code>${action}</code></h4>
			<shu-permission action=${action} holder></shu-permission>
		</div>`;
	}
}

defineElement(SHU_TAG.ACTION_COLUMN, ShuActionColumn);
