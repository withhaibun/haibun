/**
 * <shu-access-level>: how widely a record is shared, as one compact mark that each view showing a record's level uses: a card's
 * line, a table's cell and a record's header. Its text is the level, and its title states what the level means. A record whose
 * level isn't what its scope expects, or that doesn't state a level, is marked as an anomaly with the level its scope expects.
 */
import { html, css, unsafeCSS, type TemplateResult } from "lit";
import { property } from "lit/decorators.js";
import { Access, AccessLevelSchema, type AccessLevel } from "@haibun/core/lib/domains/resources.js";
import { readMoreWidely } from "@haibun/core/lib/domains/access-levels.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { catalog } from "../controllers/catalog-controller.js";
import { ACCESS_STATE, accessOf, isAccessAnomaly, type TRecordAccess } from "../derivations/access.js";
import { ShuElement, EmptyStateSchema, type TLinkedData } from "./shu-element.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";

/** What each level means, which a mark states as its title. */
export const ACCESS_LEVEL_MEANING: Readonly<Record<AccessLevel, string>> = {
	[Access.confidential]: "Confidential: only its owner sees it",
	[Access.unrestricted]: "Unrestricted: everyone sees it",
	[Access.disclosed]: "Disclosed: it was confidential and was made unrestricted, so everyone sees it",
};

/** What a record's access states of the copies that shared caches keep. */
export const SHARED_CACHES_KEEP = "may keep a copy of this record";
export const SHARED_CACHES_KEEP_NONE = "keep no copy of this record";

/** Returns whether every reader may read a record that states `level`. A record that states no level is read as confidential. */
export const readByEveryone = (level: unknown): boolean => {
	const stated = AccessLevelSchema.safeParse(level);
	return stated.success && readMoreWidely(stated.data, Access.confidential);
};

/** The text of a mark whose record doesn't state a level the store reads. */
export const ACCESS_UNKNOWN = "access unknown";

/** Returns the levels a scope expects, as a mark writes them. */
const expectedText = (access: TRecordAccess): string => `expected ${access.expected.join(" or ")}`;

/** Returns the scope's expected levels, as a mark's title states them. */
const scopeText = (access: TRecordAccess): string => `The scope's expected level is ${access.expected.join(" or ")}.`;

/** Returns why a mark is an anomaly, which its title states after what its level means. */
const anomalyTitle = (access: TRecordAccess): string => {
	if (access.state === ACCESS_STATE.unknown) return `The record has no access level recorded. ${scopeText(access)}`;
	if (access.state === ACCESS_STATE.contradictory) return `Its owning context expects ${access.expected.join(" or ")}, a level its type doesn't declare.`;
	return scopeText(access);
};

/** Returns the mark of a record's access. */
export const accessMarkTpl = (access: TRecordAccess): TemplateResult => html`<shu-access-level .access=${access}></shu-access-level>`;

/** Returns the mark of a record of `label` against its type's declared levels, where the catalog declares the type. */
export const recordAccessTpl = (label: string | undefined, record: Record<string, unknown>): TemplateResult | undefined => {
	const concern = label === undefined ? undefined : catalog().type(label)?.declared;
	return concern === undefined ? undefined : accessMarkTpl(accessOf(concern, record));
};

export class ShuAccessLevel extends ShuElement<typeof EmptyStateSchema> {
	/** A mark is part of the view that shows it, which summarizes the record it marks. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static styles = css`
		:host { display: inline; }
		.mark { font-size: var(--shu-font-xs); font-weight: 600; text-transform: capitalize; white-space: nowrap; color: var(--shu-fg-muted); }
		.mark.${unsafeCSS(Access.confidential)} { color: var(--shu-confidential); }
		.mark.${unsafeCSS(Access.disclosed)} { color: var(--shu-accent); }
		.mark.anomaly { color: var(--shu-warn); }
	`;

	/** The record's access the mark states. */
	@property({ attribute: false }) accessor access: TRecordAccess | undefined = undefined;

	constructor() {
		super(EmptyStateSchema);
	}

	render(): TemplateResult {
		const access = this.access;
		if (access === undefined) return html``;
		const anomaly = isAccessAnomaly(access);
		const level = access.level;
		const text = level === undefined ? ACCESS_UNKNOWN : level;
		const meaning = level === undefined ? "" : ACCESS_LEVEL_MEANING[level];
		const title = anomaly ? `${meaning}${meaning === "" ? "" : ". "}${anomalyTitle(access)}` : meaning;
		return html`<span class="mark ${level === undefined ? "" : level} ${anomaly ? "anomaly" : ""}" title=${title} data-state=${access.state}
			>${anomaly ? `${SYMBOLS.warn.glyph} ${text} · ${expectedText(access)}` : text}</span
		>`;
	}
}

defineElement(SHU_TAG.ACCESS_LEVEL, ShuAccessLevel);
