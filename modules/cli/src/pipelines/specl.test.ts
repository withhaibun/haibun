import fs, { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { TSpecl } from "@haibun/core/lib/actuality.js";
import { dotenvOf } from "./specl.js";

/** A run's starting directory and a group's directory beside it, each with its `.env` file, under a temporary directory removed after the tests. */
const root = mkdtempSync(path.join(tmpdir(), "haibun-dotenv-"));
const started = path.join(root, "run");
const group = path.join(root, "tests-nextcloud");
mkdirSync(started, { recursive: true });
mkdirSync(group, { recursive: true });
writeFileSync(path.join(started, ".env"), "NC_URL=https://from-the-starting-directory\nEXAPP_ID=deployed\n");
writeFileSync(path.join(group, ".env"), "NC_URL=https://from-the-group\n");
afterAll(() => rmSync(root, { recursive: true, force: true }));

const config = (dotenv: boolean): TSpecl => ({ steppers: [], ...(dotenv ? { dotenv: true } : {}) }) as TSpecl;
const configOf = (dir: string): string => path.join(dir, "config.json");

describe("the .env files a run reads", () => {
	it("takes the values beside its config, which are the group's own, over the starting directory's", () => {
		expect(dotenvOf(config(true), started, configOf(group), fs)).toEqual({ NC_URL: "https://from-the-group", EXAPP_ID: "deployed" });
	});

	it("reads neither file where its configuration states no dotenv, as a run whose features name no service runs the same with or without them", () => {
		expect(dotenvOf(config(false), started, configOf(group), fs)).toEqual({});
	});

	it("reads the starting directory's file once where its config is that directory's own", () => {
		expect(dotenvOf(config(true), started, configOf(started), fs)).toEqual({ NC_URL: "https://from-the-starting-directory", EXAPP_ID: "deployed" });
	});
});
