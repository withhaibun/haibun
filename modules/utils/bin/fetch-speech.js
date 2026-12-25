#!/usr/bin/env node
/**
 * Fills a folder with the narrator's speech model: the packages of `../speech`'s lock file, each by its version and digest and without its
 * install script, and the model's files, each by its size and digest. The narrator reads the folder its SPEECH_DIR names and fetches nothing.
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { fetchPinned } from "@haibun/tooling/pinned-files.mjs";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";
const MODEL_FILES = [
	["config.json", 44, "df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f"],
	["tokenizer.json", 3497, "77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34"],
	["tokenizer_config.json", 113, "be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20"],
	["onnx/model_quantized.onnx", 92361116, "fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478"],
].map(([file, bytes, sha256]) => ({ url: `https://huggingface.co/${MODEL}/resolve/main/${file}`, path: join("models", MODEL, file), bytes, sha256 }));

const stated = process.argv[2];
if (stated === undefined || stated.startsWith("-")) {
	console.error("usage: fetch-speech <folder>, a folder in the project, which a run may read");
	process.exit(1);
}
const dir = resolve(stated);
mkdirSync(dir, { recursive: true });
for (const file of ["package.json", "package-lock.json"]) cpSync(fileURLToPath(new URL(`../speech/${file}`, import.meta.url)), join(dir, file));
execFileSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: dir, stdio: "inherit" });
await fetchPinned(dir, MODEL_FILES);
console.log(`The speech model is in ${dir}. Name it in HAIBUN_O_NARRATOR_SPEECH_DIR.`);
