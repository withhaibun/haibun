/**
 * What a reference to a record reads as where nothing names the record. An id a person wrote reads as it is. A step's id reads as the step's path and when its actuality
 * began. An id that is a digest or a URN reads as the record's type and the part of the id that tells it apart, short, as a commit is read. The whole id is
 * the reference's title.
 */
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { actualityOf, formatSeqPath, parseRecordName } from "@haibun/core/lib/seq-path.js";
import { segmentText } from "@haibun/core/lib/domains/web-address.js";
import { formatInstant, readerZone } from "./time-format.js";

/** The URN of a namespace, whose name says nothing of the record, and a digest under RFC 6920, whose first characters tell it apart. */
const URN_NAMESPACE = /^urn:[^:]+:/;
const DIGEST = /ni:\/\/\/[\w-]+;([\w-]{8})[\w-]*/g;

/** Returns the step a fact's id, or the id of a step's record, names, in words, or undefined where the id names none. */
export function stepSaid(id: string): string | undefined {
	const [named = "", field] = id.split("#");
	const step = parseRecordName(named);
	if (step === undefined) return undefined;
	const began = formatInstant(new Date(Number(actualityOf(step.actuality))).toISOString(), new Date(), readerZone());
	return `step ${formatSeqPath(step.path)} of ${began}${field === undefined ? "" : `, ${field}`}`;
}

/** Returns what a reference to the record at `address` reads as. */
// C-DECISION: a record without a name reads as its type and the start of its digest, since its time isn't on the page and two records of one type need names apart.
export function recordSaid({ persistedAs, id }: TIndividualAddress): string {
	const said = id.replace(DIGEST, "$1");
	if (URN_NAMESPACE.test(id)) {
		const named = said.replace(URN_NAMESPACE, "");
		return `${persistedAs} ${segmentText(named) ?? named}`;
	}
	return stepSaid(id) ?? (said === id ? id : `${persistedAs} ${said}`);
}

/** Returns what a fact reads as: the step that produced it, or its id where the id names none. */
export const factSaid = (id: string): string => stepSaid(id) ?? id;
