/**
 * The kinds of pane (SH26): each kind's column entry, its address, the component that shows it, its label, the column type
 * its pane is marked with, how an entry with its prefix parses, and how a request for a pane that is open updates its view.
 * A pane carries only what identifies it; its id, tag and label derive from its kind.
 */
import * as z from "zod";
import { PartSchema, type TPart } from "@haibun/core/lib/domains/resources.js";
import { ActionSchema } from "@haibun/core/lib/domains/actions.js";
import { SourceLinkSchema, type TSourceLink } from "@haibun/core/lib/domains/source-link.js";
import { StepMethodSchema } from "@haibun/core/lib/steps/domains/step-method.js";
import { PART_DIRECTIVE, partDirectiveFor, readHref, splitPart } from "@haibun/core/lib/mdld/domains/typed-links.js";
import { pathPaneLabel, SHU_ATTR, SHU_TAG, threadPaneLabel } from "../../domains/elements.js";
import { LINE_ENDING, hashWithColumns, splitPaneEntry } from "./address.js";
import { objectId } from "./record-fields.js";
import { PageRefusalSchema, type TPageRefusal } from "../domains/refusal.js";
import { RoutePatchSchema, type TRoutePatch } from "../domains/route.js";

const FlagSchema = z.enum(["min", "max"]).optional();
/** Where a pane stands: minimized or maximized, and docked along the bottom of the page or a column, and the label its view
 *  gave it, which titles it in place of the label its kind derives. */
const PLACEMENT = { flag: FlagSchema, docked: z.boolean().optional(), label: z.string().optional() };
/** What a pane names: a type, a record's id or a field, which an address that leaves it empty doesn't name. */
const NameSchema = z.string().min(1);
/** The fields of a pane that shows a record by its type and id, and its placement. */
const OF_SUBJECT = { persistedAs: NameSchema, subject: NameSchema, ...PLACEMENT };
/** A component's tag is a custom element's name, which HTML has hold a hyphen, so a word without one never names a component. */
const TagSchema = z.string().regex(/^[a-z][a-z0-9]*-[a-z0-9-]*$/);

export const DesiredPaneSchema = z.discriminatedUnion("paneType", [
	z.object({ paneType: z.literal("component"), tag: TagSchema, data: z.record(z.string(), z.unknown()).optional(), ...PLACEMENT, label: z.string() }),
	z.object({
		paneType: z.literal("entity"),
		id: NameSchema,
		persistedAs: NameSchema,
		// A part of the record to show, a quoted passage or a fragment of its media. The pane is the record, so a second
		// reference into the same record opens the same pane.
		selector: PartSchema.optional(),
		/** Products about the record, which its view presents with it, as the record's annotations are. */
		data: z.record(z.string(), z.unknown()).optional(),
		...PLACEMENT,
	}),
	z.object({ paneType: z.literal("type"), persistedAs: NameSchema, ...PLACEMENT }),
	z.object({ paneType: z.literal("filter-eq"), persistedAs: NameSchema, predicate: NameSchema, value: z.string(), ...PLACEMENT }),
	z.object({ paneType: z.literal("filter-prop"), persistedAs: NameSchema, predicate: NameSchema, ...PLACEMENT }),
	z.object({ paneType: z.literal("filter-incoming"), ...OF_SUBJECT }),
	/** The records of a type a class expression selects. */
	z.object({ paneType: z.literal("filter-query"), persistedAs: NameSchema, expression: z.string().min(1), ...PLACEMENT }),
	z.object({ paneType: z.literal("thread"), ...OF_SUBJECT }),
	/** A step as actuality declares it, by its method. */
	z.object({ paneType: z.literal("step"), method: StepMethodSchema, ...PLACEMENT }),
	/** The paths to a criterion or a goal of the unification, by the criterion's address, the goal's domain or the typed CURIE of a record of the goal's type. */
	z.object({ paneType: z.literal("path"), plan: z.string().min(1), ...PLACEMENT }),
	/** An action a caller holds, by what it allows. */
	z.object({ paneType: z.literal("action"), action: ActionSchema, ...PLACEMENT }),
	/** A source file, by the package that holds it and its path from the top of its repository, at a line of it. */
	z.object({ paneType: z.literal("source"), ...SourceLinkSchema.pick({ package: true, path: true }).shape, line: SourceLinkSchema.shape.line.optional(), ...PLACEMENT }),
	/** A column entry the page can't open, as the address states it, with the refusal and its remedy. */
	z.object({ paneType: z.literal("refused"), entry: z.string().min(1), refusal: PageRefusalSchema, ...PLACEMENT }),
]);

