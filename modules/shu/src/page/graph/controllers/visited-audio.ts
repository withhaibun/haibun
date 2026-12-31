/**
 * The audio of the record a reader visits, in the scene's one native `audio` element. A visit reads the File through its content link under the
 * reader's authority and plays it once. Another visit, or the scene's end, stops it and releases its bytes. The element is shown while it holds a
 * record's audio, so a reader stops it or plays it again there, and it states its playback, which a feature waits on.
 */
import { LinkRelations } from "@haibun/core/lib/domains/resources.js";
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { refusalError } from "@haibun/core/lib/transport/domains/rpc-wire.js";
import { SHU_ATTR } from "../../../domains/elements.js";
import { playableAudio } from "../../derivations/playable-audio.js";
import type { TRecordAudio } from "../derivations/record-audio.js";
import type { TFailedWork } from "./repaint-controller.js";

/** The issue of a File that a record names as its audio and whose media type isn't an audio type. */
export const NOT_AUDIO = "not-audio";
/** The control of a refusal that reads a record's audio again. */
export const READ_AUDIO_AGAIN = "Read the audio again";
/** The states of the element's playback, each by the media event of HTML that begins it. */
export const PLAYBACK = { playing: "playing", pause: "pause", ended: "ended" } as const;
/** The name of the exception by which a browser refuses to start a sound before the reader has pressed anything on the page. */
const NOT_ALLOWED = "NotAllowedError";

export type TVisitedAudioPorts = {
	/** The scene's `audio` element, once the scene has rendered. */
	element: () => HTMLAudioElement;
	/** Reads a File's bytes under the reader's authority. */
	read: (label: string, id: string) => Promise<Blob>;
	/** States why a record's audio isn't played, or that nothing is refused. */
	states: (failed?: TFailedWork) => void;
};

export class VisitedAudio {
	#visited: TRecordAudio | undefined;
	#url: string | undefined;
	#listened: HTMLAudioElement | undefined;

	constructor(private readonly ports: TVisitedAudioPorts) {}

	/** Plays `audio` where the reader wasn't already at its record, and stops what played before. Undefined where the record visited has none. */
	visit(audio: TRecordAudio | undefined): void {
		if (audio?.record === this.#visited?.record && audio?.file.id === this.#visited?.file.id) return;
		if (this.#visited !== undefined) this.#release();
		this.#visited = audio;
		if (audio !== undefined) void this.#play(audio);
	}

	/** Reads and plays the visited record's audio again, as a visit of its own, so what an earlier read returns isn't taken for it. */
	again(): void {
		const audio = this.#visited;
		this.visit(undefined);
		this.visit(audio && { ...audio });
	}

	async #play(audio: TRecordAudio): Promise<void> {
		const current = (): boolean => this.#visited === audio;
		try {
			const read = await this.ports.read(audio.file.label, audio.file.id);
			const playable = await playableAudio(read);
			if (playable === undefined) throw refusalError(fieldRefusal(LinkRelations.MEDIA_TYPE.rel, NOT_AUDIO), `${read.type} isn't an audio type`);
			if (!current()) return;
			const element = this.#element();
			element.src = this.#url = URL.createObjectURL(playable);
			element.setAttribute(SHU_ATTR.ARIA_LABEL, `Audio of ${audio.record}`);
			element.hidden = false;
			await element.play();
		} catch (cause) {
			// The control is shown, so a reader whose browser waits for a press starts the audio there.
			if (!current() || (cause instanceof DOMException && cause.name === NOT_ALLOWED)) return;
			this.ports.states({ cause, again: () => this.again() });
		}
	}

	#element(): HTMLAudioElement {
		const element = this.ports.element();
		if (this.#listened !== element) {
			for (const state of Object.values(PLAYBACK)) element.addEventListener(state, () => element.setAttribute(SHU_ATTR.PLAYBACK, state));
			this.#listened = element;
		}
		return element;
	}

	#release(): void {
		this.ports.states();
		if (this.#url === undefined) return;
		const element = this.#element();
		element.pause();
		element.hidden = true;
		element.removeAttribute("src");
		element.removeAttribute(SHU_ATTR.PLAYBACK);
		element.load();
		URL.revokeObjectURL(this.#url);
		this.#url = undefined;
	}
}
