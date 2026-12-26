/** The ports of an accessibility check: axe run in a page, and the store that holds its assertions. */
import type { Page } from "playwright";
import type { AxeResults } from "axe-core";
import type { IQuadStore } from "@haibun/core/lib/steps/ports.js";
import type { TClock } from "@haibun/core/lib/actuality/ports.js";

/** axe run in a page: its results over the page's document. */
export type TAxe = { results(page: Page): Promise<AxeResults> };

/** A read of the browser's page, which returns nothing of a page that may not be read. */
export type TReadsPage = <T>(read: (page: Page) => Promise<T>) => Promise<T>;

/** The store an assertion is written to, and the clock that dates it. */
export type TEarlPorts = { store: Pick<IQuadStore, "writeMany" | "versionOf" | "readRecords">; clock: TClock };
