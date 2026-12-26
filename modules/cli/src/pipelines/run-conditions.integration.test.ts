/** Tests that a supervisor reads the sign-in of a child's web server from what the child reads: its shell, its .env file and its config. */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BASIC_AUTH_OPTION } from "@haibun/core/lib/domains/basic-auth.js";
import { testTempDir } from "@haibun/core/lib/test/temp-dir.js";
import { supervisorPorts } from "../root.js";
import { serverOf } from "./run-conditions.js";
import { RunConfig } from "./run-command.js";
import { DOTENV } from "@haibun/core/lib/domains/protocol.js";
import { ConfigReader } from "./specl.js";

const USER = { username: "keiko", password: "tampopo" };
const LISTED = `${USER.username}:${USER.password}`;

describe("the sign-in of a run's web server", () => {
	it.each<[string, { config?: Record<string, unknown>; dotenv?: string; env?: NodeJS.ProcessEnv }]>([
		["the shell", { env: { [BASIC_AUTH_OPTION]: LISTED } }],
		["the .env file of a config that states dotenv", { config: { dotenv: true }, dotenv: `${BASIC_AUTH_OPTION}=${LISTED}` }],
		["the config's env", { config: { env: { [BASIC_AUTH_OPTION]: LISTED } } }],
		["the config's module options", { config: { moduleOptions: { [BASIC_AUTH_OPTION]: LISTED } } }],
	])("is read from %s, as a run of it does", (_from, { config, dotenv, env }) => {
		const dir = testTempDir("sign-in-");
		const at = join(dir, "config.json");
		writeFileSync(at, JSON.stringify({ steppers: [], ...config }));
		if (dotenv !== undefined) writeFileSync(join(dir, DOTENV), dotenv);
		const run = new RunConfig(supervisorPorts.fs, new ConfigReader(supervisorPorts.fs).ofBases([at]), dir);
		expect(serverOf(run, env === undefined ? {} : env).user).toMatchObject(USER);
	});
});
