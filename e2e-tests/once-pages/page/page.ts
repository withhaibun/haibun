/** The page of once-pages: a button that loads the view's chunk on its first press and draws the view. */
import { OPEN_VIEW } from "./labels.ts";

const button = document.createElement("button");
button.textContent = OPEN_VIEW;
button.addEventListener("click", () => {
	void import("./view.ts").then(({ drawView }) => drawView(document.body));
});
document.body.append(button);
