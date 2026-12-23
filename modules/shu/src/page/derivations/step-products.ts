/**
 * What a step's products state, split for a view that presents them by their domain: the domain (`_type`), its summary and its description,
 * the records the call is of (`_record`) and about (`_about`), the fields that hold one value, and the fields that hold a structure. The
 * fields that start with `_` are actuality's markers, which the view states through the parts above.
 */
import * as z from "zod";
import { HYPERMEDIA, TRACE_RECORD, TRACE_SEQ_PATH, VERDICT, type TVerdict } from "@haibun/core/lib/domains/protocol.js";
import { IndividualAddressSchema, type TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { productData } from "@haibun/core/lib/domains/protocol.js";

const ProductsMarkersSchema = z.looseObject({
	[HYPERMEDIA.TYPE]: z.string().optional(),
	[HYPERMEDIA.SUMMARY]: z.string().optional(),
	[HYPERMEDIA.DESCRIPTION]: z.string().optional(),
	[HYPERMEDIA.ABOUT]: IndividualAddressSchema.optional(),
	[TRACE_RECORD]: IndividualAddressSchema.optional(),
	[TRACE_SEQ_PATH]: z.array(z.number()).optional(),
	verdict: z.enum(VERDICT).optional(),
});

/** What a recorded call returns: the record of the step it ran, beside its products. */
export const RecordedCallSchema = z.looseObject({ [TRACE_RECORD]: IndividualAddressSchema });

/** A field that holds one value, as a person reads it. */
export type TProductField = { readonly name: string; readonly value: string };

export type TProductsView = {
	/** The domain the products are of, where actuality states it. */
	readonly domain: string | undefined;
	readonly summary: string | undefined;
	readonly description: string | undefined;
	/** The record of the step that returned the products. */
	readonly record: TIndividualAddress | undefined;
	readonly about: TIndividualAddress | undefined;
	/** The verdict the products state of themselves, where they state one. */
	readonly verdict: TVerdict | undefined;
	readonly fields: readonly TProductField[];
	/** The fields that hold a structure, by name. */
	readonly structures: Readonly<Record<string, unknown>>;
};

const isOneValue = (value: unknown): value is string | number | boolean => ["string", "number", "boolean"].includes(typeof value);

/** Returns the parts of `result` a view presents. A result that isn't an object is a structure named `result`. */
export function productsViewOf(result: unknown): TProductsView {
	const markers = ProductsMarkersSchema.safeParse(result);
	if (!markers.success)
		return { domain: undefined, summary: undefined, description: undefined, record: undefined, about: undefined, verdict: undefined, fields: [], structures: { result } };
	const {
		[HYPERMEDIA.TYPE]: domain,
		[HYPERMEDIA.SUMMARY]: summary,
		[HYPERMEDIA.DESCRIPTION]: description,
		[HYPERMEDIA.ABOUT]: about,
		[TRACE_RECORD]: record,
		verdict,
	} = markers.data;
	const own = Object.entries(productData(markers.data)).filter(([name]) => name !== "verdict");
	const fields = own.filter(([, value]) => isOneValue(value)).map(([name, value]) => ({ name, value: String(value) }));
	return { domain, summary, description, record, about, verdict, fields, structures: Object.fromEntries(own.filter(([, value]) => !isOneValue(value))) };
}
