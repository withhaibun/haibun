/**
 * The browser a feature drives, as its options state it: a running browser to connect to in place of a launch, and an
 * extension to load into the browser actuality launches. Each is set before a step opens a page.
 */
import { actionNotOK, actionOKWithProducts } from "@haibun/core/lib/domains/util.js";
import type { TActionResult } from "@haibun/core/lib/domains/protocol.js";
import * as z from "zod";
import { extensionIdOf } from "../derivations/extension.js";
import { WHOLE_CHROMIUM } from "../domains/web-playwright.js";
import type { TBrowserOptions, TFiles } from "../ports.js";

/** The profile Playwright makes for the browser and removes when it closes, where a persistent directory isn't named. */
const TEMPORARY_PROFILE = "";
/** The scheme of the address of a page of a browser extension. */
export const EXTENSION_SCHEME = "chrome-extension:";

/** What a manifest declares of an extension: the key that pins its id, its worker, and its side panel. */
const ManifestSchema = z.object({ key: z.string().optional(), background: z.object({ service_worker: z.string().optional() }).optional(), side_panel: z.unknown().optional() });

/** An extension loaded into the browser actuality launches: its id, the origin of its pages, and whether it declares a worker and a side panel. */
export type TLoadedExtension = { id: string; origin: string; worker: boolean; sidePanel: boolean };

/** The options a connected browser ignores, each set or unset: each configures a browser actuality launches. */
type TLaunchOnly = { CAPTURE_VIDEO: boolean; TWIN: boolean; PERSISTENT_DIRECTORY: boolean };

/** The refusal for launch-only options set on a browser actuality that connects to a running browser, named by the options. */
export const launchOnlyWithConnectRefusal = (options: string): string =>
	`${options} can't be used with a browser actuality connects to, because each applies only to a browser actuality launches. Unset them, or launch the browser`;

/** The refusal for an extension whose manifest has no key, which pins the id the extension loads under. */
export const manifestWithoutKeyRefusal = (directory: string): string =>
	`the manifest of the extension at ${directory} has no "key", so the extension's id can't be worked out before it loads. Add a key to the manifest`;

/** The options that drive a running browser from the next page: the one at a CDP endpoint, or the one attached through the
 *  relay, reached through the transport it makes. */
export function connecting(options: TBrowserOptions, cdp: NonNullable<TBrowserOptions["cdp"]>, launchOnly: TLaunchOnly): { options: TBrowserOptions } | { refusal: string } {
	const set = Object.entries(launchOnly)
		.filter(([, on]) => on)
		.map(([name]) => name);
	if (set.length > 0) return { refusal: launchOnlyWithConnectRefusal(set.join(", ")) };
	return { options: { ...options, cdp } };
}

/**
 * The options that load the unpacked extension at `where` into the browser actuality launches. An extension loads only
 * into a browser with a profile of its own, the one `PERSISTENT_DIRECTORY` names or else a temporary one, and only into
 * Chromium's full browser. Its id is the one its manifest's pinned key derives, so a step can open its pages.
 */
export function loadingExtension(files: TFiles, options: TBrowserOptions, where: string): { options: TBrowserOptions; loaded: TLoadedExtension } | { refusal: string } {
	if (options.cdp !== undefined)
		return { refusal: "an extension can be loaded only into a browser actuality launches, and this feature connects to a browser that is already running" };
	const directory = files.resolve(where);
	const manifest = files.manifest(directory);
	if (manifest === undefined) return { refusal: `${directory} isn't an extension's directory because it has no manifest.json` };
	const { key, background, side_panel } = ManifestSchema.parse(manifest);
	if (key === undefined) return { refusal: manifestWithoutKeyRefusal(directory) };
	const id = extensionIdOf(key);
	const launchOptions = {
		...options.launchOptions,
		// The headless shell loads no extension.
		channel: WHOLE_CHROMIUM,
		args: [...options.launchOptions.args, `--disable-extensions-except=${directory}`, `--load-extension=${directory}`],
	};
	const persistentDirectory = options.persistentDirectory === undefined ? TEMPORARY_PROFILE : options.persistentDirectory;
	return {
		options: { ...options, persistentDirectory, launchOptions },
		loaded: { id, origin: `${EXTENSION_SCHEME}//${id}`, worker: background?.service_worker !== undefined, sidePanel: side_panel !== undefined },
	};
}

/** The result of a step that loads an extension: its id and origin, or its refusal. */
export const loadedResult = (loading: ReturnType<typeof loadingExtension>): TActionResult =>
	"refusal" in loading ? actionNotOK(loading.refusal) : actionOKWithProducts({ id: loading.loaded.id, origin: loading.loaded.origin });
