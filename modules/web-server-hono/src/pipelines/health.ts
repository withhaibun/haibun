/**
 * Whether the instance can serve, as a supervisor or a proxy reads it at an address that asks for no sign-in. The address states that alone: why it can't is a verdict of the deployment's
 * requirements, which a reader with a permission reads.
 */
import type { TClock } from "@haibun/core/lib/actuality/ports.js";
import type { TServesFrom } from "@haibun/core/lib/steps/domains/serves-from.js";

/** How long what the instance serves from has to respond. */
const RESPONDS_WITHIN_MS = 5_000;
/** How long one reading is served, so the requests of any number of visitors read the store once in that time. */
const READING_HELD_MS = 1_000;

export const SERVES_SAID = "This instance can serve.";
export const SERVES_NOT_SAID = "This instance can't serve now.";

export class Health {
	#reading: { readonly at: number; readonly serves: Promise<boolean> } | undefined;

	constructor(
		private readonly from: () => readonly TServesFrom[],
		private readonly clock: Pick<TClock, "now" | "after">,
	) {}

	/** Whether everything the instance serves from responds. */
	serves(): Promise<boolean> {
		const now = this.clock.now();
		if (this.#reading === undefined || now - this.#reading.at >= READING_HELD_MS) this.#reading = { at: now, serves: this.#read() };
		return this.#reading.serves;
	}

	async #read(): Promise<boolean> {
		let cancel = (): void => undefined;
		const late = new Promise<false>((resolve) => {
			cancel = this.clock.after(RESPONDS_WITHIN_MS, () => resolve(false), false);
		});
		const responding = Promise.all(this.from().map(async (one) => await one.responds())).then(
			() => true,
			() => false,
		);
		return await Promise.race([responding, late]).finally(() => cancel());
	}
}
