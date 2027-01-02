/**
 * The unification a view shows, as a read that follows actuality: the view opens it, and it is read again in its turn among the page's live
 * reads as a record of a type it states is written, as a step ends, and as the event stream opens again after a break. A follower is sent the
 * writes its read level allows, so a page that reads unrestricted records alone follows those, whichever step writes them.
 */
import type { ReactiveControllerHost } from "lit";
import { OUTCOME, outcomeAddress, type TReachedOutcome } from "@haibun/core/lib/domains/holdings.js";
import type { TUnification } from "@haibun/core/lib/domains/goal-resolution.js";
import type { TStepDefinition } from "@haibun/core/lib/step-discovery.js";
import { noteActualityFeature } from "../client-cache/controllers/device-controller.js";
import { typeOfPlan } from "../derivations/unification-plan.js";
import { entryAt, goalDeclared, sectionsOf, type TEntry, type TEntrySources, type TSection, type TSharedNode, unificationGraphOf } from "../derivations/unification-entries.js";
import { unificationKeeping, unificationReads } from "../derivations/unification-read.js";
import { COLUMN_PARAM } from "../domains/route.js";
import { catalog } from "./catalog-controller.js";
import { hasConduit } from "./conduit-controller.js";
import { LoadController } from "./load-controller.js";
import { pageWindow } from "./page-window-controller.js";
import { paneOfEntry } from "./pane-controller.js";
import { unificationRead } from "./read-controller.js";
import { findDomain, heldDeclaredStepsOf, persistedTypeOf, statesReads } from "./registry-controller.js";
import { route } from "./route-controller.js";
import { TypeChangesController } from "./type-changes-controller.js";

const NO_TYPES: ReadonlySet<string> = new Set();

/** The plan the address names: the last of the panes it opens that is an entry's column, or undefined where it opens none. A render that reads it draws
 *  again as the route changes. */
export const openPlan = (): string | undefined =>
	route()
		[COLUMN_PARAM].map(paneOfEntry)
		.flatMap((pane) => (pane.paneType === "path" ? [pane.plan] : []))
		.at(-1);

/** The graph of a unification and the sections that hold its entries, with the unification and the steps they were derived from. */
type TDerived = {
	readonly from: readonly [TUnification, readonly TStepDefinition[]];
	readonly entries: readonly TEntry[];
	readonly byAddress: ReadonlyMap<string, TEntry>;
	readonly sections: readonly TSection[];
	readonly shared: ReadonlyMap<string, TSharedNode>;
};

export class UnificationController extends LoadController<TUnification> {
	/** `asOf` returns the step the view shows the unification as of, or undefined for the unification as it is now, over the facts of the page's window of time. */
	constructor(host: ReactiveControllerHost, asOf: () => string | undefined) {
		// C-DECISION: a replay at a step takes no window, which a step refuses beside `as of`, so the page's window doesn't narrow it.
		const takesWindow = (): boolean => asOf() === undefined;
		const reads = async (signal: AbortSignal) => {
			statesReads(signal, (persisted) => unificationReads([], persisted));
			const read = await unificationRead(asOf(), takesWindow() ? pageWindow() : undefined, signal);
			return read.ok ? { ok: true as const, value: this.#noted(read.value) } : read;
		};
		super(host, reads, undefined, takesWindow);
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

	/** What the entries read of the page beside the unification. */
	#sources(): TEntrySources {
		return { typeOf: persistedTypeOf, declaredOf: findDomain, steps: heldDeclaredStepsOf() };
	}

	/** The entries of the unification as last derived, and what they were derived from. */
	#derived: TDerived | undefined;

	/** Derives the entries again where the unification, or the steps the page holds, changed. */
	#derive(): Omit<TDerived, "from"> {
		const { page } = this;
		if (page === undefined) return { entries: [], byAddress: new Map(), sections: [], shared: new Map() };
		const { steps } = this.#sources();
		if (this.#derived === undefined || this.#derived.from[0] !== page || this.#derived.from[1] !== steps) {
			const { entries, shared } = unificationGraphOf(page, this.#sources());
			this.#derived = {
				from: [page, steps],
				entries,
				byAddress: new Map(entries.map((entry) => [entry.address, entry])),
				sections: sectionsOf(entries),
				shared: new Map(shared.map((node) => [node.address, node])),
			};
		}
		return this.#derived;
	}

	/** The entries of the unification the view shows, none before it is read. */
	get entries(): readonly TEntry[] {
		return this.#derive().entries;
	}

	/** The sections that hold the entries. */
	get sections(): readonly TSection[] {
		return this.#derive().sections;
	}

	/** The entry of an outcome that steps lead to, as the unification states it. A goal it was read before is stated by its declaration, and a criterion it was read before has no entry. */
	outcomeOf(outcome: TReachedOutcome): TEntry | undefined {
		const { entries, byAddress } = this.#derive();
		return byAddress.get(outcomeAddress(outcome)) ?? (outcome.kind === OUTCOME.domain ? goalDeclared(outcome.domain, entries, this.#sources()) : undefined);
	}

	/** The name of a domain: its entry's where the unification lists it as a goal, else the type it persists as. */
	nameOf(domain: string): string {
		return this.#derive().byAddress.get(domain)?.name ?? persistedTypeOf(domain);
	}

	/** The entry that `plan` names, or undefined where it names none. */
	entryAt(plan: string | undefined): TEntry | undefined {
		return plan === undefined ? undefined : entryAt(this.entries, plan, persistedTypeOf, typeOfPlan);
	}

	/** The entry at `address`, by itself. */
	entryOf(address: string): TEntry | undefined {
		return this.#derive().byAddress.get(address);
	}

	/** The nodes of the unification that aren't entries, by their addresses. */
	get shared(): ReadonlyMap<string, TSharedNode> {
		return this.#derive().shared;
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
		const { persisted } = catalog().concerns;
		return this.running ? new Set(Object.keys(persisted)) : unificationReads(this.page?.requirementClasses ?? [], persisted);
	}
}