export type DesiredPane = z.infer<typeof DesiredPaneSchema>;
export type DesiredPaneType = DesiredPane["paneType"];
export type TPaneFlag = DesiredPane["flag"];

/** The label of the graph's pane, which a link or a view that opens the graph titles it with. */
export const GRAPH_PANE_LABEL = "graph";

/** The pane a view in another bundle opens through `SHU_EVENT.PANE_OPEN`, since the page holds its panes in its own bundle, and what the route states
 *  with it, such as the graph's scene. */
export const PaneOpenSchema = z.object({ pane: DesiredPaneSchema, addToSelection: z.boolean(), route: RoutePatchSchema.optional() });
export type TPaneOpen = z.infer<typeof PaneOpenSchema>;

/** Whether a press or Enter adds the pane it opens beside the others: one with a modifier does, and a plain one replaces the
 *  panes to the right of the pane where it was made. */
export const addsToSelection = (e?: Pick<MouseEvent, "ctrlKey" | "shiftKey" | "metaKey">): boolean => Boolean(e && (e.ctrlKey || e.shiftKey || e.metaKey));

/** The refusal for an address that gives a record's id without its type, so the record can't be opened. */
export const addressWithoutTypeRefusal = (id: string): string =>
	`this address gives the id ${id} without a type, so the record can't be opened. A record's address gives its type and its id.`;

/** The refusal for a column entry that states no pane, or a component that neither the page nor a concern has. */
export const entryWithoutPaneRefusal = (entry: string): string =>
	`this address names the pane ${entry}, which the page doesn't have. A pane is a view of the page, a component that a concern declares, or a record, type, step or source.`;

/** What a pane's kind reads from the page: the component a type's records open in, the title of a component the page can open, undefined for a tag it
 *  can't, and the refusal of an entry, by why it opens no pane. */
export type TPaneContext = { recordComponent(type: string): string | undefined; componentTitle(tag: string): string | undefined; refused(reason: string): TPageRefusal };

/** A view that shows a component pane's data. */
type TProductsView = HTMLElement & { products?: Record<string, unknown> };
/** A view that shows a part of the record it shows, and presents products about that record. */
type TRecordView = HTMLElement & { revealPart?: (part: TPart) => void; presentAbout?: (products: Record<string, unknown>) => void };

/** A view that shows a line of the source it shows. */
type TSourceView = HTMLElement & { revealLine?: (line: number) => void };

/** A pane of one kind. */
type TPaneOf<K extends DesiredPaneType> = Extract<DesiredPane, { paneType: K }>;
/** What a column entry states of a pane of one kind, without where the pane stands, as the pane schema reads it. */
type TParsed<K extends DesiredPaneType> = Omit<Extract<z.input<typeof DesiredPaneSchema>, { paneType: K }>, "paneType" | "flag" | "docked">;

/** A kind of pane. Method signatures, so a kind's entry reads as an entry for any pane. `seed` gives a new pane's view what
 *  it shows before the view attaches, and `update` gives an open pane's view what a new request for it carries. `parse` returns a
 *  text where the kind refuses the entry: why. */
type TPaneKind<K extends DesiredPaneType> = {
	prefix: string;
	address(d: TPaneOf<K>): string;
	entry(d: TPaneOf<K>, id: string): string;
	tag(d: TPaneOf<K>, context: TPaneContext): string;
	label(d: TPaneOf<K>): string;
	column(d: TPaneOf<K>): string;
	parse?(body: string): TParsed<K> | string | null;
	seed?(d: TPaneOf<K>, view: HTMLElement): void;
	update?(d: TPaneOf<K>, view: HTMLElement): void;
};

/** `left:right` split at its first colon, or null where it doesn't have one. */
const atColon = (s: string): readonly [string, string] | null => {
	const i = s.indexOf(":");
	return i < 0 ? null : [s.slice(0, i), s.slice(i + 1)];
};
/** A type and the one value an entry names after it, as `Type:value`. */
const ofType =
	<F extends string>(field: F) =>
	(body: string) => {
		const split = atColon(body);
		return split ? ({ persistedAs: split[0], [field]: split[1] } as { persistedAs: string } & Record<F, string>) : null;
	};
