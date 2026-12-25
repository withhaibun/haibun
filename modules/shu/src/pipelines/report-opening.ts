/** Where a feature's standalone report opens, as the calls of the feature stated it. */
import { accessBound, callConfinement } from "@haibun/core/lib/domains/capability-context.js";
import { isReadable, readableBy } from "@haibun/core/lib/domains/readable.js";
import { AccessQuery, type AccessLevel } from "@haibun/core/lib/domains/resources.js";

/** What a call states of where a report opens: the hash actuality's page held, the page address a navigation step opened, as a hash, and
 *  the type a graph query named. */
export const OPENS_AT = { pageHash: "pageHash", openedAddress: "openedAddress", queriedLabel: "queriedLabel" } as const;
type TOpensAt = (typeof OPENS_AT)[keyof typeof OPENS_AT];

/** Holds the last value of each kind that the calls of each level and audience stated. An address and a type can name a record, so a report
 *  opens at the last one that its writer reads, by the rule each read of records applies. */
export class ReportOpening {
	/** What the calls stated, the latest first. */
	private stated: readonly { kind: TOpensAt; value: string; level: AccessLevel | undefined; audience: string | undefined }[] = [];

	/** Holds `value`, which the call in force stated at `level`. An undefined value isn't a statement. */
	state(kind: TOpensAt, value: string | undefined, level: AccessLevel | undefined): void {
		if (value === undefined) return;
		const { audience } = callConfinement();
		this.stated = [{ kind, value, level, audience }, ...this.stated.filter((one) => one.kind !== kind || one.level !== level || one.audience !== audience)];
	}

	/** Returns the last value of `kind` that the call in force reads, or undefined where it reads none. */
	last(kind: TOpensAt): string | undefined {
		const bound = accessBound();
		const readable = readableBy(bound, AccessQuery.all);
		return this.stated.find((one) => one.kind === kind && isReadable(readable, one, () => one.audience === bound.audience))?.value;
	}
}
