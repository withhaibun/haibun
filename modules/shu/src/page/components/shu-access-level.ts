/**
 * <shu-access-level>: how widely a record is shared, as one compact mark that each view showing a record's level uses: a card's
 * line, a table's cell and a record's header. Its text is the level, and its title states what the level means.
 */
import { html, css, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { Access, AccessLevelSchema, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { SHU_TAG } from "../../domains/elements.js";
import { SHU_TEST_IDS } from "../../domains/test-ids.js";
import { defineElement } from "../controllers/element-controller.js";
import { ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";

/** What each level means, which a mark states as its title. */
export const ACCESS_LEVEL_MEANING: Readonly<Record<AccessLevel, string>> = {
	[Access.private]: "Private: only its owner sees it",
	[Access.public]: "Public: everyone sees it",
	[Access.opened]: "Opened: once private, now shared",
};

/** Returns the mark of `value` where it is an access level, else undefined. */
export const accessLevelTpl = (value: unknown): TemplateResult | undefined => {
	const level = AccessLevelSchema.safeParse(value);
	return level.success ? html`<shu-access-level level=${level.data}></shu-access-level>` : undefined;
};

export class ShuAccessLevel extends ShuElement<typeof EmptyStateSchema> {
	/** A mark is part of the view that shows it, which summarizes the record it marks. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = css`
		:host { display: inline; }
		.mark { font-size: var(--shu-font-xs); font-weight: 600; text-transform: capitalize; white-space: nowrap; color: var(--shu-fg-muted); }
		.mark.private { color: var(--shu-private); }
		.mark.opened { color: var(--shu-accent); }
	`;

	/** The level the mark states. */
	@property() accessor level: AccessLevel | undefined = undefined;

	constructor() {
		super(EmptyStateSchema);
	}

	render(): TemplateResult {
		const level = this.level;
		if (level === undefined) return html``;
		return html`<span class="mark ${level}" title=${ACCESS_LEVEL_MEANING[level]} data-testid=${SHU_TEST_IDS.ACCESS_LEVEL}>${level}</span>`;
	}
}

defineElement(SHU_TAG.ACCESS_LEVEL, ShuAccessLevel);
