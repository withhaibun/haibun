import { execFileSync } from "child_process";
import { shellEnvironment } from "@haibun/core/lib/actuality/domains/held-module-options.js";
import { join, resolve } from "path";
import { copyFileSync, writeFileSync, readFileSync, readdirSync, mkdirSync, mkdtempSync, existsSync, rmSync } from "fs";
import { tmpdir } from "os";

import { getPackageLocation, workspaceRoot } from "@haibun/core/lib/adapters/workspace-lib.js";
import { HOST_PROJECT_DIR } from "@haibun/core/lib/domains/actual-uri.js";
import { BASE_PREFIX } from "@haibun/core/lib/domains/protocol.js";
import { errorDetail } from "@haibun/core/lib/domains/util.js";

/** The environment variable that passes a run in a recording's container the project's directory on the host. */
const PROJECT_DIR_ENV = `${BASE_PREFIX}${HOST_PROJECT_DIR}`;

/** The folder the container's Dockerfile fills with the speech model. */
const SPEECH_DIR_OF_IMAGE = "/app/speech";

export type TCaptureOptions = {
	recreate: boolean;
	tts: boolean;
	capture: boolean;
	res: string;
	passEnv: string[] | undefined;
	cliEnv: string[] | undefined;
	featureFilter: string | undefined;
};

export const runContainer = (testToRun: string, includeDirs: string[], thisCaptureOptions: TCaptureOptions) => {
	try {
		const { composeEnvironment, utilDir, composeVolumes, projectDir } = getContainerSetup(thisCaptureOptions, includeDirs, testToRun);
		const captureDir = resolve(projectDir, "capture");
		if (!existsSync(captureDir)) {
			console.info("Creating capture directory");
			mkdirSync(captureDir, { recursive: true });
		}
		// The compose file states the project's .env values, so both are in a directory only this user can read.
		const workDir = mkdtempSync(join(tmpdir(), "haibun-vcapture-"));
		const tmpFile = join(workDir, "docker-compose.override.yml");
		const buildContextDir = join(workDir, "build-context");
		mkdirSync(buildContextDir);
		copyEndingIn(projectDir, ".json", buildContextDir);
		copyEndingIn(utilDir, ".sh", buildContextDir);
		const composeFile = `
services:
  haibun-recorder:
    build:
      context: ${buildContextDir}
      dockerfile: ${utilDir}/Dockerfile
    volumes:
${asYamlOptions(composeVolumes)}
    environment:
${asYamlOptions(composeEnvironment)}
`;
		writeFileSync(tmpFile, composeFile);
		console.info(`Building then starting vcapture container using ${utilDir}`);
		console.info(`Mounting directories:\n${composeVolumes.join("\n")}`);
		try {
			// docker receives each argument as it is, without a shell, so a path that holds a space or a metacharacter stays one argument.
			const args = ["compose", "-f", "docker-compose.yml", "-f", tmpFile, "up", ...(thisCaptureOptions.recreate ? ["--force-recreate", "--build"] : [])];
			console.info("building with: docker", args.join(" "));
			execFileSync("docker", args, { cwd: utilDir, stdio: "inherit", env: { ...shellEnvironment(), CURRENT_DIR: projectDir } });
		} finally {
			rmSync(workDir, { recursive: true, force: true });
		}
	} catch (error) {
		const stderr = error instanceof Error && "stderr" in error ? String(error.stderr ?? "") : "";
		console.error("Error:", stderr || errorDetail(error));
		process.exit(1);
	}
};

/** Copies each file of `dir` whose name ends in `ending` into `into`. */
function copyEndingIn(dir: string, ending: string, into: string): void {
	for (const name of readdirSync(dir).filter((entry) => entry.endsWith(ending))) copyFileSync(join(dir, name), join(into, name));
}