/** The entry of a pane whose entry is its id. */
const byId = (_d: DesiredPane, id: string): string => id;
/** Gives a component pane's view the data its pane carries. */
const giveData = (d: TPaneOf<"component">, view: HTMLElement): void => {
	if (d.data) (view as TProductsView).products = d.data;
};
/** Gives a refusal's view the refusal its pane carries. */
const giveRefusal = (d: TPaneOf<"refused">, view: HTMLElement): void => {
	(view as HTMLElement & { refusal?: TPageRefusal }).refusal = d.refusal;
};
/** Gives a record's view the products about the record its pane carries. */
const presentAbout = (d: TPaneOf<"entity">, view: HTMLElement): void => {
	if (d.data === undefined) return;
	const { presentAbout } = view as TRecordView;
	if (presentAbout === undefined) throw new Error(`<${view.localName}> shows ${d.persistedAs} ${d.id} and doesn't present products about it`);
	presentAbout.call(view, d.data);
};

/** Each kind of pane. A component's entry is its tag, which doesn't have a prefix, so an entry that a prefix doesn't name is
 *  a component. */
export const PANE_KINDS = {
	component: { prefix: "", address: (d) => d.tag, entry: byId, tag: (d) => d.tag, label: (d) => d.label, column: (d) => d.tag, seed: giveData, update: giveData },
	entity: {
		prefix: "e:",
		address: (d) => objectId(d.persistedAs, d.id),
		// The entry of a record opened at a part names the part.
		entry: (d, id) => (d.selector ? `${id}${PART_DIRECTIVE}${partDirectiveFor(d.selector)}` : id),
		// A type declares the component its records open in, else the entity column shows them.
		tag: (d, context) => {
			const declared = context.recordComponent(d.persistedAs);
			return declared === undefined ? SHU_TAG.ENTITY_COLUMN : declared;
		},
		label: (d) => d.id,
		column: () => "entity",
		parse: (body) =>
			readHref(
				() => {
					const { base, anchor } = splitPart(body);
					const split = atColon(base);
					return split ? { persistedAs: split[0], id: split[1], ...(anchor ? { selector: anchor } : {}) } : addressWithoutTypeRefusal(body);
				},
				(reason) => reason,
			),
		seed: presentAbout,
		// An open record's view already shows the record, so a request with a part gives it the part to show.
		update: (d, view) => {
			if (d.selector) (view as TRecordView).revealPart?.(d.selector);
			presentAbout(d, view);
		},
	},
	type: {
		prefix: "type:",
		address: (d) => d.persistedAs,
		entry: byId,
		tag: () => SHU_TAG.TYPE_COLUMN,
		// U-DECISION: a type's pane is titled as the type's declaration, "Type: Email", apart from the index pane of the same type, which
		// lists its records.
		label: (d) => `Type: ${d.persistedAs}`,
		column: () => "type",
		parse: (body) => ({ persistedAs: body }),
	},
	"filter-eq": {
		prefix: "f:",
		address: (d) => `${d.persistedAs}:${d.predicate}=${d.value}`,
		entry: byId,
		tag: () => SHU_TAG.FILTER_COLUMN,
		label: (d) => `${d.predicate}=${d.value}`,
		column: () => "filter",
		parse: (body) => {
			const split = atColon(body);
			const eq = split ? split[1].indexOf("=") : -1;
			return split && eq >= 0 ? { persistedAs: split[0], predicate: split[1].slice(0, eq), value: split[1].slice(eq + 1) } : null;
		},
	},
	"filter-prop": {
		prefix: "p:",
		address: (d) => `${d.persistedAs}:${d.predicate}`,
		entry: byId,
		tag: () => SHU_TAG.FILTER_COLUMN,
		label: (d) => d.predicate,
		column: () => "filter",
		parse: ofType("predicate"),
	},
	"filter-incoming": {
		prefix: "i:",
		address: (d) => `${d.persistedAs}:${d.subject}`,
		entry: byId,
		tag: () => SHU_TAG.FILTER_COLUMN,
		label: (d) => `links to ${d.subject}`,
		column: () => "filter",
		parse: ofType("subject"),
	},
	"filter-query": {
		prefix: "x:",
		address: (d) => `${d.persistedAs}:${d.expression}`,
		entry: byId,
		tag: () => SHU_TAG.FILTER_COLUMN,
		label: (d) => `Query: ${d.persistedAs}`,
		column: () => "filter",
		parse: ofType("expression"),
	},
	thread: {
		prefix: "t:",
		address: (d) => `${d.persistedAs}:${d.subject}`,
		entry: byId,
		tag: () => SHU_TAG.THREAD_COLUMN,
		label: (d) => threadPaneLabel(d.subject),
		column: () => "thread",
		parse: ofType("subject"),
	},
	step: {
		prefix: "def:",
		address: (d) => d.method,
		entry: byId,
		tag: () => SHU_TAG.STEP_DEFINITION,
		label: (d) => d.method,
		column: () => "step",
		parse: (method) => ({ method }),
	},
	path: {
		prefix: "path:",
		address: (d) => d.plan,
		entry: byId,
		tag: () => SHU_TAG.PATH_COLUMN,
		label: (d) => pathPaneLabel(d.plan),
		column: () => "path",
		parse: (plan) => ({ plan }),
	},
	action: {
		prefix: "act:",
		address: (d) => d.action,
		entry: byId,
		tag: () => SHU_TAG.ACTION_COLUMN,
		label: (d) => d.action,
		column: () => "action",
		parse: (action) => ({ action }),
	},
	source: {
		prefix: "src:",
		// A package's name doesn't hold a space, so the first one ends it.
		address: (d) => `${d.package} ${d.path}`,
		// The entry of a source opened at a line names the line, and the pane is the source, so another line of it opens in the same pane.
		entry: (d, id) => (d.line === undefined ? id : `${id}#L${d.line}`),
		tag: () => SHU_TAG.SOURCE_COLUMN,
		label: (d) => d.path,
		column: () => "source",
		parse: (body) => {
			const line = LINE_ENDING.exec(body)?.[1];
			const [pkg, ...path] = body.replace(LINE_ENDING, "").split(" ");
			return pkg === undefined || path.length === 0 ? null : { package: pkg, path: path.join(" "), ...(line === undefined ? {} : { line: Number(line) }) };
		},
		update: (d, view) => {
			if (d.line !== undefined) (view as TSourceView).revealLine?.(d.line);
		},
	},
	// A refused entry stays whole, so the address the reader followed stays as they wrote it.
	refused: {
		prefix: "",
		address: (d) => d.entry,
		entry: byId,
		tag: () => SHU_TAG.REFUSAL,
		label: (d) => `Refused: ${d.entry}`,
		column: () => "refused",
		seed: giveRefusal,
		update: giveRefusal,
	},
} satisfies { [K in DesiredPaneType]: TPaneKind<K> };

