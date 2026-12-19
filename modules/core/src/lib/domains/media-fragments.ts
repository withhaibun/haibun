/**
 * Media fragments: the fragment of a document's or media's address that locates a part of it, as a Web Annotation
 * FragmentSelector holds it. A PDF's page (RFC 8118), a span of audio or video and a region of an image (Media Fragments), and an
 * element of an HTML or markdown document by its id (RFC 3236), such as a heading's anchor.
 */
import * as z from "zod";
import { locateQuoteOffsets } from "./quote-anchor.js";
import { MEDIA_TYPE, isImageFormat } from "./media-types.js";

/** The specifications a FragmentSelector's value conforms to, as the Web Annotation model names them: RFC 8118 for a PDF's
 *  page, Media Fragments for a span of audio or video and a region of an image, and RFC 3236 for an element of a document by its id. */
export const FRAGMENT_SPEC = { pdf: "http://tools.ietf.org/rfc/rfc8118", media: "http://www.w3.org/TR/media-frags/", html: "http://tools.ietf.org/rfc/rfc3236" } as const;

/** A part of a document or media located by a fragment of its address (a Web Annotation FragmentSelector's fields): its
 *  value, as `page=2`, `t=30,60` or `xywh=0,0,100,100`, and the specification that defines it. */
export const FragmentSchema = z.object({
	conformsTo: z.enum([FRAGMENT_SPEC.pdf, FRAGMENT_SPEC.media, FRAGMENT_SPEC.html]).describe("The specification to which the value conforms."),
	value: z.string().describe("The fragment, as `page=2`, `t=30,60`, `xywh=0,0,100,100` or `id=a-heading`."),
});
export type TFragment = z.infer<typeof FragmentSchema>;

/** Whether a part is a fragment of media, where the other kind of part quotes a passage. */
export const isFragment = (part: object): part is TFragment => "conformsTo" in part;

/** The key of a fragment that names an element of a document by its id. */
const ELEMENT_KEY = "id";

/**
 * The fragments a part of a record's media is named by: each key, the specification its value conforms to, the form of
 * its value, and the media types it is read for, as `page=2` of a PDF, `t=30,60` of audio or video, `xywh=0,0,100,100` of
 * an image, and `id=a-heading` of an HTML or markdown document.
 */
export const MEDIA_FRAGMENTS = [
	{ key: "page", conformsTo: FRAGMENT_SPEC.pdf, form: /^[1-9]\d*$/, of: "a PDF", reads: (mediaType: string) => mediaType === MEDIA_TYPE.pdf },
	{
		key: "t",
		conformsTo: FRAGMENT_SPEC.media,
		form: /^(npt:)?(\d+(\.\d+)?(,\d+(\.\d+)?)?|,\d+(\.\d+)?)$/,
		of: "audio or video",
		reads: (mediaType: string) => /^(audio|video)\//.test(mediaType),
	},
	{ key: "xywh", conformsTo: FRAGMENT_SPEC.media, form: /^(pixel:|percent:)?\d+,\d+,\d+,\d+$/, of: "an image", reads: isImageFormat },
	{
		key: ELEMENT_KEY,
		conformsTo: FRAGMENT_SPEC.html,
		form: /^[^\s#]+$/,
		of: "an HTML or markdown document",
		reads: (mediaType: string) => mediaType === MEDIA_TYPE.html || mediaType === MEDIA_TYPE.markdown,
	},
] as const;

/** The fragment that names the element of a document whose id is `id`, as a heading's anchor. */
export const elementFragment = (id: string): TFragment => ({ conformsTo: FRAGMENT_SPEC.html, value: `${ELEMENT_KEY}=${id}` });

/** The id of the element a fragment names, where it names an element of a document. */
export const elementIdOf = (fragment: TFragment): string | undefined => (fragment.conformsTo === FRAGMENT_SPEC.html ? fragment.value.slice(ELEMENT_KEY.length + 1) : undefined);

/** The kind of fragment a fragment is, by the key with which it is written. Throws for a key RFC 8118 and Media Fragments don't define,
 *  so a malformed fragment isn't read as one of another media. */
/** The refusal of a fragment whose value starts with none of the keys the media fragments define, which lists them. */
export const fragmentKeyRefusal = (value: string): string =>
	`the fragment ${value} doesn't start with one of the keys ${MEDIA_FRAGMENTS.map(({ key }) => key).join(", ")}, which RFC 8118 and Media Fragments define`;

const specOf = (fragment: TFragment) => {
	const spec = MEDIA_FRAGMENTS.find(({ key }) => fragment.value.startsWith(`${key}=`));
	if (spec === undefined) throw new Error(fragmentKeyRefusal(fragment.value));
	return spec;
};

/** Whether a fragment is read for a media type, as a PDF's page is for a PDF. */
export const fragmentReads = (fragment: TFragment, mediaType: string): boolean => specOf(fragment).reads(mediaType);

/** The refusal for a fragment read for a media type its kind of media doesn't cover, naming the kind it is a fragment of. */
export const fragmentOfOtherMediaRefusal = (value: string, of: string, mediaType: string): string => `"${value}" is a fragment of ${of}, and the file is ${mediaType}`;
/** A fragment read for a media type; a fragment of another kind of media fails, so a reader isn't shown the whole file as
 *  though it were the part. */
export function assertFragmentReads(fragment: TFragment, mediaType: string): void {
	if (!fragmentReads(fragment, mediaType)) throw new Error(fragmentOfOtherMediaRefusal(fragment.value, specOf(fragment).of, mediaType));
}

/** The mark extraction writes into a document's text where each page begins, in the form the extractor takes, its page's
 *  number in place of `{page_num}`. An HTML comment, so the text reads and renders as it would without it. */
export const PAGE_MARKER_FORMAT = "\n\n<!-- page {page_num} -->\n\n";
const PAGE_MARKER = /<!-- page (\d+) -->/g;

/** The fragment that names a page of a PDF. */
export const pdfPage = (page: number): TFragment => ({ conformsTo: FRAGMENT_SPEC.pdf, value: `page=${page}` });

/** The page of a document a passage is on, as its text marks each page's beginning: the page the last mark before the
 *  passage begins. Undefined where the text doesn't hold the passage, or doesn't mark its pages. */
export function pageOfPassage(text: string, quote: { exact: string; prefix?: string; suffix?: string }): number | undefined {
	const at = locateQuoteOffsets(text, quote.exact, quote.prefix, quote.suffix);
	if (!at) return undefined;
	const marks = [...text.slice(0, at.start).matchAll(PAGE_MARKER)];
	const last = marks[marks.length - 1];
	return last ? Number(last[1]) : undefined;
}
