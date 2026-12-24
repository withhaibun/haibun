/**
 * The secrets the settings of a run hold: its options, its variables, and what its config states of either. An option's declaration names the
 * secret texts of its value, and a variable's name marks its whole value.
 */
import { MODULE_OPTION_PREFIX } from "../../domains/protocol.js";
import type { TStepperOption, TStepperOptions } from "../domains/stepper.js";
import { isSecretName } from "../domains/secrets.js";
import { obscuredText } from "./obscured.js";

/** The secret texts `option` names in `value`. A text the value doesn't state isn't one, so a declaration obscures nothing else. */
const secretsIn = ({ secrets }: TStepperOption, value: string): string[] => (secrets === undefined ? [] : secrets(value).filter((text) => obscuredText(value, [text]) !== value));

/** The secret texts `moduleOptions` state, as `options`, each by its name in the environment, declare them. */
export const optionSecrets = (options: TStepperOptions, moduleOptions: Readonly<Record<string, string | undefined>>): string[] =>
	Object.entries(options).flatMap(([name, option]) => {
		const stated = moduleOptions[name];
		return stated === undefined ? [] : secretsIn(option, stated);
	});

/** The value of the setting `name` with each secret it holds obscured. A module option that `options` don't declare is obscured whole, since it can be the
 *  credential of a stepper the config doesn't list. */
export function obscuredSetting(options: TStepperOptions, name: string, value: string): string {
	const option = options[name];
	if (option !== undefined) return obscuredText(value, secretsIn(option, value));
	return isSecretName(name) || name.startsWith(MODULE_OPTION_PREFIX) ? obscuredText(value, [value]) : value;
}
