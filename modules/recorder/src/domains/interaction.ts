export interface TClickInteraction {
	type: "click";
	tagName: string;
	text?: string;
	ariaLabel?: string;
	role?: string;
	name?: string;
	id?: string;
	href?: string;
	placeholder?: string;
}

/** How a field a person changed is found. */
interface TChangedField {
	name?: string;
	placeholder?: string;
	label?: string;
	ariaLabel?: string;
	id?: string;
}

export interface TInputInteraction extends TChangedField {
	type: "input";
	value: string;
}

/** A change of a field that takes a password. The page keeps its value. */
export interface TSecretInputInteraction extends TChangedField {
	type: "secret input";
}

interface TNavigationInteraction {
	type: "navigation";
	url: string;
}

interface TKeypressInteraction {
	type: "keypress";
	key: string;
}

export type TInteraction = TClickInteraction | TInputInteraction | TSecretInputInteraction | TNavigationInteraction | TKeypressInteraction;

/** An interaction a recording captured, when it captured it, and the lines that reproduce it. */
export interface TRecordedInteraction {
	timestamp: number;
	interaction: TInteraction;
	lines: string[];
}