/** A kind's entry, read for any pane, as its method signatures allow. */
type TAnyPaneKind = {
	prefix: string;
	address(d: DesiredPane): string;
	entry(d: DesiredPane, id: string): string;
	tag(d: DesiredPane, context: TPaneContext): string;
	label(d: DesiredPane): string;
	column(d: DesiredPane): string;
	parse?(body: string): object | string | null;
	seed?(d: DesiredPane, view: HTMLElement): void;
	update?(d: DesiredPane, view: HTMLElement): void;
};

/** Returns the entry of a pane's kind. */
const kindOf = (d: DesiredPane): TAnyPaneKind => PANE_KINDS[d.paneType];

/** Returns the id a pane is held and addressed by: its kind's prefix and its address. */
export const paneIdOf = (d: DesiredPane): string => `${kindOf(d).prefix}${kindOf(d).address(d)}`;

/** Returns the column entry that addresses a pane. */
export const columnEntryOf = (d: DesiredPane): string => kindOf(d).entry(d, paneIdOf(d));

/** The address of a pane, written as the address bar writes a column, with the view state `state` names, so a link to it can be
 *  opened in a tab, copied and previewed. */
export function paneHref(desired: DesiredPane, state?: TRoutePatch): string {
	return hashWithColumns([columnEntryOf(desired)], state);
}

/** Returns the pane of the source `source` links, at its line. */
export const sourcePane = ({ package: pkg, path, line }: TSourceLink): DesiredPane => ({ paneType: "source", package: pkg, path, line });

