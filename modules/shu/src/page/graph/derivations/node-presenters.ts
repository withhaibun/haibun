/**
 * Per-@type node presenters: each states a node's SEMANTIC presentation (a backend-neutral NodeMark), the view hands
 * each node off to `presenterForType(node.type)`. A table keyed by @type with a capability-driven DEFAULT covers
 * the types it doesn't list, so this is hypermedia-led (a node's declared rels/capabilities pick its mark) with per-type
 * overrides, not a hardcoded type enumeration. Pure + fail-fast (assertNodeMark checks every mark). The colour is
 * the shared per-type colour, and the paints translate the mark to their medium.
 */
import { colorForType } from "./type-colors.js";
import { CLASS_LABEL, LinkRelations, PROPERTY_LABEL } from "@haibun/core/lib/domains/resources.js";
import { SEQ_PATH_FIELD } from "@haibun/core/lib/actuality/domains/seq-path.js";
import { effortText } from "@haibun/core/lib/actuality/domains/record-time.js";
import { workFieldsOf } from "@haibun/core/lib/records/derivations/work-fields.js";
import { eventMarkerStyle } from "../../derivations/event-marker.js";
import { inReadSaid } from "../../derivations/task-states.js";
import { ACTION_STATUS_MARKS, REFERENCE_MARK_STYLE, actionStatusWord, taskStateMark, type TEventMarkerStyle } from "../../derivations/status-mark.js";
import { REFERENCE_MARK } from "@haibun/core/lib/records/domains/unit.js";
import { IN_READ_FIELD, InReadSchema, TASK_STATES_FIELD, TaskStatesSchema, type TTaskState } from "@haibun/core/lib/records/domains/task-state.js";
import { REFUSAL_CAUSE, UnheldCauseSchema, type TUnheldCause } from "@haibun/core/lib/domains/refusal.js";
import { REFERENCE_CAUSE_FIELD } from "../../derivations/reference.js";
import { assertNodeMark, type NodeMark } from "../domains/graph-scene.js";

/** The slice of a node a presenter reads, identity + display name + @type. */
export type SceneNode = { id: string; name: string; type: string; isCluster?: boolean; properties?: Record<string, unknown> };
/** Capabilities the layout has detected for this node (from its declared rels), passed as context to the presenter.
 *  `time` = a placed calendar task (epoch-ms span, the bar's world length, and the room to its lane's next bar); absent when not time-laid-out. */
export type PresentContext = Pick<NodeMark, "zExtent" | "repeats">;

interface NodePresenter {
	/** A node's mark: what it looks like. Must return an assertNodeMark()-validated mark. */
	present(node: SceneNode, ctx: PresentContext): NodeMark;
}

/** The task states a node's record holds, read from `TASK_STATES_FIELD`, in the order the derivation states them, or none. */
export const taskStatesOf = (n: Pick<SceneNode, "properties">): readonly TTaskState[] => {
	const states = n.properties?.[TASK_STATES_FIELD];
	return Array.isArray(states) ? TaskStatesSchema.shape.states.parse(states) : [];
};

/** What the records the reader may read state of a node's record beside its states, in words, or undefined where the reader is told each state. */
export function inReadOfNode(n: Pick<SceneNode, "properties">): string | undefined {
	const inRead = InReadSchema.optional().parse(n.properties?.[IN_READ_FIELD]);
	return inRead === undefined ? undefined : inReadSaid(inRead);
}

/** Whether the node stands for a record the store doesn't hold, which another record names. */
export const isReference = (n: Pick<SceneNode, "properties">): boolean => n.properties?.[REFERENCE_MARK] === true;

/** What a node that stands for a record the store doesn't hold states of it: the cause its read stated, or the record alone where the graph's
 *  own quads mark it. Undefined for a node of a held record. */
