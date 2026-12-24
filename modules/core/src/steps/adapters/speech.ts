/**
 * Speech and screen capture through the host: transcripts rendered with kokoro-js and cached by their hash, audio played
 * with ffplay, and the commands that start and stop a capture, each run without a shell.
 */
import { execFileSync, spawn } from "child_process";
import { createHash } from "crypto";
import { existsSync, mkdirSync, readdirSync, cpSync, unlinkSync } from "fs";
import * as nodePath from "path";
import { createRequire } from "module";
import * as z from "zod";

import { shellEnvironment } from "../../lib/actuality/domains/held-module-options.js";
import { itemAt } from "../../lib/domains/item-at.js";
import { errorDetail, type TCommand } from "../../lib/domains/util.js";
import type { TRenderedAudioMap, TSpeech } from "../ports.js";

/** The part of kokoro-js's KokoroTTS that synthesis calls: a model loaded by its id, which renders a transcript as audio. */
type TKokoroTTS = {
	from_pretrained(
		modelId: string,
		options: { dtype: string; device: string },
	): Promise<{ generate(text: string, options: { voice: string }): Promise<{ save(path: string): Promise<void> }> }>;
};

type TCachedAudio = TRenderedAudioMap[string];

const CACHE_DIR = nodePath.resolve("capture/.said");

/** ffprobe's log level that writes its errors alone, by the number ffmpeg's logging names it. */
const PROBE_ERRORS_ONLY = "16";
/** The arguments by which ffprobe writes a media file's duration alone, in seconds, and only its errors besides. */
const DURATION_PROBE = ["-v", PROBE_ERRORS_ONLY, "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1"];

/** The audio of each transcript, from the cache where a render of it is kept, and rendered and kept otherwise. */
async function rendered(proseTexts: ReadonlySet<string>): Promise<TRenderedAudioMap> {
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
			const audioInfo = await renderAudio(hash, transcript, CACHE_DIR);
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

/**
 * Render speech to WAV using kokoro-js with late require.
 * Checks if kokoro-js is installed in the current working directory; if not, installs it locally.
 */
async function renderSpeech(transcript: string): Promise<string> {
	// Ensure kokoro-js is available in the local node_modules
	const localKokoroPath = nodePath.join(process.cwd(), "node_modules/kokoro-js");

	if (!existsSync(localKokoroPath)) {
		console.log("kokoro-js not found locally, installing in current directory...");
		try {
			doExec({ executable: "npm", args: ["install", "--no-save", "kokoro-js"] }, true);
		} catch (e) {
			console.error(`Failed to install kokoro-js: ${errorDetail(e)}`);
			throw e;
		}
	}

	// require resolves kokoro-js from the local node_modules path.
	let KokoroTTS: TKokoroTTS;
	try {
		const require = createRequire(localKokoroPath + "/package.json");
		const KokoroModuleSchema = z.object({ KokoroTTS: z.custom<TKokoroTTS>((v) => (typeof v === "function" || typeof v === "object") && v !== null && "from_pretrained" in v) });
		const kokoroModule = KokoroModuleSchema.parse(require("kokoro-js"));
		KokoroTTS = kokoroModule.KokoroTTS;
	} catch (e) {
		throw new Error(`Failed to import kokoro-js: ${errorDetail(e)}`);
	}

	try {
		const model_id = "onnx-community/Kokoro-82M-v1.0-ONNX";
		const tts = await KokoroTTS.from_pretrained(model_id, {
			dtype: "q8", // Options: "fp32", "fp16", "q8", "q4", "q4f16"
			device: "cpu", // Options: "wasm", "webgpu" (web) or "cpu" (node)
		});

		const audio = await tts.generate(transcript, {
			// Use `tts.list_voices()` to list all available voices
			voice: "bf_emma",
		});

		// Save to temporary file
		const tmpFile = nodePath.join(CACHE_DIR, `tmp-${Date.now()}.wav`);
		mkdirSync(CACHE_DIR, { recursive: true });
		await audio.save(tmpFile);

		return tmpFile;
	} catch (e) {
		console.error("Error in TTS generation:", errorDetail(e));
		throw e;
	}
}

async function renderAudio(hash: string, transcript: string, cacheDir: string): Promise<TCachedAudio> {
	const generatedWavPath = await renderSpeech(transcript);
	if (!existsSync(generatedWavPath)) {
		throw new Error(`TTS command did not produce expected file: ${generatedWavPath}`);
	}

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

export const speech: TSpeech = {
	rendered,
	copy: copyPreRenderedAudio,
	play: playAudioFile,
	exec: doExec,
	spawn: doSpawn,
	pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};
