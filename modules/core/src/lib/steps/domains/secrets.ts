/**
 * How a secret's value is stated in a message, an event or a record: as the obscured value, which doesn't reveal it.
 */

/** The text that stands in place of a secret's value. */
export const OBSCURED_VALUE = "[o̴b̵s̵c̷u̶r̸e̵d̵]";

/** The `secrets` of an option whose whole value is secret, such as an API key. */
export const wholeValue = (value: string): readonly string[] => [value];

/** Whether a variable's name marks its value secret. */
export const isSecretName = (name: string): boolean => /(password|secret)/i.test(name);
