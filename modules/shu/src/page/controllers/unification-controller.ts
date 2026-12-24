/**
 * The unification a view shows, as a read that follows actuality: the view opens it, and it is read again in its turn among the page's live
 * reads as a record of a type it states is written, as a step ends, and as the event stream opens again after a break. A follower is sent the
 * writes its read level allows, so a page that reads public records alone follows those, whichever step writes them.
 */
import type { ReactiveControllerHost } from "lit";
import type { TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import { noteActualityFeature } from "../client-cache/controllers/device-controller.js";
import { unificationKeeping, unificationReads } from "../derivations/unification-read.js";
import { getConcernCatalog } from "./catalog-controller.js";
import { hasConduit } from "./conduit-controller.js";
import { LoadController } from "./load-controller.js";
import { unificationRead } from "./read-controller.js";
import { TypeChangesController } from "./type-changes-controller.js";

const NO_TYPES: ReadonlySet<string> = new Set();

export class UnificationController extends LoadController<TUnification> {
	/** `asOf` returns the step the view shows the unification as of, or undefined for the unification as it is now. */
	constructor(host: ReactiveControllerHost, asOf: () => string | undefined) {
		super(host, async (signal) => {
			const read = await unificationRead(asOf(), signal);
			return read.ok ? { ok: true, value: this.#noted(read.value) } : read;
		});
		new TypeChangesController(
			host,
			() => this.#followed(),
			() => this.reread(),
		);
	}

	/** Reads the unification. A page without a conduit, a standalone HTML before the page starts, has no site to read, and the view stays on
	 *  its prompt until it is given one. */
	open(): void {
		if (hasConduit()) void this.run();
	}

	/** Shows `unification`, which a step's products carry. */
	show(unification: TUnification): void {
		const noted = this.#noted(unification);
		if (noted !== this.page) this.hold(noted);
	}

	/** Notes the actuality the unification is of, whose facts the view shows, so a fact's step opens there, and returns it with each term
	 *  the view holds unchanged kept as the view holds it. */
	#noted(read: TUnification): TUnification {
		noteActualityFeature(read.actuality);
		return unificationKeeping(this.page, read);
	}

	/** The types whose changes change what the view shows: none before it opens, every type during its first read, which hasn't stated its
	 *  types, and then those the unification states it reads. */
	#followed(): ReadonlySet<string> {
		if (this.pending) return NO_TYPES;
		const { persisted } = getConcernCatalog();
		return this.running ? new Set(Object.keys(persisted)) : unificationReads(this.page?.requirementClasses ?? [], persisted);
	}
}
