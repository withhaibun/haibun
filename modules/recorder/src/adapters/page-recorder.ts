/** A page's interactions captured by a script injected into it, and its main frame's navigations. */
import type { Page } from "playwright";
import type { TInteraction } from "../domains/interaction.js";
import type { TPageRecorder } from "../ports.js";

/** The function of the page its script passes each interaction to. */
const CAPTURE = "__haibunRecorderCapture";

/**
 * The script that runs inside the browser page to capture interactions. A page runs it as it loads, and the open page runs it as its
 * recording starts. It doesn't send the value of a field a person enters a password in, whether the page shows the value or not: a field
 * that took a password when a person last did something on the page stays one where the page turns it into a text field, or puts a text field of its
 * name or id in its place. A field's value goes before the key that ends its entry, since a browser reports the change after the key. A checkbox
 * and a radio button are recorded by the click a browser reports for a press, a key and a label alike.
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

  const secrets = new WeakSet();
  const sent = new WeakMap();
  const secretNames = new Set();
  const namesOf = (el) => [el.name, el.id].filter(Boolean);
  const noteSecrets = () => document.querySelectorAll('input[type="password"]').forEach((el) => {
    secrets.add(el);
    namesOf(el).forEach((name) => secretNames.add(name));
  });
  const isField = (el) => (el instanceof HTMLInputElement && el.type !== 'checkbox' && el.type !== 'radio') || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;

  const sendValue = (el) => {
    if (sent.get(el) === el.value) return;
    sent.set(el, el.value);
    const labelEl = el.id ? document.querySelector(\`label[for="\${el.id}"]\`) : null;
    const secret = secrets.has(el) || namesOf(el).some((name) => secretNames.has(name)) || el.type === 'password' || /password|one-time-code/.test(el.getAttribute('autocomplete') || '');
    
    window.${CAPTURE}?.({
      ...(secret ? { type: 'secret input' } : { type: 'input', value: el.value }),
      name: el.name || undefined,
      placeholder: el.getAttribute('placeholder') || undefined,
      label: labelEl?.textContent?.trim(),
      ariaLabel: el.getAttribute('aria-label') || undefined,
      id: el.id || undefined,
    });
  };

  noteSecrets();
  document.addEventListener('focusin', (e) => {
    noteSecrets();
    if (isField(e.target)) sent.set(e.target, e.target.value);
  }, true);

  document.addEventListener('click', (e) => {
    noteSecrets();
    const el = e.target;
    if (!el || !(el instanceof HTMLElement)) return;
    
    window.${CAPTURE}?.({
      type: 'click',
      ...getElementInfo(el),
    });
  }, true);

  document.addEventListener('change', (e) => {
    if (isField(e.target)) sendValue(e.target);
  }, true);

  document.addEventListener('keydown', (e) => {
    noteSecrets();
    if ((e.key === 'Enter' || e.key === 'Tab') && isField(e.target)) sendValue(e.target);
    if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') {
      window.${CAPTURE}?.({
        type: 'keypress',
        key: e.key,
      });
    }
  }, true);
})();
`;

type TReceiver = {
	/** The recording in progress, or none. */
	current: ((interaction: TInteraction) => void) | undefined;
	/** Whether the page has the capture function, and whether it has the script. */
	exposed: boolean;
	scripted: boolean;
};
/** Where each page passes its interactions. Playwright exposes a function to a page once and keeps it there, so a page's later recording
 *  takes the place of its earlier one, and a start after a failed one goes on from what the page has. */
const receivers = new WeakMap<Page, TReceiver>();

/** Returns the receiver of `page`, which has the capture function and the script from its first recording. */
async function receiverOf(page: Page): Promise<TReceiver> {
	const receiver = receivers.get(page) ?? { current: undefined, exposed: false, scripted: false };
	receivers.set(page, receiver);
	if (!receiver.exposed) {
		await page.exposeFunction(CAPTURE, (interaction: TInteraction) => receiver.current?.(interaction));
		page.on("framenavigated", (frame) => {
			if (frame === page.mainFrame()) receiver.current?.({ type: "navigation", url: frame.url() });
		});
		receiver.exposed = true;
	}
	if (!receiver.scripted) {
		await page.addInitScript(CAPTURE_SCRIPT);
		await page.evaluate(CAPTURE_SCRIPT);
		receiver.scripted = true;
	}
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
