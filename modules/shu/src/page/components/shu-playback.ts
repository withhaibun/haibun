/**
 * <shu-playback>: restart, play/pause and speed for the shared time cursor.
 *
 * Where the cursor IS is the log's own scroll rail: a reader drags the strip to a moment and every view follows. What a
 * rail cannot do is move on its own, so that is what this is: the part of the old timeline that was not a position.
 *
 * Playing advances the cursor from the first event to the last at `speed`, and stops on arrival. At the last event the
 * cursor is published as null rather than as that timestamp: null means "now, without an upper bound", so a record written
 * after the newest event this page has seen is not filtered out as future before its own event arrives. Only a scrub
 * into the past publishes a concrete cutoff.
 */
import { pageConcern, SHU_CONCERNS } from "../../domains/concern-targets.js";
import { html, css, type TemplateResult } from "lit";
import * as z from "zod";
import { ShuElement, type TLinkedData } from "./shu-element.js";
import { iconToggle, shuBaseStyles, shuIconButtonStyles } from "./styles.js";
import { SHU_EVENT, SHU_TAG } from "../../domains/elements.js";
import { defineElement } from "../controllers/element-controller.js";
import { followRecordedActualityFeature } from "../client-cache/controllers/device-controller.js";
import { actualitySources, actualitySpan, subscribeActualitySources } from "../client-cache/controllers/actuality-controller.js";
import { TimelineViewController } from "../controllers/timeline-view-controller.js";
import { optionTpl } from "./option.js";
import { SYMBOLS } from "@haibun/core/lib/domains/symbols.js";
import { SHU_SYMBOLS } from "../../domains/symbols.js";
import type { ActualitySource } from "../client-cache/ports.js";

/** Playback rates. The two below 1 run slower than actuality did, for a dense burst to watch as it plays. */
const SPEED_OPTIONS = [0.02, 0.05, 1, 2];
const formatSpeed = (s: number): string => (s < 1 ? `-${Math.round(1 / s)}${SYMBOLS.times.glyph}` : `${s}${SYMBOLS.times.glyph}`);

const StateSchema = z.object({ playing: z.boolean(), speed: z.number() });

export class ShuPlayback extends ShuElement<typeof StateSchema> {
	/** The page's time cursor, which playback moves and follows. */
	readonly #timeline = new TimelineViewController(this, { onMove: (cursor) => this.#cursorMoved(cursor) });
	/** A control doesn't contribute to a conversation's context, since it isn't a view of data. */
	summarizeForContext(): TLinkedData | null {
		return null;
	}

	static domainSelector = SHU_TAG.PLAYBACK;

	static styles = [
		shuBaseStyles,
		shuIconButtonStyles,
		// The look of an icon button and of a select are the base's (shuIconButtonStyles, shuBaseStyles); only the glyph size and
		// the tighter select padding are this control's own.
		css`
		:host { display: flex; align-items: center; gap: var(--shu-space-3); padding: var(--shu-space-1) var(--shu-space-3); font: var(--shu-font-sm) var(--shu-font-family); }
		button.pane-icon { font-size: var(--shu-font-lg); }
		select { padding: 0 var(--shu-space-1); }
	`,
	];

	#currentTime = 0;
	#lastFrame = 0;
	#rafId = 0;

	constructor() {
		super(StateSchema, { playing: false, speed: 1 });
	}

	protected override onConnected(): void {
		this.autoTeardown(() => this.#stop());
		// The controls that place the cursor along actuality are offered once a view has read it, which is what states where it begins and ends.
		// A reading that fails leaves them unoffered, and the view that reads by it states why.
		const offered = (source: ActualitySource): void => {
			if (!source.loaded)
				void source
					.ready()
					.finally(() => this.requestUpdate())
					.catch(() => undefined);
		};
		for (const source of actualitySources()) offered(source);
		this.autoTeardown(subscribeActualitySources(offered));
	}

	/** What playing runs between: the shared log's span, read without requesting a window of it. This control doesn't keep
	 *  running bounds of its own, and doesn't register a subscription that would hold actuality in memory after it is put away.
	 *  Undefined until a view has read actuality: a cursor placed from no beginning would be played from 1970. */
	get #span(): { first: number; last: number } | undefined {
		const span = actualitySpan();
		return span.last === 0 ? undefined : span;
	}

