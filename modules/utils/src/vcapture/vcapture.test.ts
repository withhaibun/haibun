import { describe, it, expect } from "vitest";

import { getContainerSetup, parseVCaptureArgs, TCaptureOptions } from "./adapters/vcapture.js";

/** Each of these invocations is complete, so printing help, which exits, is a fault. */
const printHelp = (exitCode: number): never => {
	throw Error(`printed help, exit code ${exitCode}`);
};

describe("parseArgs", () => {
	it("does not parse pass-env using next arg", () => {
		const args = ["--pass-env", "M1=1,M2=2", "dir1"];
		const { captureOptions, testToRun } = parseVCaptureArgs(args, printHelp);
		expect(captureOptions.passEnv).toEqual([""]);
		expect(testToRun).toBe("M1=1,M2=2");
	});
	it("should parse pass-env using =", () => {
		const args = ["--pass-env=M1=1,M2=2", "testToRun", "dir1"];
		const { captureOptions } = parseVCaptureArgs(args, printHelp);
		expect(captureOptions.passEnv).toEqual(["M1=1,M2=2"]);
	});

	it("should parse res using =", () => {
		const args = ["--res=1280x720", "testToRun", "dir1"];
		const { captureOptions } = parseVCaptureArgs(args, printHelp);
		expect(captureOptions.res).toBe("1280x720");
	});
	it("should get test to run and includeDirs", () => {
		const args = ["testToRun", "dir1", "dir2"];
		const { testToRun, includeDirs } = parseVCaptureArgs(args, printHelp);
		expect(testToRun).toBe("testToRun");
		expect(includeDirs).toEqual(["dir1", "dir2"]);
	});
	it("handles flags and args", () => {
		const args = ["--recreate", "--no-capture", "testToRun", "dir1", "dir2"];
		const { testToRun, includeDirs, captureOptions } = parseVCaptureArgs(args, printHelp);
		expect(testToRun).toBe("testToRun");
		expect(includeDirs).toEqual(["dir1", "dir2"]);
		expect(captureOptions.recreate).toBe(true);
		expect(captureOptions.capture).toBe(false);
		expect(captureOptions.tts).toBe(false);
		expect(captureOptions.passEnv).toBe(undefined);
	});
	it("handles flags at the end", () => {
		const args = ["testToRun", "dir1", "--recreate", "--pass-env=HAIBUN_STAY=failure"];
		const { testToRun, includeDirs, captureOptions } = parseVCaptureArgs(args, printHelp);
		expect(testToRun).toBe("testToRun");
		expect(includeDirs).toEqual(["dir1"]);
		expect(captureOptions.recreate).toBe(true);
		expect(captureOptions.tts).toBe(false);
		expect(captureOptions.passEnv).toEqual(["HAIBUN_STAY=failure"]);
	});
	it("handles mixed flags", () => {
		const args = ["--tts", "testToRun", "dir1", "--recreate", "--pass-env=HAIBUN_STAY=failure"];
		const { testToRun, includeDirs, captureOptions } = parseVCaptureArgs(args, printHelp);
		expect(testToRun).toBe("testToRun");
		expect(includeDirs).toEqual(["dir1"]);
		expect(captureOptions.recreate).toBe(true);
		expect(captureOptions.tts).toBe(true);
		expect(captureOptions.passEnv).toEqual(["HAIBUN_STAY=failure"]);
	});
	it("handles multiple passEnv", () => {
		const args = ["--pass-env=HAIBUN_STAY=failure", "--pass-env=HAIBUN_ENV=foo=bar,wut=wow", "testToRun", "dir1"];
		const { captureOptions } = parseVCaptureArgs(args, printHelp);
		expect(captureOptions.passEnv).toEqual(["HAIBUN_STAY=failure", "HAIBUN_ENV=foo=bar,wut=wow"]);
	});
	it("handles cli-env", () => {
		const args = ["--cli-env=foo=bar,wut=wow", "testToRun", "dir1"];
		const { captureOptions } = parseVCaptureArgs(args, printHelp);
		expect(captureOptions.cliEnv).toEqual(["foo=bar,wut=wow"]);
	});
});

describe("getComposeEnvironment", () => {
	const testToRun = "testToRun";
	const includeDirs = ["dir1", "dir2"];
	const protoRunOptions: TCaptureOptions = { recreate: false, tts: false, capture: true, passEnv: undefined, cliEnv: undefined, res: "1280x1024", featureFilter: undefined };
	it("should handle passEnv and cliEnv", () => {
		const captureOptions: TCaptureOptions = { ...protoRunOptions, ...{ cliEnv: ["foo=bar,wut=wow"] }, ...{ passEnv: ["HAIBUN_STAY=failure"] } };
		const { composeEnvironment, projectDir } = getContainerSetup(captureOptions, includeDirs, testToRun);
		const command = composeEnvironment.find((e) => e.startsWith("COMMAND_TO_RECORD="));
		const escapedProjectDir = RegExp.escape(projectDir);
		expect(command).toMatch(
			new RegExp(`COMMAND_TO_RECORD=HAIBUN_HOST_PROJECT_DIR="${escapedProjectDir}" HAIBUN_LOG_LEVEL=log HAIBUN_ENV=foo=bar,wut=wow\\s+HAIBUN_STAY=failure npm run testToRun`),
		);
	});
	it("should handle multiple passEnv and cliEnv", () => {
		const captureOptions: TCaptureOptions = { ...protoRunOptions, ...{ cliEnv: ["foo=bar,wut=wow", "moo=cow,miaow=cat"] }, ...{ passEnv: ["HAIBUN_STAY=failure", "A=B"] } };
		const { composeEnvironment, projectDir } = getContainerSetup(captureOptions, includeDirs, testToRun);
		const command = composeEnvironment.find((e) => e.startsWith("COMMAND_TO_RECORD="));
		const escapedProjectDir = RegExp.escape(projectDir);
		expect(command).toMatch(
			new RegExp(
				`COMMAND_TO_RECORD=HAIBUN_HOST_PROJECT_DIR="${escapedProjectDir}" HAIBUN_LOG_LEVEL=log HAIBUN_ENV=foo=bar,wut=wow,moo=cow,miaow=cat\\s+HAIBUN_STAY=failure A=B npm run testToRun`,
			),
		);
	});
	it("names the speech model's folder to the narrator where a recording is spoken", () => {
		const speechDir = (tts: boolean) =>
			getContainerSetup({ ...protoRunOptions, tts }, includeDirs, testToRun).composeEnvironment.filter((e) => e.startsWith("HAIBUN_O_NARRATOR_SPEECH_DIR="));
		expect(speechDir(true)).toEqual(["HAIBUN_O_NARRATOR_SPEECH_DIR=/app/speech"]);
		expect(speechDir(false)).toEqual([]);
	});
	it("should handle feature-flag", () => {
		const captureOptions = { ...protoRunOptions, featureFilter: "foo" };
		const { composeEnvironment, projectDir } = getContainerSetup(captureOptions, includeDirs, testToRun);
		const command = composeEnvironment.find((e) => e.startsWith("COMMAND_TO_RECORD="));
		const escapedProjectDir = RegExp.escape(projectDir);
		expect(command).toMatch(new RegExp(`COMMAND_TO_RECORD=HAIBUN_HOST_PROJECT_DIR="${escapedProjectDir}" HAIBUN_LOG_LEVEL=log\\s+npm run testToRun -- foo`));
	});
});
