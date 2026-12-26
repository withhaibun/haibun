/**
 * Speech and screen capture through the host: transcripts rendered with the kokoro-js package and the model of a folder the narrator
 * states, and cached by their hash, audio played with ffplay, and the commands that start and stop a capture, each run without a shell.
 */
import { execFileSync, spawn } from "child_process";
import { createHash } from "crypto";
import { mkdirSync, readdirSync, cpSync, unlinkSync } from "fs";
import * as nodePath from "path";
import { createRequire } from "module";
import * as z from "zod";

import { shellEnvironment } from "../../lib/actuality/domains/held-module-options.js";
import { SAID_DIR } from "../../lib/domains/capture-locator.js";
import { itemAt } from "../../lib/domains/item-at.js";
import { errorDetail, type TCommand } from "../../lib/domains/util.js";
import { fieldRefusal } from "../../lib/domains/refusal-terms.js";
import { refusalError } from "../../lib/transport/domains/rpc-wire.js";
import { SPEECH_DIR_OPTION } from "../domains/speech.js";
import type { TRenderedAudioMap, TSpeech } from "../ports.js";

/** The model that renders a transcript as audio, once it is loaded. */
type TVoice = { generate(text: string, options: { voice: string }): Promise<{ save(path: string): Promise<void> }> };
/** The part of kokoro-js's module that loads its model by the model's id. */
type TKokoroTTS = { from_pretrained(modelId: string, options: { dtype: string; device: string }): Promise<TVoice> };
const KokoroModuleSchema = z.object({ KokoroTTS: z.custom<TKokoroTTS>((v) => (typeof v === "function" || typeof v === "object") && v !== null && "from_pretrained" in v) });
/** The part of the transformers library's module that states where a model is read from. */
const TransformersModuleSchema = z.object({ env: z.custom<Record<string, unknown>>((v) => typeof v === "object" && v !== null) });

/** The model that renders speech, its weights' precision, and the voice it reads in. */
const SPEECH_MODEL = { id: "onnx-community/Kokoro-82M-v1.0-ONNX", options: { dtype: "q8", device: "cpu" }, voice: { voice: "bf_emma" } };
/** The folders of the stated folder: the packages an install of its lock file holds, and the models by their ids. */
const SPEECH_FOLDERS = { packages: "node_modules", models: "models" };
/** The command that fills the folder. */
const FILLS_SPEECH_DIR = "npx -p @haibun/utils fetch-speech <folder>";

type TCachedAudio = TRenderedAudioMap[string];

const CACHE_DIR = nodePath.resolve(SAID_DIR);

/** ffprobe's log level that writes its errors alone, by the number ffmpeg's logging names it. */
const PROBE_ERRORS_ONLY = "16";
/** The arguments by which ffprobe writes a media file's duration alone, in seconds, and only its errors besides. */
const DURATION_PROBE = ["-v", PROBE_ERRORS_ONLY, "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1"];

/** The audio of each transcript, from the cache where a render of it is kept, and rendered and kept otherwise. */
async function rendered(model: SpeechModel, proseTexts: ReadonlySet<string>): Promise<TRenderedAudioMap> {
	if (proseTexts.size === 0) return {};

	const renderedAudio: TRenderedAudioMap = {};
	mkdirSync(CACHE_DIR, { recursive: true });

	const existingAudioRenders = readdirSync(CACHE_DIR);
	for (const transcript of proseTexts) {
		const hash = createHash("sha1").update(transcript).digest("hex");
		const existing = existingAudioRenders.find((f) => f.startsWith(`${hash}-`));
		if (existing) {
			const parts = existing.replace(".wav", "").split("-");
			const durationS = parseFloat(itemAt(parts, 1));
			const cachedPath = nodePath.join(CACHE_DIR, existing);
			renderedAudio[hash] = { transcript, durationS, cachedPath };
		} else {
			const audioInfo = await renderAudio(model, hash, transcript, CACHE_DIR);
			renderedAudio[hash] = audioInfo;
		}
	}
	return renderedAudio;
}

function getMediafileDuration(filePath: string): Promise<number> {
	try {
		const durationStr = doExec({ executable: "ffprobe", args: [...DURATION_PROBE, filePath] }, true);
		const duration = parseFloat(durationStr);

		if (isNaN(duration)) {
			throw new Error(`ffprobe returned non-numeric duration: "${durationStr}" for ${filePath}`);
		}
		return Promise.resolve(duration);
	} catch (error) {
		console.error(`Error getting duration for ${filePath}: ${errorDetail(error)}`);
		throw error;
	}
}

/** The speech model of the folder the narrator states, loaded at the first line it renders and held for the lines after it. Its package and its
 *  weights are read from that folder and nowhere else: an instance fetches neither, so a folder that lacks one refuses the narration. */
class SpeechModel {
	private voice: Promise<TVoice> | undefined;
	constructor(private readonly dir: string | undefined) {}