export function referenceOfNode(n: Pick<SceneNode, "id" | "type" | "properties">): TUnheldCause | undefined {
	if (!isReference(n)) return undefined;
	const stated = n.properties?.[REFERENCE_CAUSE_FIELD];
	return stated === undefined ? { cause: REFUSAL_CAUSE.unheld, ref: { persistedAs: n.type, id: n.id } } : UnheldCauseSchema.parse(stated);
}

/** The schema.org ActionStatusType a node's record states where it holds no task state, by its word, or undefined: a task's states
 *  outrank its status, which they derive from. */
export const actionStatusOf = (n: Pick<SceneNode, "properties">): ReturnType<typeof actionStatusWord> =>
	taskStatesOf(n).length > 0 ? undefined : actionStatusWord(n.properties?.[LinkRelations.ACTION_STATUS.rel]);

/** The work a node's record estimates, as core reads it from its statements (`workFieldsOf`), in days, hours and minutes, or undefined
 *  where it estimates none. */
export const estimatedEffortOf = (n: Pick<SceneNode, "properties">): string | undefined => {
	const { effortMs } = workFieldsOf(Object.entries(n.properties ?? {}));
	return effortMs > 0 ? effortText(effortMs) : undefined;
};

/** What a node's record states of its schedule, as the reading words it: the start and end it forecasts, or why the schedule places it nowhere, or
 *  undefined where it states neither. */
export const forecastOf = (n: Pick<SceneNode, "properties">): string | undefined => {
	const { [LinkRelations.FORECAST_START.rel]: start, [LinkRelations.FORECAST_END.rel]: end, [LinkRelations.FORECAST_UNPLACED.rel]: unplaced } = n.properties ?? {};
	if (typeof start === "string" && typeof end === "string") return `forecast ${start} to ${end}`;
	return typeof unplaced === "string" ? `unplaced: ${unplaced}` : undefined;
};

/** The mark of a node's record: of a record the store doesn't hold, else of the task states it holds, else of the schema.org
 *  ActionStatusType it states, or undefined where it holds none of these. Its symbol leads the node's label and its colour is the node's,
 *  so colour isn't the only signal of a state; the words of each state are read in the node's line of the reading. */
const recordMarkOf = (n: SceneNode): TEventMarkerStyle | undefined => {
	if (isReference(n)) return REFERENCE_MARK_STYLE;
	const status = actionStatusOf(n);
	return taskStateMark(taskStatesOf(n))?.style ?? (status === undefined ? undefined : ACTION_STATUS_MARKS[status]);
};

/** Formats raw identifiers and identity metadata into compact, readable chip text without altering ordinary record titles. */
export function readableNodeName(n: SceneNode): string {
	let text = n.name;
	if (text.startsWith("did:key:") && text.length > 24 && !text.includes(" ")) {
		text = `${text.slice(0, 16)}…${text.slice(-6)}`;
	} else if (text.startsWith("urn:zcap:root:")) {
		const raw = text.slice("urn:zcap:root:".length);
		let decoded = raw;
		try {
			decoded = decodeURIComponent(raw);
		} catch {
			// Keep the raw suffix when percent-encoding is malformed.
		}
		text = `root · ${decoded.replace(/^https?:\/\//, "")}`;
	}
	const email = n.properties?.email;
	if (typeof email === "string" && email.includes("@") && !text.includes(email)) {
		text = `${text} <${email}>`;
	}
	const kind = n.properties?.kind;
	if (n.name.startsWith("did:") && typeof kind === "string" && kind.length > 0) {
		const shortKind = kind.includes(":") ? kind.slice(kind.indexOf(":") + 1) : kind;
		if (shortKind.length > 0 && !text.includes(shortKind)) text = `${text} · ${shortKind}`;
	}
	const revoked = n.properties?.[LinkRelations.REVOKED.rel];
	if (revoked !== undefined && revoked !== null && revoked !== false && revoked !== "") {
		text = `${text} [revoked]`;
	}
	return text;
}

