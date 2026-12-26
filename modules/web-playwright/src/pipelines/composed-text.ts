/** An element's text as the page composes it: the one read of it, for a line's `.text`, its comparison and a fault's cause. */
import type { TPropertyOperator } from "@haibun/core/lib/domains/domain-definition.js";
import type { TTextVerdict } from "../domains/web-playwright.js";

/** What a text is compared with at the page: a glob is stated as its expression. */
type TStatedText = { operator: TPropertyOperator; expected: string };

/** Runs at the page. Reads the element's text as the page composes it, and compares it with `stated`: the text of an open shadow tree stands in
 *  place of its host's children, a slot's text is what is assigned to it or else its own, and a style or a script within the element is no text of it.
 *  A closed shadow tree can't be read, so its host's text is its children's. The text itself crosses to Node only where nothing is stated. */
export function composedText(element: Node, stated: TStatedText | undefined): TTextVerdict & { text?: string } {
	const within = (nodes: Iterable<Node>): string => Array.from(nodes, textOf).join("");
	const childrenOf = (node: Node): Iterable<Node> => {
		if (node instanceof Element && node.shadowRoot !== null) return node.shadowRoot.childNodes;
		const assigned = node instanceof HTMLSlotElement ? node.assignedNodes() : [];
		return assigned.length > 0 ? assigned : node.childNodes;
	};
	const textOf = (node: Node): string => {
		if (node instanceof Text) return node.data;
		return node instanceof Element && !node.matches("style, script") ? within(childrenOf(node)) : "";
	};
	const text = within(childrenOf(element));
	const byteLength = new TextEncoder().encode(text).length;
	if (stated === undefined) return { holds: true, byteLength, text };
	const { operator, expected } = stated;
	return { holds: operator === "eq" ? text === expected : operator === "contains" ? text.includes(expected) : new RegExp(expected, "s").test(text), byteLength };
}

/** What evaluates at an element of a page: a locator's first element, or an element's handle. */
type TAtElement = { evaluate(read: typeof composedText, stated: undefined): Promise<{ text?: string }> };

/** Returns the text of `element` as the page composes it. */
export async function readText(element: TAtElement): Promise<string> {
	const { text } = await element.evaluate(composedText, undefined);
	if (text === undefined) throw new Error("a read of an element's text returned none, though it stated nothing to compare it with");
	return text;
}
