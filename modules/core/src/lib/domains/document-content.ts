/**
 * Generates document content for rendering in the style of an academic paper. The web components of @haibun/shu call
 * these functions to render actuality's document. The functions are pure and don't import the DOM.
 */
import { EVENT_KIND, EVENT_TYPE, HAIBUN_LOG_LEVELS, headingOf, isProseStep, type TArtifactEvent, type THaibunEvent, type THaibunLogLevel } from "./protocol.js";
import { parseRecordName } from "../actuality/domains/seq-path.js";
import * as z from "zod";
import { SHU_VOCABULARY } from "./vocabularies.js";

/** The artifacts a step's rendered record carries: what it produced, and what it carries for steps the document doesn't
 *  render. The window of records assigns each artifact to one step's row. */
const carriedOf = (e: THaibunEvent): TArtifactEvent[] => ("produced" in e && Array.isArray(e.produced) ? (e.produced as TArtifactEvent[]) : []);

/** Returns whether an artifact's record is carried by a step's row, which renders it in place of a row of its own. */
const isCarried = (e: THaibunEvent): boolean => "carriedBy" in e && e.carriedBy !== undefined;

/** Returns the artifacts the steps among `events` carry, by id. A row's holder names each of them, and a view fills it. */
export const carriedArtifacts = (events: THaibunEvent[]): Map<string, TArtifactEvent> => new Map(events.flatMap(carriedOf).map((artifact) => [artifact.id, artifact]));

/** The steps a rendered artifact record names: the step it is part of, and the step whose row carries it where one does. */
const ArtifactStepsSchema = z.object({ isPartOf: z.string(), carriedBy: z.string().optional() });

/** Returns the id of the step whose row shows an artifact: the row that carries it, else the step that produced it. */
export const stepShowing = (artifact: TArtifactEvent): string => {
	const { isPartOf, carriedBy } = ArtifactStepsSchema.parse(artifact);
	return carriedBy ?? isPartOf;
};

const normalizeId = (id: string) => id.replace(/^\[|\]$/g, "");

/** Returns a step id followed by the id of each enclosing step, innermost first. A view that reveals the row of a step
 *  another view names reveals the first of these ids that it renders as a row, because the named step can be a substep it
 *  doesn't render. */
export function stepAncestors(id: string): string[] {
	const parts = normalizeId(id).split(".");
	return parts.map((_, i) => parts.slice(0, parts.length - i).join("."));
}

/**
 * Escapes `&`, `<`, `>` and `"`, so text placed in markup renders as text. Logged text can contain markup: a step's text
 * can quote markup, and a failure's report quotes elements of the page. Text placed unescaped becomes elements of the
 * document. A list item or other quoted element with a page target then matches the locator of a later step.
 */
export function esc(s: string): string {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The space between lines of prose and rows of steps. */
const SPACER = '\n<div class="h-1"></div>\n';

/** The concern of a heading's block, shu's page target `doc-heading`, which the block keys by the heading's anchor. */
const DOC_HEADING_CONCERN = `${SHU_VOCABULARY.prefix}:doc-heading`;

/** Returns a heading's anchor for a link: lower case, with each sequence of characters other than a-z and 0-9 replaced by
 *  one hyphen, and without leading or trailing hyphens. A feature that lists its own scenarios links to them by anchor.
 *  An author writes an anchor before actuality exists. Actuality assigns block ids as its steps run, so an author can't
 *  write them in advance. */
export function headingAnchor(title: string): string {
	return title
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
}

/**
 * Returns the markdown and data-attribute HTML of the document view. The document holds the lines of features, what was logged while they
 * ran and what they produced. A feature's or a scenario's line renders as a heading, a prose line as the prose it states, and any other step as a
 * compact row. The record of a feature, of a scenario or of the actuality is of the lines within it, so it renders nothing itself. A step's row
 * holds the artifacts its rendered record carries. An artifact renders at its own place where a row doesn't carry it.
 *
 * Each row's `data-raw-time` is an offset from `baseTime`. A windowed caller renders only a tail slice of a longer log, and it must pass the
 * log's stable start time. The document's time cursor adds `data-raw-time` to that start time, so a per-slice base moves the cursor for a
 * clicked row to an earlier, wrong time.
 */
export function generateDocumentMarkdown(events: THaibunEvent[], minLogLevel: THaibunLogLevel, baseTime: number): string {
	let md = "";
	let lastType: "none" | "prose" | "technical" = "none";
	let previousRenderedDepth = 0;
	const minLevelIndex = HAIBUN_LOG_LEVELS.indexOf(minLogLevel);

	// Returns the attributes that place a row in actuality: its event's id and its time.
	const placed = (e: THaibunEvent) => `data-raw-time="${e.timestamp - baseTime}" data-id="${normalizeId(e.id)}"`;
	// Returns the holder of the artifacts a row's step record carries, other than video. The renderer fills each holder with its artifacts.
	const holderOf = (e: THaibunEvent) => {
		const ids = carriedOf(e)
			.filter((a) => a.artifactType !== "video")
			.map((a) => a.id)
			.join(",");
		return ids ? `<div class="feature-artifacts" data-ids="${ids}" data-id="${normalizeId(e.id)}"></div>\n` : "";
	};
	const prose = (className: string, attributes: string, e: THaibunEvent, text: string) => {
		if (lastType === "technical") md += SPACER;
		const holder = holderOf(e);
		md += `\n<div class="${className}" ${attributes}>\n\n${text}\n\n</div>\n${holder && `\n${holder}`}`;
		lastType = "prose";
	};
	const technical = (attributes: string, e: THaibunEvent, text: string) => {
		if (lastType !== "technical" && md.length > 0) md += SPACER;
		md += `<div class="log-row" ${attributes}>${esc(text)}</div>\n${holderOf(e)}`;
		lastType = "technical";
	};

	for (const e of events) {
		if (HAIBUN_LOG_LEVELS.indexOf(e.level) < minLevelIndex) continue;
		// An artifact a step's row carries renders in that row's holder. Any other renders where its record is.
		if (e.kind === EVENT_KIND.artifact) {
			if (!isCarried(e)) md += `<div class="standalone-artifact" data-id="${e.id}"></div>\n`;
		} else if (e.kind === EVENT_KIND.log) technical(placed(e), e, e.message);
		else if (e.kind === EVENT_KIND.lifecycle && e.type === EVENT_TYPE.step) {
			const heading = headingOf(e);
			if (heading !== undefined) {
				// The block carries its heading's anchor twice. A link in the document resolves to `data-heading`. A feature waits
				// on the page target it keys to detect the heading on the page. An author can write both before actuality exists.
				const anchor = headingAnchor(heading.name);
				const attributes = `${placed(e)} data-heading="${anchor}" data-concern="${DOC_HEADING_CONCERN}" data-concern-key="${anchor}"`;
				prose("header-block", attributes, e, `${"#".repeat(heading.level)} ${heading.title}`);
			} else if (isProseStep(e)) prose("prose-block", placed(e), e, e.in);
			else {
				// A step's depth is the length of its path within its actuality feature. The actuality feature that leads the
				// record name identifies the feature, so it doesn't count toward the depth.
				const depth = parseRecordName(e.id)?.path.length ?? 0;
				const beneath = previousRenderedDepth > 0 && previousRenderedDepth < depth;
				technical(`${placed(e)} data-nested="${depth > 3}" data-show-symbol="${beneath}"`, e, e.in);
				previousRenderedDepth = depth;
			}
		}
	}
	return md;
}
