/**
 * The copy of a view that shows one record, which every column's copy action takes: the record's name, the address that opens its view,
 * and its fields, each markdown field rendered from the mdld render tree with its links to the addresses that open what they name, as
 * markdown and as HTML (`recordCopied`). A view loads it at a press of copy, so the renderer stays out of the page until then.
 */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import type { TRecordName } from "@haibun/core/lib/records/domains/unit.js";
import { fieldMediaOf, getRels, locatingFieldOf, refContext } from "../controllers/catalog-controller.js";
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

/** Returns the copy of the record `record`, whose view states it as `shown`. */
export function recordCopy({ label, id }: TRecordName, shown: Readonly<Record<string, unknown>>): TCopied {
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
		{ name: instanceLabel({ ...shown, "@type": label }), address, fields },
		refContext,
		hrefOf,
		copiedLinkMarkup,
		typeof path === "string" ? { path } : undefined,
	);
}
