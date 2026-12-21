/** The feature file a recording writes: its title, then the lines of each recorded interaction. */
import { appendFile, writeFile } from "fs/promises";
import type { TFeatureFile } from "../ports.js";

export const featureFile: TFeatureFile = {
	start: (path, title) => writeFile(path, `${title}.\n\n`, "utf-8"),
	append: (path, lines) => appendFile(path, lines.map((line) => `${line}\n`).join(""), "utf-8"),
};
