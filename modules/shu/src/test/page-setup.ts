/** Provides each test file that runs in a window with what jsdom lacks of one. A test project names this file in its `setupFiles`. */
if (typeof window !== "undefined") (await import("./jsdom-layout.js")).provideLayout();
