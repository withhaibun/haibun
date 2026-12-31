/** The routes the polymorphic integration test's server serves: the page's entry, and the view's bundle that entry loads,
 *  both below `/assets/page/` as the service serves them, so the bundle reads the label font beside it over the same route
 *  the service serves fonts under. A page of a site that holds records reads their sample at `sample`, whose query states the read's parameters. */
export const POLYMORPHIC_ROUTE = { entry: "/assets/page/page.js", bundle: "/assets/page/bundle.js", sample: "/sample" } as const;
/** Where the page keeps the methods it called of its site, in order, for a test that reads which calls the page made. */
export const DISPATCHED_KEY = "dispatched";
/** The scope an embedded graph on the page keeps its settings under, which the page's box provides. */
export const EMBEDDED_SCOPE = "embedded";

/** The Files whose bytes the page's site returns, by id: a blank picture, and a sound of a fifth of a second. */
export const SERVED_FILE = { picture: "cat.png", sound: "miaow.pcm" } as const;

/** The type of the page's catalog whose records offer an edit, which the page's authority doesn't hold the action of. */
export const LOCKED_TASK = "Errand";
