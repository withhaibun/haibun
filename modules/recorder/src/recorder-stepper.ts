/**
 * RecorderStepper - Captures browser interactions and generates .feature files
 */
import { AStepper, IHasCycles, IHasOptions, CycleWhen } from "@haibun/core/lib/astepper.js";
import { OK, TActionResult } from "@haibun/core/lib/domains/protocol.js";
import { actionNotOK, findStepper, getStepperOption, stringOrError } from "@haibun/core/lib/domains/util.js";
import type { WebPlaywright } from "@haibun/web-playwright";
import { DOMAIN_FILE_PATH } from "@haibun/core/lib/domains/domains.js";
import { startRecording, type TRecording } from "./pipelines/recording.js";
import { recordingPorts } from "./root.js";
import { requireHeld, WRITE_FILES_ACTION } from "@haibun/core/lib/domains/storage-port.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";
import { OUTSIDE_ACTION } from "@haibun/core/lib/domains/vocabularies.js";

const OUTPUT_OPTION = "OUTPUT";
const TITLE_OPTION = "TITLE";
/** The title of a recorded feature where the TITLE option doesn't state one, as the option documents. */
const RECORDED_TITLE = "Recorded Session";
const WEB_PLAYWRIGHT = "WebPlaywright";
/** The refusal of a start while a recording runs, which would take its page. */
export const RECORDING_RUNS = "a recording runs already: end it with `stop recording` before you start another";
/** The refusal of `stop recording` where no recording runs. */
export const NO_RECORDING = "no recording runs, so none stops: start one with `record interactions to` a feature file";

export class RecorderStepper extends AStepper implements IHasOptions, IHasCycles {
	description = "Record browser interactions and generate Haibun .feature files";

	options = {
		[OUTPUT_OPTION]: { desc: "Output file path for recorded .feature file", parse: stringOrError },
		[TITLE_OPTION]: { desc: "Title for the recorded feature", default: RECORDED_TITLE, parse: stringOrError },
	};

	cyclesWhen = { startFeature: CycleWhen.LAST };

	private recording?: TRecording;

	cycles = {
		getConcerns: () => ({ phrases: { startRecording: "record interactions", stopRecording: "stop recording" } }),
		startFeature: async (): Promise<void> => {
			if (this.recording) await this.instrumentPage(this.recording);
		},
	};

	/** Captures the interactions of web-playwright's page. Throws where web-playwright isn't loaded, since a recording captures its page. */
	private async instrumentPage(recording: TRecording): Promise<void> {
		const webPlaywright = findStepper<WebPlaywright>(this.getWorld().runtime.steppers as AStepper[], WEB_PLAYWRIGHT);
		await recording.instrument(await webPlaywright.getPage());
	}

	steps = declareSteps(
		{
			startRecording: {
				gwta: `record interactions to {file: ${DOMAIN_FILE_PATH}}`,
				description: `Starts a recording of web-playwright's page to the feature file at the path, with the title the TITLE option states. It also requires ${WRITE_FILES_ACTION}, since it writes a file of the host. Each interaction is logged and appended to the file as the lines of web-playwright's steps that reproduce it, and a navigation to the address the page is at, or to an about: page, isn't recorded. A password that is entered isn't recorded: its line reads a variable you set in the environment. Fails where web-playwright isn't loaded, and where a recording runs already.`,
				// The recording is an in-memory value that the feature file accumulates; the step doesn't write a store record.
				contract: { changes: [] },
				action: async ({ file }): Promise<TActionResult> => {
					requireHeld(WRITE_FILES_ACTION);
					if (this.recording !== undefined) return actionNotOK(RECORDING_RUNS);
					const title = getStepperOption(this, TITLE_OPTION, this.getWorld().moduleOptions);
					this.recording = await startRecording(recordingPorts(this.getWorld().eventLogger), String(file), title);
					await this.instrumentPage(this.recording);
					return OK;
				},
			},

			stopRecording: {
				gwta: "stop recording",
				description:
					"Stops capturing the page, and ends the recording once its file holds each interaction's lines, and logs the count of the interactions it captured. Fails where no recording runs, and where an interaction's lines couldn't be written to the file, listing each one.",
				contract: { changes: [] },
				action: async (): Promise<TActionResult> => {
					if (!this.recording) return actionNotOK(NO_RECORDING);
					const { interactions, unwritten } = await this.recording.stop();
					this.recording = undefined;
					this.getWorld().eventLogger.info(`RecorderStepper: Stopped recording. ${interactions.length} interactions captured.`);
					return unwritten.length === 0 ? OK : actionNotOK(`${unwritten.length} recorded interactions couldn't be written to the recording's file: ${unwritten.join("; ")}`);
				},
			},
		},
		OUTSIDE_ACTION.create,
	);
}

export default RecorderStepper;
