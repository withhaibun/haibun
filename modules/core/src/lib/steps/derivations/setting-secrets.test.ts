import { describe, expect, it } from "vitest";
import type { TStepperOptions } from "../domains/stepper.js";
import { OBSCURED_VALUE, wholeValue } from "../domains/secrets.js";
import { MODULE_OPTION_PREFIX } from "../../domains/protocol.js";
import { obscuredSetting, optionSecrets } from "./setting-secrets.js";

const parse = (result: string) => ({ result });
const [KEY, SIGN_IN, STORE] = ["KEY", "SIGN_IN", "STORE"].map((name) => `${MODULE_OPTION_PREFIX}SAMPLE_${name}`) as [string, string, string];
const OPTIONS: TStepperOptions = {
	[KEY]: { desc: "a key", parse, secrets: wholeValue },
	[SIGN_IN]: { desc: "a user and a password", parse, secrets: (value) => ["", "a text of another value", ...value.split(":").slice(1)] },
	[STORE]: { desc: "a directory", parse },
};

describe("the secrets a run's settings hold", () => {
	it("are the texts a declaration names in the value its option states, without an empty text or one the value doesn't state", () => {
		expect(optionSecrets(OPTIONS, { [KEY]: "sk-1", [SIGN_IN]: "keiko:tampopo", [STORE]: "graph" })).toEqual(["sk-1", "tampopo"]);
		expect(optionSecrets(OPTIONS, { [KEY]: "", [SIGN_IN]: "keiko:" }), "an empty value").toEqual([]);
		expect(optionSecrets(OPTIONS, {}), "an option that isn't set").toEqual([]);
	});

	it.each([
		["an option's secret, with the rest of its value readable", SIGN_IN, "keiko:tampopo", `keiko:${OBSCURED_VALUE}`],
		["an option that declares no secret", STORE, "graph", "graph"],
		["an option no declaration names, whole", `${MODULE_OPTION_PREFIX}ANOTHER_KEY`, "sk-1", OBSCURED_VALUE],
		["a variable its name marks secret, whole", "dbPassword", "tampopo", OBSCURED_VALUE],
		["another variable", "place", "tampopo", "tampopo"],
		["an empty value", "dbPassword", "", ""],
	])("are obscured in the text of a setting: %s", (_, name, value, stated) => {
		expect(obscuredSetting(OPTIONS, name, value)).toBe(stated);
	});
});
