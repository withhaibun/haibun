/**
 * The address that opens a view at what a step states of it. A view's declaration names the parameters of the page's address that it reads
 * (`ui.address`), and an address stated for the view states those alone, so a step, a link and a saved line open the same view by one address.
 */
import { fieldRefusal } from "@haibun/core/lib/domains/refusal-terms.js";
import { refusalError } from "@haibun/core/lib/rpc-wire.js";
import * as z from "zod";
import { RouteStateSchema } from "../page/domains/route.js";
import { malformedCause, statedByQuery } from "../page/derivations/address.js";
import { paneHref } from "../page/derivations/pane-kinds.js";

/** A view as a step names it: its title, the component that draws it, and the parameters of the address it reads. */
export type TAddressedView = { title: string; component: string; reads: readonly string[] };

/** The field of a step that states what its view shows, as the parameters of an address. */
export const VIEW_ADDRESS_FIELD = "address";
/** The issue of an address that states a parameter its view doesn't read, and of one that states a value its parameter doesn't take. */
export const VIEW_ADDRESS_ISSUE = { unread: "states a parameter the view doesn't read", malformed: "states a value its parameter doesn't take" } as const;

/** States that `view` doesn't read the parameters `unread`, with the parameters it reads. */
export const unreadSaid = ({ title, reads }: TAddressedView, unread: readonly string[]): string =>
	`${title} doesn't read ${unread.join(", ")}. It reads ${reads.length === 0 ? "no parameter of the address" : reads.join(", ")}.`;

/** States each parameter of `reads` with what it does and the values it takes, as the schema of the page's address declares them, so a caller that hasn't seen the page reads what an address may state. */
export function addressSaid(reads: TAddressedView["reads"]): string {
	const { properties = {} } = z.toJSONSchema(RouteStateSchema, { io: "input" });
	return reads
		.map((name) => {
			const declared = properties[name];
			const said = typeof declared === "object" ? declared : {};
			const values = [said, ...(said.anyOf ?? [])].flatMap((form) => (typeof form === "object" && form.enum !== undefined ? form.enum : []));
			return `\`${name}\`: ${said.description}${values.length === 0 ? "" : ` (${values.join(", ")})`}`;
		})
		.join(". ");
}

/** Returns the address that opens `view` at what `stated` states, the parameters of an address as a link's query writes them. Refuses a parameter
 *  the view doesn't read, with those it reads, and a value its parameter doesn't take. */
export function viewHref(view: TAddressedView, stated: string): string {
	const unread = [...new Set(new URLSearchParams(stated).keys())].filter((name) => !view.reads.includes(name));
	if (unread.length > 0) throw refusalError(fieldRefusal(VIEW_ADDRESS_FIELD, VIEW_ADDRESS_ISSUE.unread), unreadSaid(view, unread));
	const { patch, malformed } = statedByQuery(stated);
	if (malformed.length > 0) throw refusalError(fieldRefusal(VIEW_ADDRESS_FIELD, VIEW_ADDRESS_ISSUE.malformed), malformedCause(malformed));
	return paneHref({ paneType: "component", tag: view.component, label: view.title }, patch);
}
