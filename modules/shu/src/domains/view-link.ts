/** What the step that shows a view takes and returns: the view's title, the parameters of the address it states of the view, and its product, the
 *  address that opens the view at what the step stated of it, which the page follows. */
import * as z from "zod";

/** The domain of a view's title, which its declaration states as its summary and a step names it by. */
export const DOMAIN_VIEW_TITLE = "shu-view-title";
export const ViewTitleSchema = z.string().min(1);

/** The domain of what an address states of a view: its parameters as a link's query writes them, such as `g-layout=globe&g-focus=Note:n1`. */
export const DOMAIN_VIEW_ADDRESS = "shu-view-address";
export const ViewAddressSchema = z.string().min(1);

/** The domain of the address a step returns for the view it opens. */
export const DOMAIN_VIEW_LINK = "shu-view-link";
export const ViewLinkSchema = z.looseObject({ href: z.string().min(1).describe("The address that opens the view, on the page that shows it") });

declare module "@haibun/core/lib/domains/domains.js" {
	interface DomainTypes {
		[DOMAIN_VIEW_TITLE]: z.output<typeof ViewTitleSchema>;
		[DOMAIN_VIEW_ADDRESS]: z.output<typeof ViewAddressSchema>;
		[DOMAIN_VIEW_LINK]: z.output<typeof ViewLinkSchema>;
	}
}
