/**
 * The values that the sub-searches of a view's types offer, read once for each type the view offers. A read that is refused is reported, and the view offers the type's written expression alone.
 */
import type { ReactiveControllerHost } from "lit";
import { errorDetail } from "@haibun/core/lib/domains/util.js";
import { hasUsableSelectValues, setSelectValues } from "./catalog-controller.js";
import { reportToRun } from "./client-log-controller.js";
import { selectValuesFor } from "./read-controller.js";

export class SubSearchValuesController {
	readonly #requested = new Set<string>();

	constructor(private readonly host: ReactiveControllerHost & Element) {}

	/** Reads the values the fields of each of `types` take, where the page doesn't hold them and the view hasn't read them. */
	offer(types: readonly string[]): void {
		for (const type of types) {
			if (this.#requested.has(type) || hasUsableSelectValues(type)) continue;
			this.#requested.add(type);
			void this.#read(type);
		}
	}

	async #read(type: string): Promise<void> {
		try {
			setSelectValues(type, await selectValuesFor(type));
			this.host.requestUpdate();
		} catch (err) {
			reportToRun("warn", this.host.localName, "the sub-searches' values were not read", { error: errorDetail(err) });
		}
	}
}
