/**
 * TuiMonitorStepper renders the events of the onEvent cycle, the running steps and the current prompt in a terminal UI.
 */

import { useState } from "react";
import { render, Text, Box, Static, useInput } from "ink";
import { AStepper, IHasCycles, StepperKinds, TStartFeature } from "@haibun/core/lib/astepper.js";
import { TWorld } from "@haibun/core/lib/world.js";
import { LOG_LEVEL_INFO, type THaibunEvent, type TShownLogLevel } from "@haibun/core/lib/domains/protocol.js";
import { EventFormatter } from "@haibun/core/lib/domains/protocol.js";
import type { IPrompter, TPrompt, TPromptResponse } from "@haibun/core/lib/prompts/ports.js";
import { declareSteps } from "@haibun/core/lib/steps/domains/stepper.js";

/** The message a prompt rejects with when its cancel step ends it. */
export const PROMPT_CANCELLED = "Cancelled";

const EventLine = ({ line }: { line: string }) => <Text>{line}</Text>;

const RunningPanel = ({ steps, finished, featurePath }: { steps: Map<string, string>; finished: boolean; featurePath?: string }) => (
	<Box flexDirection="column" marginTop={1}>
		<Text bold>Haibun Monitor: {featurePath}</Text>
		<Text underline>Running Steps:</Text>
		{Array.from(steps.entries()).map(([id, label]) => (
			<Text key={id} color="yellow">
				⏳ {label}
			</Text>
		))}
		{!finished && steps.size === 0 && <Text color="gray">Steps aren't running</Text>}
		{finished && (
			<Text color="blue" bold>
				Finished
			</Text>
		)}
	</Box>
);

const TextInput = ({ onSubmit }: { onSubmit: (val: string) => void }) => {
	const [value, setValue] = useState("");

	useInput((input, key) => {
		if (key.return) {
			onSubmit(value);
			setValue("");
		} else if (key.backspace || key.delete) {
			setValue((v) => v.slice(0, -1));
		} else if (!key.ctrl && !key.meta && !key.upArrow && !key.downArrow && !key.leftArrow && !key.rightArrow) {
			// The handler doesn't append input from arrow keys or from keys pressed with ctrl or meta held.
			// ink passes the key's character as the input of a ctrl or meta combination. Ctrl+u would append "u" without the filter.
			setValue((v) => v + input);
		}
	});

	return <Text>➜ {value}_</Text>;
};

const PromptView = ({ prompt, resolve }: { prompt: TPrompt; resolve: (val: string) => void }) => {
	return (
		<Box flexDirection="column" marginTop={1}>
			<Text color="cyan">{prompt.message}</Text>
			<Text color="gray">({prompt.options?.join(", ")})</Text>
			<TextInput onSubmit={resolve} />
		</Box>
	);
};

const MonitorApp = ({
	lines,
	running,
	finished,
	prompt,
	featurePath,
	onResolve,
}: {
	lines: string[];
	running: Map<string, string>;
	finished: boolean;
	featurePath?: string;
	prompt?: TPrompt;
	onResolve?: (val: string) => void;
}) => (
	<Box flexDirection="column">
		<Static items={lines}>{(line, i) => <EventLine key={i} line={line} />}</Static>
		<RunningPanel steps={running} finished={finished} featurePath={featurePath} />
		{prompt && onResolve && <PromptView prompt={prompt} resolve={onResolve} />}
	</Box>
);

export default class TuiMonitorStepper extends AStepper implements IHasCycles, IPrompter {
	description = "Shows actuality's steps in the terminal as they execute. Prompts the operator in the terminal.";
	kind = StepperKinds.MONITOR;
	steps = declareSteps({});

	private lines: string[] = [];
	private lastLevel: string = "";
	private minLevel: TShownLogLevel = LOG_LEVEL_INFO;
	private running = new Map<string, string>();
	private finished = false;
	private currentPrompt?: TPrompt;
	private rerender: ((lines: string[], running: Map<string, string>, finished: boolean, prompt?: TPrompt) => void) | null = null;
	private promptResolver: ((value: TPromptResponse) => void) | null = null;
	private promptRejecter: ((reason?: unknown) => void) | null = null;
	featurePath?: string;

	/** True when stdout is a terminal. startActuality doesn't render the ink app when stdout isn't a terminal.
	 *  onEvent then prints each line with console.log. EventFormatter.formatLine formats the line, as in ConsoleMonitorStepper.
	 *  A redraw per event would write escape codes between the lines of piped output. Each redraw runs a React render. */
	private readonly terminal = process.stdout.isTTY === true;

	async setWorld(world: TWorld, steppers: AStepper[]) {
		await super.setWorld(world, steppers);
		world.prompter.subscribe(this);
	}

	prompt(prompt: TPrompt): Promise<TPromptResponse> {
		this.currentPrompt = prompt;
		this.updateRender();
		return new Promise((resolve, reject) => {
			this.promptResolver = resolve;
			this.promptRejecter = reject;
		});
	}

	cancel(id: string) {
		if (this.currentPrompt?.id === id) {
			if (this.promptRejecter) {
				this.promptRejecter(new Error(PROMPT_CANCELLED));
			}
			this.currentPrompt = undefined;
			this.promptResolver = null;
			this.promptRejecter = null;
			this.updateRender();
		}
	}

	resolve(id: string, value: TPromptResponse) {
		if (this.currentPrompt?.id === id && this.promptResolver) {
			this.promptResolver(value);
			this.currentPrompt = undefined;
			this.promptResolver = null;
			this.promptRejecter = null;
			this.updateRender();
		}
	}

	private updateRender() {
		if (this.rerender) {
			this.rerender(this.lines, this.running, this.finished, this.currentPrompt);
		}
	}

	cycles = {
		startActuality: () => {
			this.minLevel = this.getWorld().options.LOG_LEVEL;
			if (!this.terminal) return;
			const onResolve = (val: string) => {
				if (this.promptResolver) {
					this.promptResolver(val);
					this.currentPrompt = undefined;
					this.promptResolver = null;
					this.promptRejecter = null;
					this.updateRender();
				}
			};
			const { rerender } = render(<MonitorApp featurePath={this.featurePath} lines={[]} running={new Map()} finished={false} />);

			this.rerender = (lines, running, finished, prompt) =>
				rerender(<MonitorApp featurePath={this.featurePath} lines={lines} running={running} finished={finished} prompt={prompt} onResolve={onResolve} />);
		},
		startFeature: ({ resolvedFeature }: TStartFeature) => {
			this.featurePath = resolvedFeature.path;
		},

		onEvent: (event: THaibunEvent): void => {
			if (EventFormatter.shouldDisplay(event, this.minLevel)) {
				const line = EventFormatter.formatLine(event, this.lastLevel);
				this.lastLevel = EventFormatter.getDisplayLevel(event);
				if (!this.terminal) {
					console.log(line);
					return;
				}
				this.lines = [...this.lines, line];
			}
			if (!this.terminal) return;

			if (event.kind === "lifecycle" && event.type === "step") {
				if (event.stage === "start") {
					this.running = new Map(this.running).set(event.id, event.in === undefined ? "" : event.in);
				} else if (event.stage === "end") {
					this.running = new Map(this.running);
					this.running.delete(event.id);
				}
			}

			this.updateRender();
		},

		endActuality: () => {
			this.finished = true;
			this.updateRender();
			return Promise.resolve();
		},
	};
}
