/** Saves a file a view offers, for a view's save control, and opens one a browser shows in a tab of its own, or the
 *  source of a declaration. */
import { MEDIA_TYPE } from "@haibun/core/lib/domains/media-types.js";
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { refusalError } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { SentFileSchema, fileDataBlob } from "@haibun/core/lib/domains/media-object.js";
import { reads } from "../domains/links.js";
import { followCall } from "./read-controller.js";
import { fileCallOf, type TFileCall } from "./catalog-controller.js";
import { isServedSource, type TSourceLink } from "@haibun/core/lib/domains/source-link.js";
import { requestPaneFrom } from "./pane-controller.js";
import { sourcePane } from "../derivations/pane-kinds.js";

/** Saves `content` as a file named `name`, typed as bytes, so the browser saves it rather than opening it. */
export function saveFile(content: BlobPart, name: string): void {
	const anchor = document.createElement("a");
	anchor.href = URL.createObjectURL(new Blob([content], { type: MEDIA_TYPE.bytes }));
	anchor.download = name;
	anchor.click();
	URL.revokeObjectURL(anchor.href);
}

/** Opens `content` in a tab of its own at `fragment`, without a reference to this page (noopener), so the browser makes the
 *  tab apart from this page's process. Where a DevTools client drives the browser, as a test does, Chromium aborts the
 *  IndexedDB transactions a page has in flight while it makes a tab in the page's process. A browser opens a tab only
 *  shortly after a click, which `navigator.userActivation` states, so a later call is refused. */
export function showFile(content: Blob, name: string, fragment: string | undefined): void {
	if (!navigator.userActivation.isActive) throw new Error(`the browser opens a tab for ${name} only shortly after a click, and reading the file took longer; follow it again`);
	window.open(`${URL.createObjectURL(content)}${fragment === undefined ? "" : `#${fragment}`}`, "_blank", "noopener");
}

/** Opens the file and line of a declaration as a link of `sourceRef` opens it: in a pane beside the one that holds `from` where the instance
 *  serves the file, and in a tab of its own, without a reference to this page (noopener), under another address. */
export function openDeclaration(from: Element | Event, source: TSourceLink): void {
	if (isServedSource(source)) return requestPaneFrom(from, sourcePane(source), false);
	window.open(source.href, "_blank", "noopener");
}

/** The issue of a record whose type declares no call that reads its bytes. */
export const NO_CONTENT_CALL = "no-content-call";

/** Reads the bytes a record's declared file call provides. Throws the read's failure. */
export async function readFile(call: TFileCall): Promise<Blob> {
	const { file } = await followCall(reads(call.method, call.params), call.summary, SentFileSchema);
	return fileDataBlob(file);
}

/** Reads the bytes the record `label` `id` carries, through the content call its type declares, under the reader's authority. */
export async function readRecordFile(label: string, id: string): Promise<Blob> {
	const call = fileCallOf(label, id);
	if (call === undefined) throw refusalError(fieldRefusal(LinkRelations.CONTENT.rel, NO_CONTENT_CALL), `${label} declares no call that reads its bytes`);
	return await readFile(call);
}
