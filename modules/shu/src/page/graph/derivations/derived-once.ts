/**
 * A derivation whose last result is held for as long as it is asked of the same input. A view reads what it derives from its whole picture
 * many times within a repaint, once for each record it states, and the picture is a new object only at a repaint.
 */

/** Returns `derive` as a call that derives again only where an input isn't the one of the last call, by identity. */
export function derivedOnce<TInputs extends readonly unknown[], T>(derive: (...inputs: TInputs) => T): (...inputs: TInputs) => T {
	let held: { inputs: TInputs; result: T } | undefined;
	return (...inputs) => {
		if (held === undefined || inputs.some((input, at) => input !== held?.inputs[at])) held = { inputs, result: derive(...inputs) };
		return held.result;
	};
}
