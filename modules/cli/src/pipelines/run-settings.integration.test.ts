// Tests that the digests a verification states of a run's settings don't tell one secret from another, wherever the shell, the .env file or the config states it.
import { OPTION_CATEGORY } from "@haibun/core/lib/domains/base-options.js";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AStepper, declareSteps } from "@haibun/core/lib/astepper.js";
import { getStepperOptionName, stringOrError } from "@haibun/core/lib/domains/util.js";
import { verificationOf } from "../adapters/actualities.js";
import { fileSystem } from "../adapters/processes.js";
import { cliPorts } from "../root.js";
import { aCheckout } from "../test/recorded-runs.js";
import { runCommandOf, runStartOf } from "./run-command.js";
import { DOTENV } from "@haibun/core/lib/domains/protocol.js";

class SignsInStepper extends AStepper {
	description = "Signs in to a service.";
	steps = declareSteps({});
	options = {
		SIGN_IN: {
			base: OPTION_CATEGORY.run,
			desc: "The user and the password, as user:password",
			parse: stringOrError,
			secrets: (value: string) => [value.slice(value.indexOf(":") + 1)],
		},
	};
}
const SIGN_IN = getStepperOptionName(SignsInStepper, "SIGN_IN");

type TSettings = { shell?: Record<string, string>; dotenv?: Record<string, string>; config?: Record<string, unknown> };

/** The digests a run's verification states of `settings`: the key of its conditions, and the one its backgrounds' lines are held under. */
async function digestsUnder({ shell, dotenv, config }: TSettings): Promise<{ conditions: string; backgrounds: string | undefined }> {
	const { dir, config: file } = aCheckout(["features/a.feature"]);
	mkdirSync(path.join(dir, "backgrounds"));
	writeFileSync(path.join(dir, "backgrounds/common.feature.ts"), 'export const backgrounds = { Common: ["given state as \\"ready\\""] };\n');
	writeFileSync(file, JSON.stringify({ steppers: [], bases: ["."], dotenv: true, ...config }));
	const stated = Object.entries(dotenv === undefined ? {} : dotenv).map(([name, value]) => `${name}=${value}\n`);
	writeFileSync(path.join(dir, DOTENV), stated.join(""));
	const ports = { ...cliPorts(), steppers: () => Promise.resolve([SignsInStepper]) };
	const { verificationInput } = await runStartOf(runCommandOf([file], dir, fileSystem), shell === undefined ? {} : shell, ports);
	const read = verificationInput === undefined ? undefined : await verificationOf(verificationInput);
	if (read === undefined) throw new Error("the command states no verification");
	return { conditions: read.conditions, backgrounds: read.backgrounds?.options };
}

describe("the digests a verification states of a run's settings", () => {
	it.each<[string, (secret: string) => TSettings]>([
		["an option in the shell", (secret) => ({ shell: { [SIGN_IN]: `keiko:${secret}` } })],
		["an option in the .env file", (secret) => ({ dotenv: { [SIGN_IN]: `keiko:${secret}` } })],
		["an option in the config", (secret) => ({ config: { moduleOptions: { [SIGN_IN]: `keiko:${secret}` } } })],
		["an option of a stepper the run doesn't load", (secret) => ({ shell: { HAIBUN_O_ANOTHERSTEPPER_KEY: secret } })],
		["a variable named as a secret in the .env file", (secret) => ({ dotenv: { dbPassword: secret } })],
		["a variable named as a secret in the config", (secret) => ({ config: { env: { dbPassword: secret } } })],
		["a variable named as a secret that the shell passes", (secret) => ({ shell: { HAIBUN_ENV: `dbPassword=${secret}` } })],
		["a variable named as a secret that the .env file passes", (secret) => ({ dotenv: { HAIBUN_ENV: `dbPassword=${secret}` } })],
		["a variable named as a secret that the config passes", (secret) => ({ config: { options: { ENV: `dbPassword=${secret}` } } })],
	])("are the same for each secret of %s, and others where it isn't set", async (_, stated) => {
		const [first, second, unset] = [await digestsUnder(stated("7319")), await digestsUnder(stated("8420")), await digestsUnder({})];
		expect(second).toEqual(first);
		expect(first).not.toEqual(unset);
	});

	it("tell apart two values of an option that differ outside its secret", async () => {
		const [keiko, tampopo] = [await digestsUnder({ shell: { [SIGN_IN]: "keiko:7319" } }), await digestsUnder({ shell: { [SIGN_IN]: "tampopo:7319" } })];
		expect(tampopo.conditions).not.toBe(keiko.conditions);
		expect(tampopo.backgrounds).not.toBe(keiko.backgrounds);
	});
});
