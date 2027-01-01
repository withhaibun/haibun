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
import { recordsDocument } from "@haibun/core/lib/records/derivations/record-document.js";
import { contextDocumentAddress, HAIBUN_NS, haibunNsForHost } from "@haibun/core/lib/domains/resources.js";
import { statedRecords } from "@haibun/core/lib/domains/hypermedia.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { catalog, refContext } from "../controllers/catalog-controller.js";
import { followCall, readOutcome } from "../controllers/read-controller.js";
import { pageAddress, pageOrigin } from "../controllers/route-controller.js";
import { isOffline } from "../controllers/hydration-controller.js";
import { recordNodesOf, recordOf, type TShownRecords } from "../controllers/record-controller.js";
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

/** Returns the JSON-LD document of the records a view shows, as its copy states them: with the address of the context that states each term, in the form an import reads, and how many of the view's
 *  records it holds. Null where the view holds none. */
export function recordsCopy(shown: TShownRecords): TCopied | null {
	const records = recordNodesOf(shown);
	if (records.length === 0) return null;
	const context = contextDocumentAddress(isOffline() ? HAIBUN_NS : haibunNsForHost(pageOrigin()));
	return {
		text: JSON.stringify(
			recordsDocument((label) => catalog().type(label)?.asNode, context, records),
			null,
			2,
		),
		of: statedRecords(shown.of, records.length),
	};
}

/** Returns the copy of the record `record`, whose view states it as `shown`. */
export async function recordCopy({ label, id }: TRecordName, shown: Readonly<Record<string, unknown>>): Promise<TCopied> {
	const alternate = await alternateText(shown._links);
	const type = catalog().type(label);
	const fields = Object.keys(type?.properties ?? {}).flatMap((field) => {
		const value = shown[field];
		return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
			? [{ field, value: String(value), markdown: type?.mediaOf(field) === MEDIA_TYPE.markdown }]
			: [];
	});
	const path = type?.locatingField === undefined ? undefined : shown[type.locatingField];
	const address = wholeAddress(paneHref({ paneType: "entity", persistedAs: label, id }));
	const hrefOf = (ref: Parameters<typeof refHref>[0]): string | undefined => {
		const href = refHref(ref);
		return href === undefined ? undefined : wholeAddress(href);
	};
	return recordCopied(
		{ name: recordOf(shown, label).statedTitle(), address, fields, ...(alternate === undefined ? {} : { alternate }) },
		refContext,
		hrefOf,
		copiedLinkMarkup,
		typeof path === "string" ? { path } : undefined,
	);
}