/** Returns the component that shows a pane. */
export const tagOf = (d: DesiredPane, context: TPaneContext): string => kindOf(d).tag(d, context);

/** Returns a pane's label: the label its view gave it, else the label its kind derives. */
export const labelOf = (d: DesiredPane): string => (d.label === undefined ? kindOf(d).label(d) : d.label);

/** Returns the column type that marks a pane. */
export const columnTypeOf = (d: DesiredPane): string => kindOf(d).column(d);

/** Gives a new pane's view what it shows before it attaches. */
export const seedView = (d: DesiredPane, view: HTMLElement): void => kindOf(d).seed?.(d, view);

/** Gives an open pane's view what a new request for it carries. */
export const updateView = (d: DesiredPane, view: HTMLElement): void => kindOf(d).update?.(d, view);

/** Returns the kind whose prefix starts `body`, with what the rest of `body` states of a pane of it, null where the kind can't read it or it states no pane of the kind, and why where the kind refuses it, or undefined for
 *  an entry without a kind's prefix, which is a component's tag. */
function kindNamed(body: string): { paneType: DesiredPaneType; parsed: object | null; refused?: string } | undefined {
	for (const [paneType, kind] of Object.entries(PANE_KINDS) as [DesiredPaneType, TAnyPaneKind][]) {
		if (!kind.prefix || !kind.parse || !body.startsWith(kind.prefix)) continue;
		const read = kind.parse(body.slice(kind.prefix.length));
		if (typeof read === "string") return { paneType, parsed: null, refused: read };
		return { paneType, parsed: DesiredPaneSchema.safeParse({ paneType, ...read }).success ? read : null };
	}
	return undefined;
}

/** Returns the pane a column entry names. The prefix names the kind, an entry without a kind's prefix is a component's tag, and the entry's endings state
 *  where the pane stands. Every entry states a pane: one the page can't open is a refused pane, which states why with its remedy, such as a record's id
 *  without its type, a part that can't be read, or a component the page doesn't have. */
export function parseColEntry(raw: string, context: TPaneContext): DesiredPane {
	const { id: body, endings } = splitPaneEntry(raw);
	const placement = { flag: endings.has("max") ? ("max" as const) : endings.has("min") ? ("min" as const) : undefined, docked: endings.has("dock") || undefined };
	const named = kindNamed(body);
	const stated = named === undefined ? { paneType: "component", tag: body, label: context.componentTitle(body) } : { paneType: named.paneType, ...named.parsed };
	const read = DesiredPaneSchema.safeParse({ ...stated, ...placement });
	if (read.success) return read.data;
	const why = named?.refused === undefined ? entryWithoutPaneRefusal(body) : named.refused;
	return DesiredPaneSchema.parse({ paneType: "refused", entry: body, refusal: context.refused(why), ...placement });
}

/** Returns the id of the pane a column entry names: the entry without its endings and without the part or the line it opens the pane at. */
export function paneIdOfEntry(raw: string): string {
	const { id: body } = splitPaneEntry(raw);
	const named = kindNamed(body);
	return named === undefined || named.parsed === null ? body : paneIdOf({ paneType: named.paneType, ...named.parsed } as DesiredPane);
}

/** Returns the type of the records a pane's column entry names, or undefined where its kind doesn't show a type's records, as a view pane
 *  doesn't. A pane's head links to it. */
export function paneTypeOf(raw: string): string | undefined {
	const parsed: { persistedAs?: unknown } | null | undefined = kindNamed(splitPaneEntry(raw).id)?.parsed;
	return typeof parsed?.persistedAs === "string" ? parsed.persistedAs : undefined;
}

/** A pane's key in the `activePane` signal: its columnKey, or its column-type for the query pane, which doesn't have a
 *  columnKey. A pane that lacks both is a fault in the view that renders it. */
export function paneKeyOf(pane: HTMLElement): string {
	const key = pane.dataset.columnKey;
	if (key !== undefined) return key;
	const type = pane.getAttribute(SHU_ATTR.COLUMN_TYPE);
	if (type === null) throw new Error(`a column pane lacks both a columnKey and a ${SHU_ATTR.COLUMN_TYPE}. The column strip sets one where it renders the pane.`);
	return type;
}
