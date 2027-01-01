/**
 * Reads which models took part in a record from the influences its store links it to (`RecordChanges`). A store states each link itself and keeps it as other writers change the record, so a
 * record that links none is one no model took part in.
 */
import { isAboveOutside, runReadingAsTheInstance } from "../../domains/capability-context.js";
import { AccessQuery, INFLUENCE_LABEL, LinkRelations, visibilityOf } from "../../domains/resources.js";
import { VERDICT } from "../../domains/protocol.js";
import { fieldsOfNode } from "../../steps/domains/quad-types.js";
import { DERIVATION_UNREAD, type TModelDerivation } from "../domains/individual-with-edges.js";
import { InfluenceSchema, type TInfluence } from "../domains/influence.js";
import { curieOf, referencedIds, type TRecordName } from "../domains/unit.js";
import { recordsNamed, type TRecordReader } from "./record-reads.js";

const LINKED = LinkRelations.QUALIFIED_INFLUENCE.rel;
const influenceName = (id: string): TRecordName => ({ label: INFLUENCE_LABEL, id });

/** The influences that the records of one store link. */
export class Influences {
	constructor(private readonly store: TRecordReader) {}

	/**
	 * Returns whether a model took part in each record of `names`, in the order of `names`, as the call in progress reads it: refuted where the record links no influence, proved by those the call
	 * reads, and otherwise unknown.
	 */
	// C-DECISION: an influence the call may not read, one the store doesn't hold and one that names no agent have one cause, and a record that links one beside an influence the call reads states the
	// latter alone, since another cause or a count would tell that the link is there.
	async of(names: readonly TRecordName[]): Promise<TModelDerivation[]> {
		const linked = await this.linkedBy(names);
		const held = await this.held(linked);
		return linked.map((ids) => {
			const influences = (ids ?? []).flatMap((id) => {
				const agent = held(id)?.agent;
				return agent === undefined ? [] : [{ id, agent }];
			});
			if (influences.length > 0) return { verdict: VERDICT.proved, influences };
			return ids?.length === 0 ? { verdict: VERDICT.refuted } : { verdict: VERDICT.unknown, unread: DERIVATION_UNREAD.unreadable };
		});
	}

	/** Whether a model's turn that reads above unrestricted took part in one of the records `names` names, or may have: a record the store doesn't hold, or an influence it doesn't hold, counts as one's. */
	async ofTurnAboveOutside(names: readonly TRecordName[]): Promise<boolean> {
		return (await this.eachAboveOutside(names)).includes(true);
	}

	/** Whether a model's turn that reads above unrestricted took part in each record of `names`, or may have, in the order of `names`, as `ofTurnAboveOutside` counts it. */
	eachAboveOutside(names: readonly TRecordName[]): Promise<boolean[]> {
		return runReadingAsTheInstance(async () => {
			const linked = await this.linkedBy(names);
			const held = await this.held(linked);
			return linked.map(
				(ids) => ids === undefined || ids.map(held).some((influence) => influence === undefined || isAboveOutside({ ceiling: visibilityOf(influence.accessLevel) })),
			);
		});
	}

	/** The ids of the influences that each record of `names` links, or undefined for a record the store doesn't hold. The instance reads them, since a call's own read leaves out a link to a record
	 *  the call may not read. */
	private async linkedBy(names: readonly TRecordName[]): Promise<(readonly string[] | undefined)[]> {
		const records = await runReadingAsTheInstance(() => recordsNamed(this.store, names, AccessQuery.all, [LINKED]));
		return names.map((name) => {
			const record = records.get(curieOf(name));
			return record === undefined ? undefined : referencedIds(record[LINKED]);
		});
	}

	/** The influences of `linked` that the call in progress reads, by their ids. */
	private async held(linked: readonly (readonly string[] | undefined)[]): Promise<(id: string) => TInfluence | undefined> {
		const ids = [...new Set(linked.flatMap((of) => of ?? []))];
		const read = await recordsNamed(this.store, ids.map(influenceName), AccessQuery.all);
		return (id) => {
			const record = read.get(curieOf(influenceName(id)));
			return record === undefined ? undefined : InfluenceSchema.parse(fieldsOfNode(record, InfluenceSchema));
		};
	}
}
