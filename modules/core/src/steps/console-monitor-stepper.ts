import { AStepper, IHasCycles, StepperKinds, declareSteps } from "../lib/steps/domains/stepper.js";
import { getStepperOption } from "../lib/domains/util.js";
import {
	EVENT_KIND,
	EVENT_TYPE,
	EventFormatter,
	HYPERMEDIA,
	ICON_STEP_RUNNING,
	LIFECYCLE_STAGE,
	LOG_LEVEL_INFO,
	LogEvent,
	type THaibunEvent,
	type TShownLogLevel,
} from "../lib/domains/protocol.js";

/** How long the console stays without a line, while a step runs, before it shows the step that runs, and the interval between such lines. */
export const QUIET_MS = 5_000;
/** The interval at which the monitor reads whether the console has stayed without a line for `QUIET_MS`. */
const QUIET_READ_MS = 1_000;

/** The depth of a step by its seqPath: how many parts it has. */
const depthOf = (id: string): number => id.split(".").length;
/** `text` with each control character a space, so a line from a step or a page can't move the terminal's cursor or recolor it. */
const printable = (text: string): string => [...text].map((char) => (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 ? " " : char)).join("");
/** A step in flight: its line, and when it started. */
type TInFlight = { line: string; started: number };

/**
 * ConsoleMonitorStepper - Console monitor using the onEvent pattern. While a step runs and the console stays without a line for
 * `QUIET_MS`, it shows the innermost step that runs, how long it has run, and the latest log of the outermost step in flight, whatever
 * their levels, so a step inside a waypoint, which reports at trace, shows what takes its time.
 */
export default class ConsoleMonitorStepper extends AStepper implements IHasCycles {
	description = "Display lifecycle and log events to console";

	kind = StepperKinds.MONITOR;
	steps = declareSteps({});

	options = {
		CONSOLE_MONITOR_VERBOSE: { desc: "Show all events including step starts", parse: (s: string) => ({ result: s === "true" }) },
		CONSOLE_MONITOR_LOGS: { desc: "Show log events", default: "true", parse: (s: string) => ({ result: s !== "false" }) },
		CONSOLE_MONITOR_PRODUCTS: {
			desc: "Show the summary a step's products state, on a line after the step's end",
			default: "false",
			parse: (s: string) => ({ result: s === "true" }),
		},
		CONSOLE_MONITOR_LIFECYCLE: { desc: "Show lifecycle events", default: "true", parse: (s: string) => ({ result: s !== "false" }) },
	};

	private verbose: boolean = false;
	private showLogEvents: boolean = true;
	private showLifecycleEvents: boolean = true;
	private showProducts: boolean = false;
	private lastLevel: string = "";
	private minLevel: TShownLogLevel = LOG_LEVEL_INFO;
	/** The steps in flight, by their seqPath, the latest log of a step in flight, and when the console last showed a line. */
	private readonly inFlight = new Map<string, TInFlight>();
	private latestLog: { id: string; message: string } | undefined;
	private lastShown = 0;
	private cancelQuietRead: (() => void) | undefined;

	cycles = {
		startActuality: () => {
			const { options, moduleOptions } = this.getWorld();
			this.verbose = getStepperOption(this, "CONSOLE_MONITOR_VERBOSE", moduleOptions) === "true";
			this.showLogEvents = getStepperOption(this, "CONSOLE_MONITOR_LOGS", moduleOptions) === "true";
			this.showLifecycleEvents = getStepperOption(this, "CONSOLE_MONITOR_LIFECYCLE", moduleOptions) === "true";
			this.showProducts = getStepperOption(this, "CONSOLE_MONITOR_PRODUCTS", moduleOptions) === "true";
			this.minLevel = options.LOG_LEVEL;
			this.lastShown = this.getWorld().clock.now();
			this.readQuiet();
		},

		endActuality: () => {
			this.cancelQuietRead?.();
			this.cancelQuietRead = undefined;
			return Promise.resolve();
		},

		onEvent: (event: THaibunEvent): void => {
			this.handleEvent(event);
		},
	};

