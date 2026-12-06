/**
 * <shu-window-size>: the picker of how many rows a windowed read returns. It stores its choice under its tag, so every
 * picker on the page shows the same choice, and actuality's sources and the graph query read it by the tag.
 */
import { pageConcern } from "../../domains/concern-targets.js";
import { css, type TemplateResult } from "lit";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";
import { shuSegmentedStyles } from "./segmented-styles.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { INITIAL_WINDOW_SIZE, PAGE_SETTING_KEY, WINDOW_SIZE_FIELD, WINDOW_SIZES, WindowSizeSchema } from "../domains/settings.js";

class ShuWindowSize extends ShuElement<typeof WindowSizeSchema> {
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static domainSelector = SHU_TAG.WINDOW_SIZE;
	static persistFields = [WINDOW_SIZE_FIELD.rows] as const;

	static styles = [
		shuBaseStyles,
		shuSegmentedStyles,
		css`
		:host { display: inline-flex; align-items: center; font-size: var(--shu-font-sm); user-select: none; }
	`,
	];

	constructor() {
		super(WindowSizeSchema, INITIAL_WINDOW_SIZE);
	}

	protected override get persistKey(): string {
		return PAGE_SETTING_KEY;
	}

	render(): TemplateResult {
		return this.segmentedChoice(WINDOW_SIZE_FIELD.rows, WINDOW_SIZES, pageConcern("settings-window-size"));
	}
}

defineElement(SHU_TAG.WINDOW_SIZE, ShuWindowSize);