export function getContainerSetup(thisRunOptions: TCaptureOptions, includeDirs: string[], testToRun: string) {
	const utilDir = resolve(getPackageLocation(import.meta), "..", "..", "..", "vcapture");
	const projectDir = workspaceRoot;

	const envs = existsSync(`${projectDir}/.env`)
		? readFileSync(`${projectDir}/.env`, "utf8")
				.split("\n")
				.filter((l) => l.length > 0)
		: [];
	if (thisRunOptions.cliEnv) {
		envs.push(...thisRunOptions.cliEnv);
	}

	const haibunCliEnvc = envs.length > 0 ? `HAIBUN_ENV=${envs.join(",").replace(/,$/, "")} ` : "";
	const dirsToMount = [...includeDirs, "capture"];
	const composeVolumes = [`${projectDir}/capture:/app/capture`, `${projectDir}:/app/output`, ...dirsToMount.map((dir) => `${resolve(projectDir, dir)}:/app/${dir}`)];
	const flags = thisRunOptions.featureFilter ? ` -- ${thisRunOptions.featureFilter}` : "";
	const composeEnvironment = [
		"DISPLAY=:99",
		`RES=${thisRunOptions.res}`,
		`${PROJECT_DIR_ENV}=${projectDir}`,
		`COMMAND_TO_RECORD=${PROJECT_DIR_ENV}="${projectDir}" HAIBUN_LOG_LEVEL=log ${haibunCliEnvc} ${thisRunOptions.passEnv?.join(" ") || ""} npm run ${testToRun}${flags}`,
	];
	if (thisRunOptions.tts) {
		composeEnvironment.push(`HAIBUN_O_NARRATOR_SPEECH_DIR=${SPEECH_DIR_OF_IMAGE}`);
	}
	if (thisRunOptions.capture) {
		composeEnvironment.push('HAIBUN_O_NARRATOR_CAPTURE_START=["/app/capture-start.sh"]', 'HAIBUN_O_NARRATOR_CAPTURE_STOP=["/app/capture-stop.sh"]');
	}

	return { composeEnvironment, utilDir, composeVolumes, projectDir };
}

/** Returns `options` as the items of a YAML list, each a double-quoted string, as JSON writes one, so a value that holds a bracket, a
 *  quote or a colon stays one item. */
function asYamlOptions(options: string[]) {
	return options.map((o) => `      - ${JSON.stringify(o)}`).join("\n");
}

/** The exit code of a run that printed its usage: 0 for `--help`, 1 for arguments that are incomplete or wrong. */
export const HELP_EXIT = { asked: 0, refused: 1 } as const;

export function parseVCaptureArgs(args: string[], printHelp: (exitCode: number) => never) {
	const captureOptions: TCaptureOptions = { recreate: false, tts: false, cliEnv: undefined, capture: true, res: "1280x1024", passEnv: undefined, featureFilter: undefined };

	// Collect all non-flag arguments in order
	const positional: string[] = [];
	for (const arg of args) {
		if (arg.startsWith("--")) {
			const [what, ...v] = arg.split("=");
			const value = v.join("=");

			switch (what) {
				case "--recreate": {
					const recreateValue = value;
					captureOptions.recreate = recreateValue !== "false";
					break;
				}
				case "--tts": {
					const ttsValue = value;
					captureOptions.tts = ttsValue !== "false";
					break;
				}
				case "--no-capture": {
					const captureValue = value;
					captureOptions.capture = !(captureValue !== "false");
					break;
				}
				case "--feature-filter": {
					captureOptions.featureFilter = value;
					break;
				}
				case "--cli-env": {
					captureOptions.cliEnv = captureOptions.cliEnv ? [...captureOptions.cliEnv, value] : [value];
					break;
				}
				case "--pass-env": {
					captureOptions.passEnv = captureOptions.passEnv ? [...captureOptions.passEnv, value] : [value];
					break;
				}
				case "--res": {
					if (value && value.match(/^\d+x\d+$/)) {
						captureOptions.res = value;
					} else {
						console.error(`Missing or incorrect WxH value for --res: ${value}`);
						printHelp(HELP_EXIT.refused);
					}
					break;
				}
				case "--help":
					printHelp(HELP_EXIT.asked);
					break;
				default:
					console.error(`unknown -- arg ${arg}`);
					printHelp(HELP_EXIT.refused);
			}
		} else {
			positional.push(arg);
		}
	}
	const [testToRun, ...includeDirs] = positional;
	if (!testToRun || includeDirs.length === 0) printHelp(HELP_EXIT.refused);
	return { captureOptions, testToRun, includeDirs };
}
