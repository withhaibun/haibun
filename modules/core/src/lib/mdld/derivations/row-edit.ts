/**
 * The edit of one row of a document: the inverse of the reading of a row (`rows.ts`). A field is written where the row states it: the
 * status by the row's checkbox or a link to the status's term, a field whose label the document declares after that label, and an edge by a
 * typed link a markdown renderer follows. Every other character of the text stays as it is. The edited text is read again, and it is
 * returned only where the row states each value given and the text states everything else that it stated before, so a value can't add a
 * row, a link or another field.
 */
import { ACTION_STATUS, actionStatusOf } from "../../domains/action-status.js";
import { iriIn, namespacesOfType } from "../../domains/context-terms.js";
import type { TIndividualAddress } from "../../domains/references.js";
import { fieldRefusal, RefusalError } from "../../domains/refusal-terms.js";
import { REL_RANGE } from "../../domains/resources.js";
import { markdownOf } from "../../domains/markdown-parser.js";
import { CHECKBOX_STATUS, DECLARED_ROW_TERMS, classifyLinkText, markdownLink, type TLinkedType, type TLinkVocabulary, type TRowLabel } from "../domains/typed-links.js";
import { declaredKeys, documentHref, type TDocumentLocation } from "./link-resolution.js";
import { sourceOffset } from "./markdown.js";
import { labelledSpans, rowPlaces } from "./rows.js";
import { statedText, type TReadRow, type TReadText } from "./statements.js";

/** The values an edit gives, by field: a text, or the records an edge reaches, each by its id. An empty value removes what the row states. */
export type TRowValues = Readonly<Record<string, string | readonly string[]>>;

type TRowValue = readonly [field: string, value: TRowValues[string]];

/** A change of a row: the characters of the row it replaces, and what it writes there. */
type TSplice = { readonly start: number; readonly end: number; readonly written: string };

/** The prefixes a compact IRI is written with: the standards the served context binds, and haibun's. */
const TERM_NAMESPACES = namespacesOfType({});
/** The checkbox that states a status, by the status. */
const STATUS_BOX: ReadonlyMap<string, string> = new Map(Object.entries(CHECKBOX_STATUS).map(([box, status]) => [status, box.toLowerCase()]));
const UNTICKED = " ";
/** The words a link to a status is written with, by the status. */
const STATUS_WORDS: ReadonlyMap<string, string> = new Map(Object.entries(ACTION_STATUS).map(([words, status]) => [status, words]));

/** The issue of a field that a row states by its text or its place, which this edit doesn't write. */
export const ROW_FIELD_IN_TEXT = "a row states it by its own words or its place in the document, not by a label, a checkbox or a link. Edit the document's text";
/** The issue of a field that no label of the document and no link states. */
export const ROW_FIELD_WITHOUT_LABEL = "a row can't state it: the document doesn't declare a label for it, and it isn't a link to a record";
/** The issue of a value that isn't one line of plain words and code. */
export const ROW_VALUE_NOT_PLAIN = "a row's value is one line of plain words or code, without links, markup or HTML";
/** The issue of a value that isn't a status. */
export const ROW_STATUS_UNKNOWN = `it isn't a status. Give one of ${Object.values(ACTION_STATUS).join(", ")}`;
/** The issue of several records given for a label, which states one. */
export const ROW_LABEL_STATES_ONE = "the row's label states one record";
/** The issue of a record that a link of the document can't reach. */
export const rowTargetWithoutAddress = (id: string): string =>
	`the document doesn't declare the record "${id}" and the record has no path or web address, so a link of the document can't reach it`;
/** The issue of an edit whose row wouldn't state the value, or whose document would state something else besides. */
export const ROW_STATES_OTHERWISE = "with this value, the document would state something other than this field of this row";

const refusedField = (field: string, issue: string): RefusalError => {
	const { refused, remedy } = fieldRefusal(field, issue);
	return new RefusalError(refused, remedy, `${field}: ${issue}`);
};

