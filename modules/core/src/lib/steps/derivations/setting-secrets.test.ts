import { describe, expect, it } from "vitest";
import type { TDeclaredOptions } from "../domains/stepper.js";
import { isSecretUndeclared, OBSCURED_VALUE, wholeValue } from "../domains/secrets.js";
import { MODULE_OPTION_PREFIX } from "../../domains/protocol.js";
import { obscuredSetting, settingSecrets } from "./setting-secrets.js";

const parse = (result: string) => ({ result });
const [KEY, SIGN_IN, STORE] = ["KEY", "SIGN_IN", "STORE"].map((name) => `${MODULE_OPTION_PREFIX}SAMPLE_${name}`) as [string, string, string];
const OPTIONS: TDeclaredOptions = {
	[KEY]: { desc: "a key", parse, secrets: wholeValue },
	[SIGN_IN]: { desc: "a user and a password", parse, secrets: (value) => ["", "a text of another value", ...value.split(":").slice(1)] },
	[STORE]: { desc: "a directory", parse },
};

describe("the secrets a run's settings hold", () => {
	it("are the texts a declaration names in the value its option states, without an empty text or one the value doesn't state", () => {
		expect(settingSecrets(OPTIONS, { [KEY]: "sk-1", [SIGN_IN]: "keiko:tampopo", [STORE]: "graph" })).toEqual(["sk-1", "tampopo"]);
		expect(settingSecrets(OPTIONS, { [KEY]: "", [SIGN_IN]: "keiko:" }), "an empty value").toEqual([]);
		expect(settingSecrets(OPTIONS, {}), "an option that isn't set").toEqual([]);
	});

	it("are by its name those of a setting that no option declares, where a declared setting of such a name states what it holds", () => {
		const declared: TDeclaredOptions = { HAIBUN_SITE_KEY: { desc: "the site's name", parse } };
		expect(settingSecrets(declared, { HAIBUN_SITE_KEY: "harbour", ENCRYPTION_KEY: "amber", OPENAI_KEY: "basalt" })).toEqual(["amber", "basalt"]);
	});

	it("leave out a text of one or two characters, which other texts hold", () => {
		expect(settingSecrets(OPTIONS, { [KEY]: "ab", PRESS_KEY: "a", ENCRYPTION_KEY: "abc" })).toEqual(["abc"]);
	});

	it.each([
		["GOOGLE_CREDENTIALS", "amber", true],
		["signingKeys", "amber", true],
		["KEY_DIRECTORY", "amber", false],
		["OWNER_KEYS", "did:key:z6MkOne, did:web:remote.example", false],
		["OWNER_KEYS", "did:key:z6MkOne,amber", true],
		["API_KEY", "did:key:z6MkOne", true],
	])("are judged by the name %s and the value %s where no option declares it: %s", (name, value, secret) => {
		expect(isSecretUndeclared(name, value)).toBe(secret);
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
