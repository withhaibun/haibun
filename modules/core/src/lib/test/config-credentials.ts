/**
 * A tracked config that states a credential. A value under a name that marks a secret, as `isSecretName` reads a variable's name, is
 * set from the environment when a config runs, so a config git tracks holds such a name with an empty value at most. A value it
 * states is refused before it is committed.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isSecretName } from "../steps/domains/secrets.js";
import { trackedFiles } from "./group-rules.js";

/** A credential a tracked config states: the file and the path of the value in its JSON. */
export type TConfigCredential = { file: string; path: string };

/** Returns the path of each value under a secret's name in `json` that isn't empty, by the keys that reach it. */
export const statedCredentials = (json: unknown): string[] => credentialsAt(json, []);

function credentialsAt(json: unknown, at: readonly string[]): string[] {
	if (Array.isArray(json)) return json.flatMap((item, index) => credentialsAt(item, [...at, String(index)]));
	if (json === null || typeof json !== "object") return [];
	return Object.entries(json).flatMap(([key, value]) => {
		const path = [...at, key];
		const stated = typeof value === "string" ? value !== "" : typeof value === "number";
		return isSecretName(key) && stated ? [path.join(".")] : credentialsAt(value, path);
	});
}

/** Returns each credential the configs git tracks under `pathspecs` state. */
export function configCredentials(repository: string, pathspecs: readonly string[]): TConfigCredential[] {
	const files = trackedFiles(repository, pathspecs).sort();
	return files.flatMap((file) => statedCredentials(JSON.parse(readFileSync(join(repository, file), "utf-8"))).map((path) => ({ file, path })));
}
