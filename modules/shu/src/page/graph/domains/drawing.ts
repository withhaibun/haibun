/**
 * What a browser gives a graph view to draw with.
 *
 * The scene's renderer draws with a WebGL2 context, which is the only context its renderer's library uses. Where the browser hands
 * none, the view has the graph's records and no way to show them, so it states what the browser lacks in place of the counts of a
 * drawing. The reading itself is the page's (`page/graph/adapters/drawing-adapter.ts`).
 */

/** What the browser lacks where it hands the graph's renderer no context, as the view's status line states it. */
export const LACKS_WEBGL2 = "no WebGL2 adapter";

/** Whether this browser hands the graph's renderer the adapter it draws with, or what it doesn't hand it. */
export type TDrawing = { draws: true } | { draws: false; lacks: typeof LACKS_WEBGL2 };
