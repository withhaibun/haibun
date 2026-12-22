/**
 * <shu-source-column>: a source file this instance links, with its lines numbered, open at the line a link names. The page reads it with its
 * own key, since a browser doesn't sign the load of an address, so a reader opens a private instance's source as they open its records.
 */
import { Access } from "@haibun/core/lib/domains/access-levels.js";
import { html, css, nothing, type TemplateResult } from "lit";
import { classMap } from "lit/directives/class-map.js";
import * as z from "zod";
import { SourceFileSchema, SourceNameSchema, type TSourceFile, type TSourceName } from "@haibun/core/lib/domains/source-link.js";
import { SHOW_SOURCE_METHOD } from "@haibun/core/lib/step-discovery.js";
import { SCHEMA_SOFTWARE_SOURCE_CODE } from "@haibun/core/lib/domains/vocabularies.js";
import { SHU_CONCERNS } from "../../domains/concern-targets.js";
import { SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { LoadController } from "../controllers/load-controller.js";
import { followLink } from "../controllers/read-controller.js";
import { reads } from "../domains/links.js";
import { loadRenders } from "./load-renders.js";
import { revealInDocument } from "./reveal.js";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { shuBaseStyles } from "./styles.js";

const StateSchema = z.object({ source: SourceNameSchema.optional(), line: z.number().int().positive().optional() });

export class ShuSourceColumn extends ShuElement<typeof StateSchema> {
	readonly summaryLevel = Access.private;

	/** The source file, by its name and its package. */
	summarizeForContext(): TLinkedData | null {
		const shown = this.#load.page;
		return shown === undefined ? null : { "@id": `source:${shown.package} ${shown.path}`, "@type": SCHEMA_SOFTWARE_SOURCE_CODE, name: shown.path, text: shown.text };
	}

	static styles = [
		shuBaseStyles,
		css`
			:host { display: block; overflow: auto; }
			pre { margin: 0; padding: var(--shu-space-4) 0; font-size: var(--shu-font-sm); counter-reset: line; }
			.line { display: block; padding-right: var(--shu-space-4); counter-increment: line; }
			.line::before { content: counter(line); display: inline-block; width: 5ch; margin-right: var(--shu-space-3); text-align: right; color: var(--shu-fg-muted); }
			.named { background: var(--shu-bg-info-soft); }
		`,
	];

	constructor() {
		super(StateSchema, {});
	}

	readonly #load = new LoadController<TSourceFile>(this, (signal) => {
		const { source } = this.state;
		if (source === undefined) throw new Error("<shu-source-column> has no source to read. Open it with open(source) first.");
		return followLink(reads(SHOW_SOURCE_METHOD, source), `read the source ${source.path}`, SourceFileSchema, signal);
	});

	/** Reads and shows `source`, at `line` where a link names one. */
	async open(source: TSourceName, line?: number): Promise<void> {
		this.setState({ source, line });
		await this.#load.run();
		if (line !== undefined) await this.revealLine(line);
	}

	/** Shows a line of the source the view shows. */
	async revealLine(line: number): Promise<void> {
		this.setState({ line });
		await this.updateComplete;
		const named = this.shadowRoot?.querySelector(`.line:nth-child(${line})`);
		if (named) revealInDocument(named, { block: "center", inline: "nearest", behavior: "instant" });
	}

	render(): TemplateResult {
		return this.#load.render({ ...loadRenders(html`Reading ${this.state.source?.path}`), completed: ({ text }) => this.#lines(text) });
	}

	#lines(text: string): TemplateResult {
		const { line } = this.state;
		const lines = text.split("\n").map((stated, at) => {
			const named = at + 1 === line;
			return html`<span class=${classMap({ line: true, named })} data-concern=${named ? SHU_CONCERNS["source-line"] : nothing}>${stated}</span>`;
		});
		return html`<pre>${lines}</pre>`;
	}
}

defineElement(SHU_TAG.SOURCE_COLUMN, ShuSourceColumn);
