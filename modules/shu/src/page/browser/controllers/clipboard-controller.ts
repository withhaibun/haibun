/** Copies text to the page's clipboard, for a view's copy control. */
import { pageClipboard } from "../root.js";
import type { TCopied } from "../../ports.js";

/** Copies `text` to the page's clipboard, and returns whether the clipboard holds it. */
export const copyText = (text: string): Promise<boolean> => pageClipboard().copy({ text });

/** Copies a copy's text and its HTML to the page's clipboard, and returns whether the clipboard holds them. */
export const copyContent = (copied: TCopied): Promise<boolean> => pageClipboard().copy(copied);
