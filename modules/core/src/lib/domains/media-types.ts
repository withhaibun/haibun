/**
 * The media types actuality names (RFC 6838), in one place: what a record carries, the images a model takes, and the files
 * a browser opens as a page. A body is found by its media type, so a mistyped literal
 * writes a body a reader doesn't ask for and doesn't report the mismatch when it happens.
 */

export const MEDIA_TYPE = {
	markdown: "text/markdown",
	plain: "text/plain",
	html: "text/html",
	csv: "text/csv",
	json: "application/json",
	jsonld: "application/ld+json",
	/** An ActivityStreams document, which is JSON-LD in its compacted form (ActivityStreams 2.0). */
	activity: "application/activity+json",
	xml: "application/xml",
	/** Notation3, as the reasoner reads and writes it (W3C Team Submission, Notation3). */
	n3: "text/n3",
	turtle: "text/turtle",
	nQuads: "application/n-quads",
	nTriples: "application/n-triples",
	/** iCalendar, the events and schedules of a calendar (RFC 5545). */
	calendar: "text/calendar",
	/** vCard, the contacts of an address book (RFC 6350). */
	vcard: "text/vcard",
	/** An Internet message with its headers, as a message inside a message or a saved message is (RFC 2046 §5.2.1, RFC 5322). */
	rfc822: "message/rfc822",
	/** JavaScript, as RFC 9239 names it. */
	javascript: "text/javascript",
	eventStream: "text/event-stream",
	ndjson: "application/x-ndjson",
	mermaid: "text/x-mermaid",
	formUrlEncoded: "application/x-www-form-urlencoded",
	pdf: "application/pdf",
	zip: "application/zip",
	docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	png: "image/png",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	svg: "image/svg+xml",
	oggAudio: "audio/ogg",
	webmAudio: "audio/webm",
	mpeg: "audio/mpeg",
	wav: "audio/wav",
	/** Raw signed 16 bit samples, little endian, whose sample rate and channel count are the `rate` and `channels` parameters of the type. */
	pcm: "audio/pcm",
	webm: "video/webm",
	mp4: "video/mp4",
	/** Bytes whose type isn't stated. */
	bytes: "application/octet-stream",
} as const;

/** Whether a body of `media` is JSON data, as plain JSON or JSON-LD. */
export const isJsonMedia = (media: string): boolean => media === MEDIA_TYPE.json || media === MEDIA_TYPE.jsonld;

/** Whether a media type is an image's. */
export const isImageFormat = (encodingFormat: string): boolean => encodingFormat.startsWith("image/");

/** A media type without its parameters, as `audio/pcm` of `audio/pcm;rate=24000`. */
export const mediaEssence = (mediaType: string): string => mediaType.split(";", 1).join("").trim().toLowerCase();

/** Whether a media type is audio's. */
export const isAudioFormat = (encodingFormat: string): boolean => encodingFormat.startsWith("audio/");

/** Whether a media type is that of an image a browser draws as pixels. */
export const isRasterImage = (mediaType: string): boolean => RASTER_IMAGE_TYPES.includes(mediaEssence(mediaType));

/** The images a browser draws as pixels: an SVG image is a document that can hold a script, and isn't one of them. */
export const RASTER_IMAGE_TYPES: readonly string[] = [MEDIA_TYPE.png, MEDIA_TYPE.jpeg, MEDIA_TYPE.gif, MEDIA_TYPE.webp];

/**
 * The media types a browser shows as what they are without running a script in them: a PDF, a raster image, audio, video
 * and plain text. A page opens a file of one of these types in a tab of its own. A file of any other type, as HTML, SVG or
 * XML, which a browser runs as a document of the page's own origin, is saved instead, since its sender chose its type.
 */
const VIEWED_IN_BROWSER: readonly string[] = [
	MEDIA_TYPE.pdf,
	MEDIA_TYPE.plain,
	...RASTER_IMAGE_TYPES,
	MEDIA_TYPE.oggAudio,
	MEDIA_TYPE.webmAudio,
	MEDIA_TYPE.mpeg,
	MEDIA_TYPE.wav,
	MEDIA_TYPE.webm,
	MEDIA_TYPE.mp4,
];

/** Whether a page opens a file of a media type in a tab of its own, rather than saving it. */
export const viewedInBrowser = (mediaType: string): boolean => VIEWED_IN_BROWSER.includes(mediaType);