	/** Whether the cursor has reached the end of actuality. Derived rather than kept: every place that would have written
	 *  it is this same comparison, and the template doesn't render from it. */
	get #atEnd(): boolean {
		return this.#span === undefined || this.#currentTime >= this.#span.last;
	}

	/** The cursor moved somewhere else: a rail seek, a row click. Playing from here means playing from there. Its own
	 *  publishes come back through here, and re-reading them would conflict with the frame that is mid-flight. */
	#cursorMoved(cursor: number | null): void {
		const at = cursor ?? this.#span?.last;
		if (at === undefined || at === this.#currentTime) return;
		this.#currentTime = at;
	}

	/** Publish where playback has reached. At the end that is null, "now", so live records are not read as future. */
	#publish(): void {
		this.#timeline.movePage(this.#atEnd ? null : this.#currentTime);
	}

	#stop(): void {
		if (this.#rafId) cancelAnimationFrame(this.#rafId);
		this.#rafId = 0;
		if (this.state.playing) this.setState({ playing: false });
	}

	#tick = (): void => {
		if (!this.state.playing) return;
		const now = performance.now();
		const elapsed = now - this.#lastFrame;
		this.#lastFrame = now;
		const span = this.#span; // read once: this runs every frame
		if (span === undefined) return this.#stop();
		const { last } = span;
		this.#currentTime = Math.min(last, this.#currentTime + elapsed * this.state.speed);
		this.#publish();
		if (this.#currentTime >= last) return this.#stop();
		this.#rafId = requestAnimationFrame(this.#tick);
	};

	private onPlay = (): void => {
		if (this.state.playing) return this.#stop();
		if (this.#span === undefined) return;
		const { first, last } = this.#span;
		this.#lastFrame = performance.now();
		if (this.#currentTime >= last) this.#currentTime = first;
		this.setState({ playing: true });
		this.#tick();
	};

	private onRestart = (): void => {
		if (this.#span === undefined) return;
		this.#currentTime = this.#span.first - 1;
		this.#publish();
	};

	/** Back to the live edge, and tailing again. A press on a rail is meant to stay put, so this is what takes a reader
	 *  off a moment they picked, or an earlier actuality feature they chose, and back to whatever is happening now. */
	private onLive = (): void => {
		followRecordedActualityFeature();
		this.#timeline.movePage(null);
		this.dispatchEvent(new CustomEvent(SHU_EVENT.GO_LIVE, { bubbles: true, composed: true }));
	};

	private onSpeed = (e: Event): void => {
		this.setState({ speed: Number.parseFloat((e.target as HTMLSelectElement).value) });
	};

	render(): TemplateResult {
		const disabled = this.#span === undefined;
		return html`
			${iconToggle({ concern: pageConcern("playback-restart"), symbol: SHU_SYMBOLS.restart, disabled, press: this.onRestart })}
			${iconToggle({ concern: pageConcern("playback-play"), symbol: this.state.playing ? SHU_SYMBOLS.pause : SYMBOLS.play, disabled, press: this.onPlay })}
			${iconToggle({ concern: pageConcern("playback-live"), symbol: SHU_SYMBOLS.live, press: this.onLive })}
			<select data-concern=${SHU_CONCERNS["playback-speed"]} title="Playback speed" @change=${this.onSpeed}>
				${SPEED_OPTIONS.map((speed) => optionTpl(String(speed), String(this.state.speed), formatSpeed(speed)))}
			</select>
		`;
	}
}

defineElement(SHU_TAG.PLAYBACK, ShuPlayback);
