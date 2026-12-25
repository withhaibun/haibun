/**
 * The copy of a view that shows one record, which every column's copy action takes: the record's name, the address that opens its view,
 * and its fields, each markdown field rendered from the mdld render tree with its links to the addresses that open what they name, as
 * markdown and as HTML (`recordCopied`). A record whose links state an `alternate` is copied with its text in that format too, as a step's record is with its proof in
 * N3. A view loads it at a press of copy, so the renderer stays out of the page until then.
 */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { CallLinksSchema, RECORD_REL } from "@haibun/core/lib/domains/call-links.js";
import { MODIFIER } from "@haibun/core/lib/domains/modifiers.js";
import { FramedIndividualSchema } from "@haibun/core/lib/records/domains/individual-with-edges.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { fieldMediaOf, getRels, locatingFieldOf, refContext } from "../controllers/catalog-controller.js";
import { followCall, readOutcome } from "../controllers/read-controller.js";
import { pageAddress } from "../controllers/route-controller.js";
import { instanceLabel } from "../controllers/record-controller.js";
import { copiedLinkMarkup, refHref } from "./ref-navigation.js";
import { paneHref } from "../derivations/pane-kinds.js";
import { recordCopied } from "../derivations/markdown-render.js";
import type { TCopied } from "../ports.js";

/** Returns `href`, an address of the page, as a whole address where the page has one, so a copy's link opens it from where it is pasted. */
const wholeAddress = (href: string): string => {
	const page = pageAddress();
	return page === undefined ? href : new URL(href, page).href;
};

/** What a read of a record returns where its call names a format: the record's text in it. */
const StatedInFormatSchema = FramedIndividualSchema.pick({ statements: true }).required();

/** Returns the text of the record whose links are `links` in the format its `alternate` link reads, or the refusal of that read, and undefined where it states no such link. */
async function alternateText(links: unknown): Promise<{ mediaType: string; text: string } | undefined> {
	const alternate = CallLinksSchema.optional().parse(links)?.[RECORD_REL.alternate];
	if (alternate === undefined) return undefined;
	const mediaType = String(alternate.params?.[MODIFIER.as.slot]);
	const read = await readOutcome(() => followCall(alternate, `the record as ${mediaType}`, StatedInFormatSchema));
	return { mediaType, text: read.ok ? read.value.statements : read.refusal.error };
}

/** Returns the copy of the record `record`, whose view states it as `shown`. */
export async function recordCopy({ label, id }: TRecordName, shown: Readonly<Record<string, unknown>>): Promise<TCopied> {
	const alternate = await alternateText(shown._links);
	const fields = Object.keys(getRels(label) ?? {}).flatMap((field) => {
		const value = shown[field];
		return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
			? [{ field, value: String(value), markdown: fieldMediaOf(label, field) === MEDIA_TYPE.markdown }]
			: [];
	});
	const located = locatingFieldOf(label);
	const path = located === undefined ? undefined : shown[located];
	const address = wholeAddress(paneHref({ paneType: "entity", persistedAs: label, id }));
	const hrefOf = (ref: Parameters<typeof refHref>[0]): string | undefined => {
		const href = refHref(ref);
		return href === undefined ? undefined : wholeAddress(href);
	};
	return recordCopied(
		{ name: instanceLabel({ ...shown, "@type": label }), address, fields, ...(alternate === undefined ? {} : { alternate }) },
		refContext,
		hrefOf,
		copiedLinkMarkup,
		typeof path === "string" ? { path } : undefined,
	);
}