	/** Writes `transcript` as a WAV file at `path`. */
	async render(transcript: string, path: string): Promise<void> {
		this.voice ??= this.load();
		await (await (await this.voice).generate(transcript, SPEECH_MODEL.voice)).save(path);
	}

	private async load(): Promise<TVoice> {
		if (this.dir === undefined) throw speechRefused("isn't set");
		try {
			const kokoro = createRequire(nodePath.resolve(this.dir, SPEECH_FOLDERS.packages, "loader.cjs")).resolve("kokoro-js");
			// The library kokoro-js itself loads, whose settings decide where a model is read from.
			const { env } = TransformersModuleSchema.parse(createRequire(kokoro)("@huggingface/transformers"));
			Object.assign(env, { allowRemoteModels: false, allowLocalModels: true, localModelPath: `${nodePath.resolve(this.dir, SPEECH_FOLDERS.models)}/` });
			return await KokoroModuleSchema.parse(createRequire(kokoro)(kokoro)).KokoroTTS.from_pretrained(SPEECH_MODEL.id, SPEECH_MODEL.options);
		} catch (error) {
			throw speechRefused(`names ${this.dir}, whose speech model doesn't load: ${errorDetail(error)}`);
		}
	}
}

/** The refusal of a narration whose folder is unstated or doesn't hold the speech model, which names the command that fills one. */
const speechRefused = (issue: string) =>
	refusalError(
		fieldRefusal(SPEECH_DIR_OPTION, issue),
		`${SPEECH_DIR_OPTION} ${issue}. A feature's narration is spoken by a model read from the folder this option names. Fill one with \`${FILLS_SPEECH_DIR}\`, and name it in the narrator's ${SPEECH_DIR_OPTION}.`,
	);

async function renderAudio(model: SpeechModel, hash: string, transcript: string, cacheDir: string): Promise<TCachedAudio> {
	const generatedWavPath = nodePath.join(cacheDir, `tmp-${hash}.wav`);
	await model.render(transcript, generatedWavPath);

	const durationS = await getMediafileDuration(generatedWavPath);
	const targetFilename = `${hash}-${durationS.toFixed(3)}.wav`;
	const finalCachedPath = nodePath.join(cacheDir, targetFilename);

	cpSync(generatedWavPath, finalCachedPath, { force: true });

	// Clean up temporary file
	try {
		unlinkSync(generatedWavPath);
	} catch (e) {
		console.warn(`Failed to clean up temp file ${generatedWavPath}: ${errorDetail(e)}`);
	}

	return { transcript, durationS, cachedPath: finalCachedPath };
}

function copyPreRenderedAudio(dir: string, renderedAudio: TRenderedAudioMap, transcript: string) {
	const hash = createHash("sha1").update(transcript).digest("hex");
	const audioInfo = renderedAudio[hash];

	if (!audioInfo) {
		throw new Error(`the pre-rendered audio doesn't hold "${transcript}" (hash: ${hash}). Available hashes: ${Object.keys(renderedAudio).join(", ")}`);
	}

	const { cachedPath, durationS } = audioInfo;
	const cacheFilename = nodePath.parse(cachedPath).base;

	const path = nodePath.resolve(nodePath.join(dir, cacheFilename));
	cpSync(cachedPath, path, { force: true });
	return { path: cacheFilename, durationS };
}

/** Play an audio file through the system speakers using ffplay. */
function playAudioFile(audioPath: string): Promise<void> {
	return new Promise((resolve, reject) => {
		try {
			const proc = spawn("ffplay", ["-nodisp", "-autoexit", audioPath], { stdio: ["ignore", "pipe", "pipe"], detached: false, env: shellEnvironment() });

			proc.on("close", (code) => {
				if (code === 0) {
					resolve();
				} else {
					reject(new Error(`ffplay exited with code ${code}`));
				}
			});

			proc.on("error", (err) => {
				reject(new Error(`Error running ffplay: ${err.message}`));
			});
		} catch (error) {
			reject(new Error(`Failed to execute ffplay: ${errorDetail(error)}`));
		}
	});
}

function doExec({ executable, args }: TCommand, throwOnError: boolean): string {
	try {
		const stdout = execFileSync(executable, [...args], { encoding: "utf8", stdio: "pipe", env: shellEnvironment() }).toString();
		return stdout.trim();
	} catch (error) {
		let stderr = "";
		if (error && typeof error === "object" && "stderr" in error && error.stderr) {
			stderr = String(error.stderr);
		}
		console.error(stderr);
		if (throwOnError) throw error;
		return "";
	}
}

function doSpawn({ executable, args }: TCommand) {
	const captureProc = spawn(executable, [...args], { detached: true, stdio: "ignore", env: shellEnvironment() });
	captureProc.unref();
}

/** The host's speech and screen capture, whose speech model is in `speechDir`. */
export const speech = (speechDir: string | undefined): TSpeech => {
	const model = new SpeechModel(speechDir);
	return {
		rendered: (transcripts) => rendered(model, transcripts),
		copy: copyPreRenderedAudio,
		play: playAudioFile,
		exec: doExec,
		spawn: doSpawn,
		pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	};
};
