/** The entry of the page the segmented group's browser test serves: a component whose styles are the base sheet alone draws a choice of two. */
import { LitElement } from "lit";
import { segmentedGroup } from "../page/components/segmented-group.js";
import { installShuTokens, shuBaseStyles } from "../page/components/styles.js";

class ChoiceOfTwo extends LitElement {
	static override styles = [shuBaseStyles];
	override render() {
		return segmentedGroup(
			"Size",
			[
				{ value: "small", label: "Small" },
				{ value: "large", label: "Large" },
			],
			"large",
			() => undefined,
		);
	}
}
installShuTokens();
customElements.define("choice-of-two", ChoiceOfTwo);
document.body.append(document.createElement("choice-of-two"));
