/**
 * What the browser gives the graph to draw with, as a view reads it. A view renders from a controller and doesn't take a canvas
 * context of its own, so the page's composition root reads the browser and this module hands the reading to the view.
 */
export { graphDrawing } from "../root.js";
