/** The entry of the page the file drop's browser test serves: a view that takes drops, which states the names of the files it keeps. */
import { LitElement, html } from "lit";
import { FileDropController } from "../page/controllers/file-drop-controller.js";

class FileDropTestView extends LitElement {
	#kept: string[] = [];
	protected readonly fileDrop = new FileDropController(this, {
		accepts: () => true,
		take: async (files) => {
			this.#kept = await Promise.all(files.map(async (file) => `${file.name}: ${await file.text()}`));
			this.requestUpdate();
		},
		target: "keep them",
	});
	override render() {
		return html`<div style="width: 300px; height: 200px"><p>${this.#kept.join(", ")}</p></div>`;
	}
}
customElements.define("file-drop-test-view", FileDropTestView);
