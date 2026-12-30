/**
 * The affordance a step's products state, and the pane operations a batch of step ends states. A product that names a
 * view or a component opens that view, and a product that names the record it is about opens that record's pane, whose view
 * presents it. Only a step a reader sees in
 * the log opens a view: a hidden substep, at the trace level the log hides, and a view's own read of its data can return
 * a product that names a view, and a reader didn't request either. A reader's own call of a step opens its view from the
 * response (`page/controllers/affordance-dispatch.ts`).
 */
import * as z from "zod";
import {
	HYPERMEDIA,
	SUBSTEP_LEVEL,
	TRACE_SEQ_PATH,
	TracedSchema,
	type THaibunEvent,
	type THypermediaProducts,
	EVENT_KIND,
	EVENT_TYPE,
	LIFECYCLE_STAGE,
} from "@haibun/core/lib/domains/protocol.js";
import { IndividualAddressSchema, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import type { TEvent } from "../ports.js";
import { DOMAIN_VIEW_LINK, ViewLinkSchema } from "../../domains/view-link.js";

/** The key of a `{ products }` envelope's products. */
const PRODUCTS_KEY = "products";

const ProductSchema = z.looseObject({
	[HYPERMEDIA.COMPONENT]: z.string().optional(),
	[HYPERMEDIA.VIEW]: z.string().optional(),
	[HYPERMEDIA.SUMMARY]: z.string().optional(),
	[HYPERMEDIA.ABOUT]: IndividualAddressSchema.optional(),
});

type TAffordanceProductAction =
	| { kind: "none" }
	| { kind: "open-component"; view: string; component: string; label: string; products: Record<string, unknown> }
	| { kind: "follow-link"; view: string; href: string }
	| { kind: "present-about"; about: TIndividualAddress; products: Record<string, unknown> };

/** True for a non-null object or array. The parser reads the fields of each one. */
const isFields = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object";
const asRecord = (value: unknown): Record<string, unknown> | undefined => (isFields(value) ? value : undefined);

/** True where a product is an instruction to open a view: it has a string `_component` or `_view`, or the `_about` that names
 *  the record whose view presents it. A `_type` states what a
 *  record is and isn't an instruction. Reading it as one would open a column for every step that returns a record,
 *  including each read a view makes to render itself. A reader then couldn't close a column that their own view reopens. */
const hasAffordanceMarkers = (value: Record<string, unknown>): boolean =>
	typeof value[HYPERMEDIA.COMPONENT] === "string" || typeof value[HYPERMEDIA.VIEW] === "string" || isFields(value[HYPERMEDIA.ABOUT]);

/** How deep in a product's nested objects the parser looks for an affordance. */
const AFFORDANCE_DEPTH = 8;

/** Returns the first object in `value`, at most `AFFORDANCE_DEPTH` levels deep, that states an affordance. */
const findAffordanceRecord = (value: unknown, depth: number): Record<string, unknown> | undefined => {
	if (depth > AFFORDANCE_DEPTH) return undefined;
	const rec = asRecord(value);
	if (!rec) return undefined;
	if (hasAffordanceMarkers(rec)) return rec;
	for (const nested of Object.values(rec)) {
		const found = findAffordanceRecord(nested, depth + 1);
		if (found) return found;
	}
	return undefined;
};

/** The refusal of an affordance product that states `stated`, one of its component and its pane, without the other. */
export const affordanceAloneRefusal = (stated: string): string =>
	`an affordance product states both ${HYPERMEDIA.COMPONENT} and ${HYPERMEDIA.VIEW}, and this one states ${stated} alone`;

/** Parses a product, or a `{ products }` envelope, into its affordance action: `present-about`, `open-component`, `follow-link` or `none`.
 *  Throws on a product that names its component or its pane without the other. */
export function parseAffordanceProduct(product: unknown): TAffordanceProductAction {
	const enveloped = asRecord(product)?.[PRODUCTS_KEY];
	const candidate = findAffordanceRecord(enveloped, 0) ?? findAffordanceRecord(product, 0);
	if (!candidate) return { kind: "none" };
	const { [HYPERMEDIA.COMPONENT]: component, [HYPERMEDIA.VIEW]: view, [HYPERMEDIA.SUMMARY]: summary, [HYPERMEDIA.ABOUT]: about } = ProductSchema.parse(candidate);
	if (about !== undefined) return { kind: "present-about", about, products: candidate };
	// A view's link names its view without a component: the page opens the view by following the link.
	if (candidate[HYPERMEDIA.TYPE] === DOMAIN_VIEW_LINK && view !== undefined) return { kind: "follow-link", view, href: ViewLinkSchema.parse(candidate).href };
	if (component === undefined || view === undefined) throw new Error(affordanceAloneRefusal(component === undefined ? HYPERMEDIA.VIEW : HYPERMEDIA.COMPONENT));
	return { kind: "open-component", view, component, label: summary ?? component, products: candidate };
}

/** The pane operation of a step end: a component to open with the step's products, or the address of a view to follow. */
type TPaneOp = { tag: string; label: string; data: Record<string, unknown> } | TShownLinks;
/** The address a page follows for a view, the latest a batch states of it, and the address each step of the batch returned for the view, by the path of the step's record, which
 *  the call that returned it offers. */
export type TShownLinks = { href: string; offered: readonly { path: number[]; href: string }[] };

/** Returns the pane operation of each step end in `events` that a reader sees, by pane: the latest operation for each
 *  pane, in the order each pane first appears. A pane shows one address, so the latest address of a view is the one to follow, and each step's own address stays with it. The event stream sends only what happens after a page connects, so each
 *  event is live, and a view a reader closed opens again only where actuality returns it again. */
export function paneOpsFor(events: TEvent[]): Map<string, TPaneOp> {
	const ops = new Map<string, TPaneOp>();
	for (const event of events) {
		const e = event as THaibunEvent & { products?: THypermediaProducts };
		if (e.kind !== EVENT_KIND.lifecycle || e.type !== EVENT_TYPE.step || e.stage !== LIFECYCLE_STAGE.end || e.status !== "completed" || !e.products) continue;
		if (e.level === SUBSTEP_LEVEL) continue;
		const action = parseAffordanceProduct(e.products);
		if (action.kind === "open-component") ops.set(action.component, { tag: action.component, label: action.label, data: action.products });
		else if (action.kind === "follow-link") {
			const earlier = ops.get(action.view);
			const path = TracedSchema.safeParse(e.products).data?.[TRACE_SEQ_PATH];
			ops.set(action.view, {
				href: action.href,
				offered: [...(earlier !== undefined && "offered" in earlier ? earlier.offered : []), ...(path === undefined ? [] : [{ path, href: action.href }])],
			});
		}
	}
	return ops;
}