	/** Reads, each `QUIET_READ_MS`, whether the console stayed without a line for `QUIET_MS` while a step runs, and shows that step. */
	private readQuiet(): void {
		const { clock } = this.getWorld();
		this.cancelQuietRead = clock.after(
			QUIET_READ_MS,
			() => {
				this.showRunning(clock.now());
				this.readQuiet();
			},
			false,
		);
	}

	/** Shows the innermost step in flight, how long it has run, and the latest log of the outermost step in flight, where the console
	 *  stayed without a line for `QUIET_MS` at `now`. */
	showRunning(now: number): void {
		if (now - this.lastShown < QUIET_MS) return;
		const [first, ...rest] = this.inFlight;
		if (first === undefined) return;
		const [outermost, [innermost, running]] = rest.reduce(
			([outer, inner], held) => [depthOf(held[0]) < depthOf(outer[0]) ? held : outer, depthOf(held[0]) > depthOf(inner[0]) ? held : inner],
			[first, first],
		);
		const latest = this.latestLog?.id.startsWith(`${outermost[0]}.`) ? `: ${this.latestLog.message}` : "";
		const message = printable(`${ICON_STEP_RUNNING} running for ${Math.round((now - running.started) / 1000)} s: ${running.line}${latest}`);
		this.show(LogEvent.parse({ id: innermost, timestamp: now, kind: EVENT_KIND.log, level: LOG_LEVEL_INFO, message }));
	}

	/** Holds the steps in flight and the latest log, from every event whatever its level. */
	private hold(event: THaibunEvent): void {
		if (event.kind === EVENT_KIND.log) this.latestLog = { id: event.id, message: event.message };
		if (event.kind !== EVENT_KIND.lifecycle || event.type !== EVENT_TYPE.step) return;
		if (event.stage === LIFECYCLE_STAGE.start) this.inFlight.set(event.id, { line: event.in, started: event.timestamp });
		else this.inFlight.delete(event.id);
	}

	private handleEvent(event: THaibunEvent): void {
		this.hold(event);
		// Determine visibility
		let visible = EventFormatter.shouldDisplay(event, this.minLevel);

		// allow verbose to override hidden start steps
		if (this.verbose && event.kind === EVENT_KIND.lifecycle && !visible) {
			visible = true;
		}

		if (!visible) return;

		this.showSummary(event);
		if (event.kind === EVENT_KIND.lifecycle && !this.showLifecycleEvents) return;
		if (event.kind === EVENT_KIND.log && !this.showLogEvents) return;

		// Handle extra newlines for structure
		if (event.kind === EVENT_KIND.lifecycle && event.stage === LIFECYCLE_STAGE.start) {
			if (event.type === EVENT_TYPE.feature || event.type === EVENT_TYPE.scenario) {
				console.log("");
			}
		}

		this.show(event);
	}

	/** Shows the summary that the products of a step's end state, as a log line of the step, where the monitor shows products. */
	private showSummary(event: THaibunEvent): void {
		if (!this.showProducts || event.kind !== EVENT_KIND.lifecycle || event.type !== EVENT_TYPE.step || event.stage !== LIFECYCLE_STAGE.end) return;
		const summary = event.products?.[HYPERMEDIA.SUMMARY];
		if (typeof summary === "string") this.show(LogEvent.parse({ id: event.id, timestamp: event.timestamp, kind: EVENT_KIND.log, level: event.level, message: printable(summary) }));
	}

	/** Writes `event`'s line to the console. */
	private show(event: THaibunEvent): void {
		const line = EventFormatter.formatLine(event, this.lastLevel);
		this.lastLevel = EventFormatter.getDisplayLevel(event);
		this.lastShown = event.timestamp;
		console.log(line);
	}
}
