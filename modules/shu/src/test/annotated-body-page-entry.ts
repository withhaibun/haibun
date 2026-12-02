/**
 * The entry of the page an annotated body integration test serves. It starts the page as a test page starts, and mounts a body
 * with a note on its text in a box whose width the test sets, as a column gives its body the width it has.
 */
import { noteAnnotation } from "@haibun/core/lib/domains/web-annotation.js";
import { setupShuTest } from "./setup.js";
import { ShuAnnotatedBody } from "../page/components/shu-annotated-body.js";

setupShuTest({ dispatch: () => ({}) });
const box = document.createElement("div");
box.style.display = "flex";
box.style.height = "400px";
const body = new ShuAnnotatedBody();
const SOURCE = { id: "b-1", digest: "now" };
Object.assign(body, {
	content: "Anyone up for hiking this weekend? The trail by the river is open again.",
	mediaType: "text/plain",
	sourceId: "e1",
	sourceLabel: "Email",
	quoted: SOURCE,
});
body.annotations = [noteAnnotation("n-1", { specificResourceId: "sr-n-1", exact: "hiking", body: "a note", source: SOURCE.id, sourceDigest: SOURCE.digest })];
box.append(body);
document.body.append(box);
