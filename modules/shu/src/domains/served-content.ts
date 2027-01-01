/** What a page states before, or without, its scripts: its title, where it has one of its own, and markup that the server escaped. */
export type TServedContent = { readonly title?: string; readonly html: string };
