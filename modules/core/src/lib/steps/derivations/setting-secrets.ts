/**
 * The secrets the settings of a run hold: its options, its environment and its variables. An option's declaration names the secret texts of its value. A setting that no option declares is judged by
 * its name, broadly, since a person names a setting of their own as they like and nothing says what it holds.
 */
import { MODULE_OPTION_PREFIX } from "../../domains/protocol.js";
import type { TOptionDeclaration, TDeclaredOptions } from "../domains/stepper.js";
import { isSecretUndeclared, soughtTexts, textsOfSecret } from "../domains/secrets.js";
import { obscuredText } from "./obscured.js";

/** The secret texts `option` names in `value`. A text the value doesn't state isn't one, so a declaration obscures nothing else. */
const secretsIn = ({ secrets }: TOptionDeclaration, value: string): string[] =>
	secrets === undefined ? [] : secrets(value).filter((text) => obscuredText(value, [text]) !== value);

/** The secret texts that `settings` state, each by its name in the environment, as `options` declare them, or as its name marks one that they don't declare. They are the texts to obscure wherever
 *  a run states them. */
export const settingSecrets = (options: TDeclaredOptions, settings: Readonly<Record<string, string | undefined>>): string[] =>
	soughtTexts(
		Object.entries(settings).flatMap(([name, value]) => {
			if (value === undefined) return [];
			const option = options[name];
			if (option !== undefined) return secretsIn(option, value);
			return isSecretUndeclared(name, value) ? textsOfSecret(value) : [];
		}),
	);

/** The value of the setting `name` with each secret it holds obscured. A module option that `options` don't declare is obscured whole, since it can be the
 *  credential of a stepper the config doesn't list. */
export function obscuredSetting(options: TDeclaredOptions, name: string, value: string): string {
	const option = options[name];
	if (option !== undefined) return obscuredText(value, secretsIn(option, value));
	return isSecretUndeclared(name, value) || name.startsWith(MODULE_OPTION_PREFIX) ? obscuredText(value, [value]) : value;
}
