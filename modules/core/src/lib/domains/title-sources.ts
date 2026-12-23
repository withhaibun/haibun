/**
 * The sources of a record's title: the rels that title a record by their strength, the property or edge a type declares as its
 * title, and the text each source reads. `composeTitle` in `hypermedia.ts` orders them.
 */
import { LinkRelations, type THypermediaTopology } from "./resources.js";
import { mediaTypeOfDef } from "./type-fields.js";
import { relOfProperty } from "./domain-topology.js";
import { isJsonMedia } from "./media-types.js";
import { JsonObjectTextSchema } from "./json-text.js";
import * as z from "zod";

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
/** What titles a type: the property or edge it declares (`topology.displayLabel`), whether it is an edge, which titles it by
 *  the record at which it points, and the media type that property declares. */
export type TTitledBy = { key: string; through: boolean; mediaType?: string };

/** The declarations that state a type's title, as its topology and the concern the catalog states of it both hold them. */
type TTitleDeclarations = { displayLabel?: string; edges?: Readonly<Record<string, unknown>>; properties: Readonly<Record<string, string | { rel: string; mediaType?: string }>> };

/** Returns the property or edge that titles a type's records: the one the type declares (`topology.displayLabel`), else the
 *  property it declares as its name (`as:name`), such as an email's subject. Each other type is titled record by record. */
export function titledByOf({ displayLabel, edges, properties }: TTitleDeclarations): TTitledBy | undefined {
	const key = displayLabel ?? Object.entries(properties).find(([, def]) => relOfProperty(def) === LinkRelations.NAME.rel)?.[0];
	if (key === undefined) return undefined;
	const mediaType = mediaTypeOfDef(properties[key]);
	return { key, through: edges?.[key] !== undefined, ...(mediaType === undefined ? {} : { mediaType }) };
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

/** The members of a JSON document that title it: its `name`, else its JSON-LD type and id, in their keyword or compact form. */
const JsonDocumentTitleSchema = z.object({
	name: z.string().min(1).optional(),
	"@type": z.union([z.string(), z.array(z.string())]).optional(),
	type: z.union([z.string(), z.array(z.string())]).optional(),
	"@id": z.string().min(1).optional(),
	id: z.string().min(1).optional(),
});

/** Returns the title of `text` where it is a JSON document: its `name`, else its type and its id, joined by a space, or undefined where
 *  the document doesn't state one of them, so a record holding it isn't titled by raw JSON. Returns `text` where it isn't a JSON object. */
export function jsonDocumentTitle(text: string): string | undefined {
	const parsed = JsonObjectTextSchema.safeParse(text);
	if (!parsed.success) return text;
	const members = JsonDocumentTitleSchema.safeParse(parsed.data);
	if (!members.success) return undefined;
	const { name, type, id } = { name: members.data.name, type: members.data["@type"] ?? members.data.type, id: members.data["@id"] ?? members.data.id };
	if (name !== undefined) return name;
	const words = [...[type ?? []].flat(), ...(id === undefined ? [] : [id])];
	return words.length === 0 ? undefined : words.join(" ");
}

/** Returns the media type a record states, in the field of the `mediaType` rel. */
export function statedMediaOf(rels: Record<string, string> | undefined, getProperty: (field: string) => unknown): string | undefined {
	const field = rels === undefined ? undefined : Object.entries(rels).find(([, rel]) => rel === LinkRelations.MEDIA_TYPE.rel)?.[0];
	const media = field === undefined ? undefined : getProperty(field);
	return typeof media === "string" ? media : undefined;
}

/** Whether a record states that its content is a JSON document. */
export function holdsJsonDocument(rels: Record<string, string> | undefined, getProperty: (field: string) => unknown): boolean {
	const media = statedMediaOf(rels, getProperty);
	return media !== undefined && isJsonMedia(media);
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

/** The type's declared title resolved to text: the title of the record its edge points at, or its id where the record states the edge as a
 *  field and the target's title isn't read, else its property's value. */
export function resolveDeclaredLabel(args: { getProperty: (field: string) => unknown; displayLabel?: TDeclaredTitle }): string | undefined {
	const declared = args.displayLabel;
	if (!declared) return undefined;
	const linked = declared.through ? declared.linkedLabel?.trim() : undefined;
	return linked || titleOfValue(args.getProperty(declared.key));
}

/**
 * Contents of a subject's owned parts, gathered from quads already in memory: for each edge the subject's type owns, whatever
 * type the part is, look up that part's content via `contentOfBody`. Feeds `composeDisplayLabel` where the preview must come
 * from quads rather than a server-side index.
 */
export function linkedBodyContents(
	subjectQuads: ReadonlyArray<{ predicate: string; object: unknown; objectType?: string }>,
	ownedEdges: ReadonlySet<string>,
	contentOfBody: (bodySubject: string) => string | undefined,
): string[] {
	const out: string[] = [];
	for (const q of subjectQuads) {
		if (!ownedEdges.has(q.predicate) || q.objectType === undefined || typeof q.object !== "string") continue;
		const c = contentOfBody(q.object);
		if (typeof c === "string" && c.length > 0) out.push(c);
	}
	return out;
}