/** A control character or a line separator, which ends a row's line or doesn't show in it. */
const UNSHOWN = /[\p{Cc}\p{Zl}\p{Zp}]/u;
const CODE_SPANS = /(?<!`)(`+)(?!`)(?:(?!\1).)+\1(?!`)/g;
/** A character that starts or ends markup outside a code span. An underscore within a word doesn't. */
const MARKUP = /[`*~<>[\]\\&]|(?<!\w)_|_(?!\w)/;

/** Whether `value` reads as plain words and code wherever a document is rendered. */
const isPlain = (value: string): boolean =>
	!UNSHOWN.test(value) &&
	!value.includes("<a id=") &&
	!MARKUP.test(value.replace(CODE_SPANS, "")) &&
	markdownOf("document")
		.parse(value, {})
		.every(
			({ type, children }) => ["paragraph_open", "paragraph_close", "inline"].includes(type) && (children ?? []).every((child) => ["text", "code_inline"].includes(child.type)),
		);

const sameNames = (a: readonly string[], b: readonly string[]): boolean => new Set([...a, ...b]).size === new Set(a).size && new Set(a).size === new Set(b).size;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const isStatusField = (type: TLinkedType, field: string): boolean => type.fieldOf(DECLARED_ROW_TERMS.status) === field;

/** Returns why a row of a record of `type` can't state `field` in a document that declares `labels`, or undefined where it can: by a checkbox, a label or a link. */
function unstatedInRow(type: TLinkedType, vocab: TLinkVocabulary, labels: readonly TRowLabel[], field: string): string | undefined {
	const inText = [DECLARED_ROW_TERMS.name, DECLARED_ROW_TERMS.description, DECLARED_ROW_TERMS.partOf].some((term) => type.fieldOf(term) === field);
	if (inText || field === type.id) return ROW_FIELD_IN_TEXT;
	if (isStatusField(type, field) || labels.some(({ rel }) => type.fieldOf(rel) === field)) return undefined;
	return vocab.relRange(field) === REL_RANGE.iri && type.fieldOf(field) === field && type.rangeOf(field) !== undefined ? undefined : ROW_FIELD_WITHOUT_LABEL;
}

/** Returns those of `fields` that a row of a record of the type `persistedAs` can state in a document that declares `labels`, which an edit of the row accepts. */
export function rowFields(persistedAs: string, fields: readonly string[], labels: readonly TRowLabel[], vocab: TLinkVocabulary): string[] {
	const type = vocab.typeOf(persistedAs);
	return type === undefined ? [] : fields.filter((field) => unstatedInRow(type, vocab, labels, field) === undefined);
}

/** The edit of the row that declares one record, in the text of the document at `document`. */
export class RowEdit {
	private readonly key: string;
	private readonly type: TLinkedType;

	constructor(
		private readonly address: TIndividualAddress,
		private readonly vocab: TLinkVocabulary,
		private readonly document: TDocumentLocation,
	) {
		const type = vocab.typeOf(address.persistedAs);
		if (type === undefined) throw new Error(`${address.persistedAs} isn't a persisted type, so a row doesn't declare a record of it`);
		this.type = type;
		this.key = `${address.persistedAs}:${address.id}`;
	}

	/** Returns `markdown` with the row stating each of `values`. A value the row states already isn't written. Throws a refusal that names the
	 *  field for one a row can't state, and for a value with which the document would state anything else. */
	edited(markdown: string, values: TRowValues): string {
		const before = this.read(markdown);
		const changed = Object.entries(values).filter(([field, value]) => !this.states(before, field, value));
		let text = markdown;
		for (const [at, [field, value]] of changed.entries()) {
			const read = this.read(text);
			const row = this.rowOf(read);
			// The last change is written first, so the place of each change before it stays the one read.
			for (const { start, end, written } of this.splicesOf(read, row, field, value).sort((a, b) => b.start - a.start))
				text = `${text.slice(0, sourceOffset(read.markdown, row.block, start))}${written}${text.slice(sourceOffset(read.markdown, row.block, end))}`;
			this.assertStated(before, text, field, changed.slice(0, at + 1), changed);
		}
		return text;
	}

	private read = (markdown: string): TReadText => statedText(markdown, this.vocab, this.document);

	private rowOf({ rows }: TReadText): TReadRow {
		const [row, ...others] = rows.filter(({ record }) => this.isRecord(record));
		if (row === undefined || others.length > 0) throw new Error(`${this.document.path} has ${others.length === 0 ? "no row" : "several rows"} that declare ${this.key}`);
		return row;
	}

	private isRecord = (named: TIndividualAddress | undefined): boolean => named !== undefined && named.persistedAs === this.address.persistedAs && named.id === this.address.id;

	/** The ids of the records that the row's links and labels of the edge `field` reach. */
	private reached = ({ facts }: TReadText, field: string): string[] =>
		facts.filter(({ rel, subject }) => this.isRecord(subject) && this.type.fieldOf(rel) === field).map(({ target }) => target.id);

	/** Whether the row states `value` for `field`. */
	private states(read: TReadText, field: string, value: string | readonly string[]): boolean {
		const { record } = this.rowOf(read);
		if (field === this.type.id) return value === record.id;
		if (this.type.fieldOf(DECLARED_ROW_TERMS.partOf) === field && sameNames([value].flat(), record.partOf === undefined ? [] : [record.partOf.id])) return true;
		if (this.type.rangeOf(field) !== undefined) return sameNames([value].flat().filter(Boolean), this.reached(read, field));
		const held = record.fields[field] ?? "";
		return typeof value === "string" && (held === value.trim() || (this.isStatus(field) && held !== "" && held === actionStatusOf(value)));
	}

	private isStatus = (field: string): boolean => isStatusField(this.type, field);

	/** Returns the changes of `row` that write `value` where the row states `field`. */
	private splicesOf(read: TReadText, row: TReadRow, field: string, value: string | readonly string[]): TSplice[] {
		const issue = unstatedInRow(this.type, this.vocab, read.labels, field);
		if (issue !== undefined) throw refusedField(field, issue);
		const given = [value].flat().filter(Boolean);
		if (this.isStatus(field)) return this.status(row, field, given[0] ?? "");
		const label = read.labels.find(({ rel }) => this.type.fieldOf(rel) === field);
		if (label !== undefined) {
			if (given.length > 1) throw refusedField(field, ROW_LABEL_STATES_ONE);
			return this.labelled(read, row, label, field, (given[0] ?? "").trim());
		}
		return this.linked(read, row, field, given);
	}

	/** Writes a status by the row's checkbox, which states whether the work is completed, and by a link to its term where the row has no
	 *  checkbox or the checkbox can't state it. */
	private status(row: TReadRow, field: string, value: string): TSplice[] {
		const status = actionStatusOf(value);
		if (status === undefined) throw refusedField(field, ROW_STATUS_UNKNOWN);
		const { box, nameEnd } = rowPlaces(row.block.content);
		const boxed = box === undefined ? undefined : STATUS_BOX.get(status);
		const ticked: TSplice[] = box === undefined ? [] : [{ start: box, end: box + 1, written: boxed ?? UNTICKED }];
		const links = row.links.filter(({ link }) => this.fieldOfLink(link.text) === field).map(({ link }) => link.span);
		const written = boxed === undefined ? ` ${markdownLink(`${STATUS_WORDS.get(status)}:${DECLARED_ROW_TERMS.status}`, iriIn(TERM_NAMESPACES, status))}` : "";
		const removed = links.map(({ start, end }) => ({ start: this.spaceBefore(row, start), end, written: "" }));
		return [...ticked, ...removed, ...(written === "" ? [] : [{ start: nameEnd, end: nameEnd, written }])];
	}

	private fieldOfLink(text: string): string | undefined {
		const typed = classifyLinkText(text, this.vocab);
		return typed === null ? undefined : this.type.fieldOf(typed.rel);
	}

	private spaceBefore = ({ block }: TReadRow, at: number): number => block.content.slice(0, at).trimEnd().length;

	/** Writes the value after the row's label, or the label and its value at the row's end, or removes them where the value is empty. */
	private labelled(read: TReadText, row: TReadRow, { label, rel }: TReadText["labels"][number], field: string, value: string): TSplice[] {
		if (!isPlain(value)) throw refusedField(field, ROW_VALUE_NOT_PLAIN);
		const { content } = row.block;
		const { descriptionAt } = rowPlaces(content);
		const placed = labelledSpans(content.slice(descriptionAt), read.labels, this.vocab).findLast((each) => each.rel === rel);
		if (placed !== undefined) {
			const [start, end] = [descriptionAt + placed.start, descriptionAt + placed.end];
			if (value === "") return [{ start: content.slice(end).trim() === "" ? this.spaceBefore(row, start) : start, end, written: "" }];
			return [{ start: descriptionAt + placed.valueStart, end: descriptionAt + placed.valueEnd, written: value }];
		}
		const end = content.trimEnd().length;
		const ends = descriptionAt >= end || /[.!?]["')\]]?$/.test(content.slice(0, end));
		return [{ start: end, end, written: `${ends ? "" : "."} ${label}: ${value}.` }];
	}

	/** Writes a typed link to each record the edge reaches newly, ahead of the row's labels, and leaves the words alone of a link to one that it no
	 *  longer reaches. */
	private linked(read: TReadText, row: TReadRow, field: string, ids: readonly string[]): TSplice[] {
		const { content } = row.block;
		const removed = row.links.flatMap(({ link, target }) =>
			target !== undefined && this.fieldOfLink(link.text) === field && !ids.includes(target.id)
				? [{ start: link.span.start, end: link.span.end, written: this.wordsOf(link.text) }]
				: [],
		);
		const reached = this.reached(read, field);
		const links = [...new Set(ids)].filter((id) => !reached.includes(id)).map((id) => this.linkTo(read, field, id));
		if (links.length === 0) return removed;
		const { descriptionAt } = rowPlaces(content);
		const [first] = labelledSpans(content.slice(descriptionAt), read.labels, this.vocab);
		const written = `${links.join(", ")}.`;
		if (first !== undefined) return [...removed, { start: descriptionAt + first.start, end: descriptionAt + first.start, written: `${written} ` }];
		const end = content.trimEnd().length;
		return [...removed, { start: end, end, written: ` ${written}` }];
	}

	/** The words of a typed link's text, escaped as the link's text is written. */
	private wordsOf = (text: string): string => escapedWords(classifyLinkText(text, this.vocab)?.linkText ?? "");

	/** Returns the link of the document that states the edge `field` to the record `id`. */
	private linkTo({ markdown }: TReadText, field: string, id: string): string {
		const persistedAs = this.type.rangeOf(field);
		const located = this.vocab.locatedAt(id);
		if (persistedAs === undefined) throw refusedField(field, ROW_FIELD_WITHOUT_LABEL);
		const url = located?.persistedAs === persistedAs ? { url: id } : {};
		const href = documentHref({ persistedAs, id, title: id, ...url }, { ...this.document, declared: declaredKeys(markdown) });
		if (href === undefined) throw refusedField(field, rowTargetWithoutAddress(id));
		return `[${escapedWords(id.split("/").at(-1) ?? id)}:${field}](${href})`;
	}

	/** Throws the refusal of `field`, the last of `written`, unless `text` states each value of `written`, and everything else that `before` stated but the fields of `changed`. */
	private assertStated(before: TReadText, text: string, field: string, written: readonly TRowValue[], changed: readonly TRowValue[]): void {
		let after: TReadText;
		try {
			after = this.read(text);
		} catch (error) {
			throw refusedField(field, error instanceof Error ? error.message : String(error));
		}
		const edited = new Set(changed.map(([each]) => each));
		const stated = written.every(([each, value]) => this.states(after, each, value));
		// The description holds the row's links, so an edit of a link is compared by the row's other links, and any other edit by the description as well.
		const linked = [before, after].some((read) => this.rowOf(read).links.some(({ link }) => this.isEditedLink(link.text, edited)));
		if (!stated || !same(this.besides(before, edited, linked), this.besides(after, edited, linked))) throw refusedField(field, ROW_STATES_OTHERWISE);
	}

	private isEditedLink = (text: string, edited: ReadonlySet<string>): boolean => edited.has(this.fieldOfLink(text) ?? "");

	/** What a text states besides the fields `edited` of the row: each other row and fact in order, and the row's other fields and links, with its description
	 *  unless `linked`. A label written after a description ends the description's sentence. */
	private besides(read: TReadText, edited: ReadonlySet<string>, linked: boolean): unknown {
		const description = this.type.fieldOf(DECLARED_ROW_TERMS.description);
		const others = (fields: TReadRow["record"]["fields"]) =>
			Object.entries(fields).flatMap(([field, value]) => {
				if (edited.has(field)) return [];
				if (field !== description) return [[field, value]];
				return linked ? [] : [[field, value.replace(/\.$/, "")]];
			});
		return {
			rows: read.rows.map(({ record, links }) =>
				this.isRecord(record)
					? [record.partOf, others(record.fields), links.flatMap(({ link }) => (this.isEditedLink(link.text, edited) ? [] : [[link.text, link.href]]))]
					: record,
			),
			facts: read.facts.filter(({ rel, subject }) => !(this.isRecord(subject) && edited.has(this.type.fieldOf(rel) ?? ""))),
			labels: read.labels,
		};
	}
}

/** Returns `words` with each character that markdown reads as markup escaped. */
const escapedWords = (words: string): string => words.replace(/[\\`*_~<>[\]&]/g, "\\$&");
