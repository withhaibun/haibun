/** A page's interactions captured by a script injected into it, and its main frame's navigations. */
import type { Page } from "playwright";
import type { TInteraction } from "../domains/interaction.js";
import type { TPageRecorder } from "../ports.js";

/** The function of the page its script passes each interaction to. */
const CAPTURE = "__haibunRecorderCapture";

/**
 * The script that runs inside the browser page to capture interactions. A page runs it as it loads, and the open page runs it as its
 * recording starts. It doesn't send the value of a field a person enters a password in, whether the page shows the value or not.
 */
const CAPTURE_SCRIPT = `
(() => {
  if (window.__haibunRecorderInstalled) return;
  window.__haibunRecorderInstalled = true;

  const getElementInfo = (el) => {
    const labelEl = el.id ? document.querySelector(\`label[for="\${el.id}"]\`) : null;
    return {
      tagName: el.tagName,
      text: el.innerText?.slice(0, 100)?.trim(),
      ariaLabel: el.getAttribute('aria-label'),
      role: el.getAttribute('role'),
      name: el.getAttribute('name'),
      id: el.id || undefined,
      href: el.getAttribute('href'),
      placeholder: el.getAttribute('placeholder'),
      label: labelEl?.textContent?.trim(),
    };
  };

  document.addEventListener('click', (e) => {
    const el = e.target;
    if (!el || !(el instanceof HTMLElement)) return;
    
    window.${CAPTURE}?.({
      type: 'click',
      ...getElementInfo(el),
    });
  }, true);

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLTextAreaElement) && !(el instanceof HTMLSelectElement)) return;
    
    const labelEl = el.id ? document.querySelector(\`label[for="\${el.id}"]\`) : null;
    const secret = el.type === 'password' || /password|one-time-code/.test(el.getAttribute('autocomplete') || '');
    
    window.${CAPTURE}?.({
      ...(secret ? { type: 'secret input' } : { type: 'input', value: el.value }),
      name: el.name || undefined,
      placeholder: el.getAttribute('placeholder') || undefined,
      label: labelEl?.textContent?.trim(),
      ariaLabel: el.getAttribute('aria-label') || undefined,
      id: el.id || undefined,
    });
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') {
      window.${CAPTURE}?.({
        type: 'keypress',
        key: e.key,
      });
    }
  }, true);
})();
`;

type TReceiver = (interaction: TInteraction) => void;
/** Where each page that ran the script passes its interactions: the recording in progress, or none. Playwright exposes a function to a page
 *  once and keeps it there, so a page's later recording takes the place of its earlier one. */
const receivers = new WeakMap<Page, { current: TReceiver | undefined }>();

/** Returns the receiver of `page`, which exposes the capture function and runs the script the first time. */
async function receiverOf(page: Page): Promise<{ current: TReceiver | undefined }> {
	const held = receivers.get(page);
	if (held !== undefined) return held;
	const receiver: { current: TReceiver | undefined } = { current: undefined };
	receivers.set(page, receiver);
	await page.exposeFunction(CAPTURE, (interaction: TInteraction) => receiver.current?.(interaction));
	page.on("framenavigated", (frame) => {
		if (frame === page.mainFrame()) receiver.current?.({ type: "navigation", url: frame.url() });
	});
	await page.addInitScript(CAPTURE_SCRIPT);
	await page.evaluate(CAPTURE_SCRIPT);
	return receiver;
}

/** Passes the interactions with a page and the navigations of its main frame to one recording at a time. */
export const pageRecorder: TPageRecorder = {
	async instrument(page, onInteraction) {
		const receiver = await receiverOf(page);
		receiver.current = onInteraction;
		return () => {
			if (receiver.current === onInteraction) receiver.current = undefined;
		};
	},
};