/** A node's label: its readable name, after the symbol of its record's mark where it has one. */
export const labelOf = (n: SceneNode): string => {
	const mark = recordMarkOf(n);
	const name = readableNodeName(n);
	return mark === undefined ? name : `${mark.symbol.glyph} ${name}`;
};

/** A node's colour: its record's mark colour, else of the outcome its record states as a step's status, else its type's colour. The
 *  record's id and level read as its step's event does, so a node marks a nested call's failure or a handed-out call as its timeline row
 *  does, and not as a fault. */
const colourOf = (n: SceneNode): string => {
	const mark = recordMarkOf(n);
	if (mark !== undefined) return mark.color;
	const status = n.properties?.[LinkRelations.ACTION_STATUS.rel];
	if (typeof status !== "string") return colorForType(n.type);
	const level = n.properties?.[SEQ_PATH_FIELD.level];
	return eventMarkerStyle({ kind: "lifecycle", type: "step", status, id: n.id, level }).color;
};

/** What depicts a node as a picture: the record its `image` edge names, or the node itself where it is a File of an image
 *  media type, which depicts itself. The mark's `image` names the File's id; the surface that draws it reads its bytes
 *  through that File's own content link. */
export const depictionOf = (n: Pick<SceneNode, "properties">): string | undefined => {
	const depicted = n.properties?.[LinkRelations.IMAGE.rel];
	if (typeof depicted === "string" && depicted.length > 0) return depicted;
	const mediaType = n.properties?.[LinkRelations.MEDIA_TYPE.rel];
	return typeof mediaType === "string" && mediaType.startsWith("image/") ? "self" : undefined;
};

/** The fallback presenter for any unregistered @type: capability-driven. A node placed as a calendar task renders as a
 *  duration box on its time span; otherwise a label chip in the free (force) layout, coloured by its outcome or type. */
export const CAPABILITY_PRESENTER: NodePresenter = {
	present(n, ctx) {
		const color = colourOf(n);
		const depiction = depictionOf(n);
		if (depiction !== undefined && !n.isCluster) {
			return assertNodeMark({ id: n.id, type: n.type, kind: "image", label: labelOf(n), color, isCluster: n.isCluster, image: depiction === "self" ? n.id : depiction });
		}
		if (ctx.zExtent !== undefined && !n.isCluster) {
			return assertNodeMark({ id: n.id, type: n.type, kind: "box", label: labelOf(n), color, isCluster: n.isCluster, ...ctx });
		}
		return assertNodeMark({ id: n.id, type: n.type, kind: "chip", label: labelOf(n), color, isCluster: n.isCluster });
	},
};

// The merged ontology's SCHEMA types each carry their own paint KIND, symmetrically through the mark registry: a Property
// is a "lozenge" (an elongated diamond holding the name), a Class a "square" token, set apart from the rounded instance
// chips. The plain @type name is the label; the shape carries the kind.
const schemaPresenter = (schema: "class" | "property"): NodePresenter => ({
	present: (n) =>
		assertNodeMark({
			id: n.id,
			type: n.type,
			kind: schema === "property" ? "lozenge" : "square",
			label: n.name,
			color: colorForType(n.type),
			// a Property a standard vocabulary declares but the type's data never uses (inData=false) is drawn ghosted.
			faint: schema === "property" && n.properties?.inData === false,
		}),
});

/** The types whose mark differs from the capability default: the merged ontology's schema types. */
const PRESENTERS: ReadonlyMap<string, NodePresenter> = new Map([
	[CLASS_LABEL, schemaPresenter("class")],
	[PROPERTY_LABEL, schemaPresenter("property")],
]);

/** The presenter for a @type: the one the table lists, else the capability-driven default. */
export function presenterForType(type: string): NodePresenter {
	const listed = PRESENTERS.get(type);
	return listed === undefined ? CAPABILITY_PRESENTER : listed;
}
