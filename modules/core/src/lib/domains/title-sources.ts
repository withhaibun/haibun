/**
 * The sources of a record's title: the rels that title a record by their strength, the property or edge a type declares as its
 * title, and the text each source reads. `composeTitle` in `hypermedia.ts` orders them.
 */
import { LinkRelations, type THypermediaTopology } from "./resources.js";
import { relOf } from "./type-fields.js";

/**
 * Property rels searched to derive an individual's display label, split by strength.
 * HEADLINE rels (LABEL, NAME, CONTENT) are the node's own title, returned bare. LABEL
 * (rdfs:label) is first: the explicit, type-agnostic display label any resource may carry
 * it applies where the AS `name` doesn't (a Principal/DID, a cross-vocab node) and an
 * explicit label deliberately overrides the entity's name. WEAK rels (seqPath, schemaObject,
 * context) are provenance pointers, returned prefixed (`field: value`) since the value alone
 * isn't self-describing: they only label a node that doesn't have a better title. `composeDisplayLabel`
 * slots the linked-body preview BETWEEN them: a body-backed node (e.g. a Note with a
 * seqPath) is titled by its body, never by its seqPath. Shared by every cluster producer so
 * priorities can't drift.
 */
/** rdfs:label alone: the reader's explicit display label, which outranks even the type's own declared labeling property. */
export const DISPLAY_LABEL_EXPLICIT: ReadonlyArray<{ rel: string; bare: boolean }> = [{ rel: LinkRelations.LABEL.rel, bare: true }];
/** The cross-domain title rels every domain shares, resolved when a type doesn't designate a labeling property of its own. */
export const DISPLAY_LABEL_SHARED: ReadonlyArray<{ rel: string; bare: boolean }> = [
	{ rel: LinkRelations.NAME.rel, bare: true },
	{ rel: LinkRelations.CONTENT.rel, bare: true },
];
/** The rels whose field value titles a record. composeDisplayLabel reads them in this order. */
export const TITLE_RELS: readonly string[] = [...DISPLAY_LABEL_EXPLICIT, ...DISPLAY_LABEL_SHARED].map(({ rel }) => rel);
export const DISPLAY_LABEL_WEAK: ReadonlyArray<{ rel: string; bare: boolean }> = [
	{ rel: LinkRelations.SEQ_PATH.rel, bare: false },
	{ rel: LinkRelations.SCHEMA_OBJECT.rel, bare: false },
	{ rel: LinkRelations.CONTEXT.rel, bare: false },
];
/**
 * Whether a declared label resolves THROUGH the property, to the label of the individual it points at, rather than
 * reading the property's own value. The rel's declared range determines it, so a type states only WHICH property titles it,
 * never how that property resolves.
 */
/** What titles a type: the property or edge it declares (`topology.displayLabel`), and whether it is an edge, which
 *  titles it by the record at which it points. */
export type TTitledBy = { key: string; through: boolean };

/** Returns the property or edge that titles a type's records: the one the type declares (`topology.displayLabel`), else the
 *  property it declares as its name (`as:name`), such as an email's subject. Each other type is titled record by record. */
export function titledByOf({ displayLabel, edges, properties }: Pick<THypermediaTopology, "displayLabel" | "edges" | "properties">): TTitledBy | undefined {
	if (displayLabel !== undefined) return { key: displayLabel, through: edges?.[displayLabel] !== undefined };
	const named = Object.entries(properties).find(([, def]) => relOf(def) === LinkRelations.NAME.rel)?.[0];
	return named === undefined ? undefined : { key: named, through: false };
}

/** The field that titles a type's records, as a concern of the catalog states it, where the type has one. */
export const displayLabelOf = (topology: THypermediaTopology): { displayLabel?: string } => {
	const title = titledByOf(topology);
	return title === undefined ? {} : { displayLabel: title.key };
};

/** A title as a type declares it for one record: for an edge, the title of the record it points at, where it points at one. */
export type TDeclaredTitle = TTitledBy & { linkedLabel?: string };

/** A value as a title: text or a number as it is, a list as its members. */
function titleOfValue(value: unknown): string | undefined {
	if (typeof value === "string") return value.trim() || undefined;
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	if (Array.isArray(value))
		return (
			value
				.map(titleOfValue)
				.filter((member) => member !== undefined)
				.join(", ") || undefined
		);
	return undefined;
}

/** Maximum length for a display label (bytes/chars). Truncated values are suffixed with an ellipsis. */
export const MAX_DISPLAY_LABEL_LEN = 80;

export function resolveFromCandidates(
	rels: Record<string, string> | undefined,
	getProperty: (field: string) => unknown,
	candidates: ReadonlyArray<{ rel: string; bare: boolean }>,
): string | undefined {
	if (!rels) return undefined;
	const fieldByRel = new Map<string, string>();
	for (const [field, rel] of Object.entries(rels)) {
		if (!fieldByRel.has(rel)) fieldByRel.set(rel, field);
	}
	for (const candidate of candidates) {
		const field = fieldByRel.get(candidate.rel);
		if (!field) continue;
		const value = getProperty(field);
		if (value === undefined || value === null || value === "") continue;
		return candidate.bare ? String(value) : `${field}: ${String(value)}`;
	}
	return undefined;
}

/** Shortest non-empty trimmed string: the concise linked-body summary, not a large signed or encoded blob. */
export function shortestBody(values: ReadonlyArray<string | null | undefined>): string | undefined {
	let best: string | undefined;
	for (const v of values) {
		const s = typeof v === "string" ? v.trim() : "";
		if (s && (best === undefined || s.length < best.length)) best = s;
	}
	return best;
}

/** The type's declared title resolved to text: the title of the record its edge points at, else its property's value. */
export function resolveDeclaredLabel(args: { getProperty: (field: string) => unknown; displayLabel?: TDeclaredTitle }): string | undefined {
	const declared = args.displayLabel;
	if (!declared) return undefined;
	if (declared.through) return declared.linkedLabel?.trim() || undefined;
	return titleOfValue(args.getProperty(declared.key));
}

/**
 * Contents of a subject's linked Body sub-resources, gathered from quads already in
 * memory: for each `hasBody` edge (object typed as the body label) look up that body's
 * content via `contentOfBody`. Feeds `composeDisplayLabel` where the preview must come
 * from quads rather than a server-side index.
 */
export function linkedBodyContents(
	subjectQuads: ReadonlyArray<{ object: unknown; objectType?: string }>,
	contentOfBody: (bodySubject: string) => string | undefined,
	bodyLabel: string,
): string[] {
	const out: string[] = [];
	for (const q of subjectQuads) {
		if (q.objectType !== bodyLabel || typeof q.object !== "string") continue;
		const c = contentOfBody(q.object);
		if (typeof c === "string" && c.length > 0) out.push(c);
	}
	return out;
}
