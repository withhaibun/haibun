/**
 * The verdict of a statement about records. A statement about a record that the instance doesn't hold, such as one whose id is mistyped, isn't
 * judged, so its verdict is unknown and its negation proves nothing. A check that states that a record is held is refuted where it isn't. A statement that no record a caller
 * reads makes true is refuted for a caller that reads every record, and unknown for any other.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { VERDICT, verdictOf, type TActionResult, type TStepArgs } from "../../domains/protocol.js";
import { DOMAIN_INDIVIDUAL_ADDRESS, IndividualAddressSchema, unheldRefusal } from "../../domains/references.js";
import { normalizeDomainKey, persistedDomainOf, refTargetOf } from "../../domains/domains.js";
import { Access, AccessQuery } from "../../domains/access-levels.js";
import { readAction } from "../../domains/actions.js";
import { accessBound, callReadsEveryRecord } from "../../domains/capability-context.js";
import { readableBy } from "../../domains/readable.js";
import { EXCEEDED_BOUND } from "../../domains/refusal.js";
import { isPersisted } from "../../domains/resources.js";
import { REFUSAL_CAUSE, type TCausedRefusal } from "../../domains/refusal-terms.js";
import { curieOf, type TRecordName } from "../../records/domains/unit.js";
import { recordsNamed } from "../../records/pipelines/record-reads.js";
import { refusedResult, requestRemedy } from "../../transport/domains/rpc-wire.js";
import type { TWorld } from "../../actuality/domains/world.js";
import { stepParts } from "../domains/phrase.js";
import type { TStepperStep } from "../domains/stepper.js";

/** The records that a statement and each statement within it name, by their type and id, which each statement that encloses it names too. */
export class StatedRecords {
	private static readonly stating = new AsyncLocalStorage<StatedRecords>();
	private readonly names = new Map<string, TRecordName>();
	private constructor(
		private readonly world: TWorld,
		private readonly enclosing: StatedRecords | undefined,
	) {}

	/** Runs the proof of one statement in `world`, with the records it and the statements within it name. */
	static within<T>(world: TWorld, prove: (records: StatedRecords) => Promise<T>): Promise<T> {
		const records = new StatedRecords(world, StatedRecords.stating.getStore());
		return StatedRecords.stating.run(records, () => prove(records));
	}

	/** Names the records that a call of `step` with `args` states something about: each by its address, by a reference to its type, or by its id beside its type. */
	nameIn(step: TStepperStep, args: TStepArgs): void {
		const { domains } = this.world;
		for (const { name, domain } of stepParts(step)) {
			const registered = domains[normalizeDomainKey(domain)];
			const address = IndividualAddressSchema.partial({ persistedAs: true }).safeParse(args[name]);
			if (registered === undefined || !address.success) continue;
			const { id, persistedAs } = address.data;
			const target = refTargetOf(registered, domains);
			const topology = target === undefined ? undefined : domains[target]?.topology;
			const label = normalizeDomainKey(domain) === DOMAIN_INDIVIDUAL_ADDRESS ? persistedAs : isPersisted(topology) ? topology.persistedAs : undefined;
			if (label !== undefined) this.add({ label, id });
		}
		for (const [idParameter, typeParameter] of Object.entries(step.recordIds === undefined ? {} : step.recordIds)) {
			const [id, label] = [args[idParameter], args[typeParameter]];
			if (typeof id === "string" && typeof label === "string") this.add({ label, id });
		}
	}

	/** Returns a statement's result as the records it names, and those `read` within it, allow: a refuted one is unknown where a record isn't held for the
	 *  caller. The store is read for a refuted statement alone, at the caller's level, so a record above that level reads as one that doesn't exist. */
	async judged(result: TActionResult, read: readonly TRecordName[] = []): Promise<TActionResult> {
		const named = [...read, ...this.names.values()];
		if (named.length === 0 || verdictOf(result) !== VERDICT.refuted) return result;
		const held = await recordsNamed(this.world.shared.getStore(), named, AccessQuery.all);
		const unheld = named.find((name) => !held.has(curieOf(name)));
		return unheld === undefined ? result : refusedResult(unheldRefusal(unheld));
	}

	private add(name: TRecordName): void {
		if (judgedByRecord(this.world.domains, name)) this.names.set(curieOf(name), name);
		this.enclosing?.add(name);
	}
}

/** The refusal of a statement that a record its caller can't read could decide: by the levels the caller reads, which are the same whether or not there is such a record. */
export const unreadRefusal = (): TCausedRefusal => ({
	refused: { cause: REFUSAL_CAUSE.exceeds, bound: EXCEEDED_BOUND.accessLevel, stated: Access.private, held: readableBy(accessBound(), AccessQuery.all).whole.join(", ") },
	remedy: requestRemedy(readAction(Access.private)),
});

/** Returns a result whose statement is refuted because the caller read no record that makes it true, as what the caller reads allows: for a caller that doesn't read every record it is
 *  unknown. A check that a record is held keeps the cause that its caller doesn't hold it. */
export function judgedByRead(result: TActionResult): TActionResult {
	if (result.ok || verdictOf(result) !== VERDICT.refuted || callReadsEveryRecord()) return result;
	return findsUnheld(result) ? { ...result, verdict: VERDICT.unknown } : refusedResult(unreadRefusal());
}

/** Whether a check found that a record isn't held, and states so, as `get {label} {id}` does. */
export const findsUnheld = (result: TActionResult): boolean => !result.ok && result.refused?.cause === REFUSAL_CAUSE.unheld && verdictOf(result) === VERDICT.refuted;

/** Whether a statement about the record `name` is judged by the store's record of it. */
// C-DECISION: a statement about a record whose id is an address outside the store, such as a principal's did, is judged by what the address
// names, whether or not the store holds a record of it.
export const judgedByRecord = (domains: TWorld["domains"], { label }: TRecordName): boolean => persistedDomainOf(domains, label)?.topology.idScheme === undefined;
