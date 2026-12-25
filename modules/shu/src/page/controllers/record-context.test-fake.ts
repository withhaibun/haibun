/** A host that shows a record to the controls inside it, as a record's view does, for a test of a control that reads the record it is in. */
import { LitElement } from "lit";
import { provideRecord } from "./record-context.js";

export class RecordHost extends LitElement {
	readonly record = provideRecord(this);
	protected override createRenderRoot(): HTMLElement {
		return this;
	}
}
customElements.define("test-record-host", RecordHost);
