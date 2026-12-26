/**
 * A recording of a page's interactions as a feature file: each interaction becomes the lines that reproduce it, logged and
 * appended to the file in the order the page made them. A navigation to the address the page is at, or to an `about:` page,
 * isn't recorded.
 */
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import type { TInteraction } from "../domains/interaction.js";
import { interactionLines } from "../derivations/interaction-step.js";
import type { TRecordedBrowser, TRecordingPorts } from "../ports.js";

/** The prefix of an address the browser shows without a page. */
const BLANK_SCHEME = "about:";

/** What a recording captured once its file holds every append: how many interactions, and each line its file didn't take with why. */
export type TRecorded = { captured: number; unwritten: string[] };
/** A recording in progress: it captures the page of each browser it instruments, and stops capturing, then ends once its file has taken or refused each line. */
export type TRecording = { instrument(browser: TRecordedBrowser): Promise<void>; stop(): Promise<TRecorded> };

/** Starts a recording to the feature file at `path`, titled `title`. Throws where the file isn't created. */
export async function startRecording(ports: TRecordingPorts, path: string, title: string): Promise<TRecording> {
	const { pages, file, log } = ports;
	await file.start(path, title);
	log.info(`RecorderStepper: Recording to ${path}`);
	let captured = 0;
	const unwritten: string[] = [];
	let appended = Promise.resolve();
	const captures: (() => void)[] = [];
	let lastUrl: string | undefined;
	const record = (interaction: TInteraction): void => {
		if (interaction.type === "navigation") {
			if (interaction.url === lastUrl || interaction.url.startsWith(BLANK_SCHEME)) return;
			lastUrl = interaction.url;
		}
		const lines = interactionLines(interaction);
		captured++;
		log.info(`[RECORDED] ${lines.join("; ")}`);
		appended = appended.then(() => file.append(path, lines).catch((e: unknown) => void unwritten.push(`${lines.join("; ")}: ${errorDetail(e)}`)));
	};
	return {
		async instrument(browser) {
			captures.push(await browser.listenToPage(pages.instrument, record));
			log.info("RecorderStepper: Page instrumented for recording");
		},
		async stop() {
			for (const end of captures) end();
			await appended;
			return { captured, unwritten };
		},
	};
}
