/**
 * A file's bytes as a page sends them, and an image a step's result names, as schema.org's ImageObject names one: where
 * actuality keeps its bytes, and their media type. A record holds the reference, and a turn reads the bytes when it sends them.
 */
import * as z from "zod";
import { base64Octets, octetText } from "./base64.js";
import { isImageFormat } from "./media-types.js";

/** A media type's form: a type and a subtype. */
const MEDIA_TYPE_FORM = "[\\w.+-]+\\/[\\w.+-]+";
/** A media type as a text states it: the type and its parameters. */
const MEDIA_TYPE_STATED = `${MEDIA_TYPE_FORM}(?:;[\\w.+-]+=[^;,]*)*`;

export const DOMAIN_IMAGE_REFERENCE = "image-reference";

export const ImageReferenceSchema = z.object({
	contentUrl: z.string().min(1).describe("Where actuality keeps the image's bytes."),
	encodingFormat: z.string().refine(isImageFormat).describe("The image's media type."),
});
export type TImageReference = z.infer<typeof ImageReferenceSchema>;

/** A reference to a file's bytes, as schema.org's MediaObject names one: where actuality keeps them, and their media type with any parameters. */
export const MediaReferenceSchema = z.object({
	contentUrl: ImageReferenceSchema.shape.contentUrl.describe("Where actuality keeps the bytes."),
	encodingFormat: z
		.string()
		.regex(new RegExp(`^${MEDIA_TYPE_STATED}$`))
		.describe("The media type of the bytes, with any parameters, such as audio/pcm;rate=24000;channels=1."),
});
export type TMediaReference = z.infer<typeof MediaReferenceSchema>;

export const DOMAIN_FILE_DATA = "file-data";

/** A `data:` URL (RFC 2397): its media type with any parameters, which a browser always states, and its bytes, in base64 or as text whose other octets are percent-encoded. A URL holds no line break, and
 *  a number sign starts its fragment, so a text encodes each. */
const FILE_DATA = new RegExp(`^data:(${MEDIA_TYPE_STATED})(?:;base64,([A-Za-z0-9+/]*=*)|,([^\\p{Cc}\\p{Cs}#%]*(?:%[0-9A-Fa-f]{2}[^\\p{Cc}\\p{Cs}#%]*)*))$`, "u");
/** How a file's data is stated, as its description and its refusal say it. */
const FILE_DATA_STATED =
	"a data: URL that states its media type, with its text, where a line break is %0A, a number sign %23 and a percent sign %25, as in data:text/markdown,First%20line%0ASecond%20line or with its bytes in base64 after ;base64,";

export const FileDataSchema = z.string().regex(FILE_DATA, `a file's data must be ${FILE_DATA_STATED}`).describe(`A file's contents as ${FILE_DATA_STATED}.`);

declare module "./domains.js" {
	interface DomainTypes {
		[DOMAIN_IMAGE_REFERENCE]: TImageReference;
		[DOMAIN_FILE_DATA]: z.output<typeof FileDataSchema>;
	}
}

/** A file as a call sends it to a page: its name, and its bytes as a data: address that states their media type. */
export const SentFileSchema = z.object({ name: z.string(), file: FileDataSchema });

/** What a record of a step states for a file's data: its media type and how many bytes it holds. A term that isn't a file's data, as the name of a variable that holds it, is stated as written. */
export const recordedFileData = (value: unknown): string => {
	const stated = String(value);
	if (!FILE_DATA.test(stated)) return stated;
	const { encodingFormat, base64 } = fileDataParts(stated);
	return `a ${encodingFormat} file of ${Math.floor((base64.length * 3) / 4 - (base64.match(/=+$/)?.[0].length ?? 0))} bytes`;
};

/** A file's bytes as a Blob of its media type, from its data: URL, as a page opens a file it was sent. */
export function fileDataBlob(data: string): Blob {
	const { encodingFormat, base64 } = fileDataParts(data);
	return new Blob([base64Octets(base64)], { type: encodingFormat });
}

/** A file's media type and its bytes in base64, from its data: URL in either form. */
export function fileDataParts(data: string): { encodingFormat: string; base64: string } {
	const [, encodingFormat, base64, text] = FILE_DATA.exec(data) ?? [];
	if (encodingFormat === undefined) throw new Error(`a file's data must be ${FILE_DATA_STATED}`);
	return { encodingFormat, base64: base64 ?? btoa(octetText(text ?? "")) };
}
