/** The narrator's speech on the host: its commands run with the environment the shell gave this process, and its model is read from the folder
 *  the narrator states, so a run with narration neither installs a package nor asks another host for a file. */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { holdShellEnvironment } from "../../lib/actuality/domains/held-module-options.js";
import { REFUSAL_CAUSE, REMEDY } from "../../lib/domains/refusal-terms.js";
import { carriedRefusal } from "../../lib/transport/domains/rpc-wire.js";
import { SPEECH_DIR_OPTION } from "../domains/speech.js";
import { speech } from "./speech.js";

const SHELL = { ...process.env };
afterEach(() => {
	vi.unstubAllEnvs();
	holdShellEnvironment(SHELL);
});

/** Writes `text` at `path`, with the folders above it. */
function written(path: string, text: string | Buffer): string {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, text);
	return path;
}
/** One second of silence as a WAV file: one channel of eight thousand samples, each of eight bits, whose middle value is silent. */
function silence(): Buffer {
	const RATE = 8000;
	const header = Buffer.alloc(44);
	header.write("RIFF", 0);
	header.writeUInt32LE(header.length - 8 + RATE, 4);
	header.write("WAVEfmt ", 8);
	header.writeUInt32LE(16, 16);
	for (const [value, at] of [
		[1, 20],
		[1, 22],
		[1, 32],
		[8, 34],
	] as const)
		header.writeUInt16LE(value, at);
	for (const at of [24, 28]) header.writeUInt32LE(RATE, at);
	header.write("data", 36);
	header.writeUInt32LE(RATE, 40);
	return Buffer.concat([header, Buffer.alloc(RATE, 128)]);
}
/** A line no render of a run is kept for. */
const unheard = (): Set<string> => new Set([`a line nobody has narrated ${Date.now()}-${Math.random()}`]);

it("runs a command without a variable this process holds and its shell didn't give it", () => {
	holdShellEnvironment({ ...SHELL, FROM_THE_SHELL: "true" });
	vi.stubEnv("FROM_A_LAUNCHER", "true");
	const command = { executable: process.execPath, args: ["-p", "[process.env.FROM_THE_SHELL, process.env.FROM_A_LAUNCHER].join()"] };
	expect(speech(undefined).exec(command, true)).toBe("true,");
});

it("refuses a narration whose model isn't held, names the option and the command that fills its folder, and installs nothing", async () => {
	const dir = mkdtempSync(join(tmpdir(), "speech-absent-"));
	const installed = join(dir, "installed");
	chmodSync(written(join(dir, "bin", "npm"), `#!/bin/sh\necho "$@" > ${installed}\n`), 0o755);
	holdShellEnvironment({ ...SHELL, PATH: `${join(dir, "bin")}:${SHELL.PATH}` });
	for (const stated of [undefined, dir]) {
		const refused = await speech(stated)
			.rendered(unheard())
			.catch((error: unknown) => error);
		expect(carriedRefusal(refused)).toMatchObject({ refused: { cause: REFUSAL_CAUSE.invalid, field: SPEECH_DIR_OPTION }, remedy: { do: REMEDY.edit, field: SPEECH_DIR_OPTION } });
		expect(String(refused)).toContain("fetch-speech");
	}
	expect(existsSync(installed)).toBe(false);
});

it("loads the model from its folder alone, once for a feature's lines", async () => {
	const dir = mkdtempSync(join(tmpdir(), "speech-held-"));
	const loads = join(dir, "loads");
	const packages = join(dir, "node_modules");
	written(join(packages, "@huggingface", "transformers", "index.js"), "module.exports = { env: { allowRemoteModels: true } };");
	written(
		join(packages, "kokoro-js", "index.js"),
		`const { env } = require("@huggingface/transformers");
		const save = async (path) => require("node:fs").copyFileSync(${JSON.stringify(written(join(dir, "second.wav"), silence()))}, path);
		exports.KokoroTTS = { from_pretrained: async (id) => { require("node:fs").appendFileSync(${JSON.stringify(loads)}, JSON.stringify({ id, env }) + "\\n"); return { generate: async () => ({ save }) }; } };`,
	);
	const lines = new Set([...unheard(), ...unheard()]);
	const audio = Object.values(await speech(dir).rendered(lines));
	expect(audio.map(({ transcript, durationS }) => [transcript, durationS])).toEqual([...lines].map((line) => [line, 1]));
	for (const { cachedPath } of audio) rmSync(cachedPath);
	const held = readFileSync(loads, "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line));
	expect(held).toEqual([{ id: "onnx-community/Kokoro-82M-v1.0-ONNX", env: { allowRemoteModels: false, allowLocalModels: true, localModelPath: `${join(dir, "models")}/` } }]);
});
