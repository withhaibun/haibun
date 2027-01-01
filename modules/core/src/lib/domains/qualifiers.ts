/**
 * The qualifiers: a step that wraps a statement and states one value of the call's context, which each step the statement holds reads.
 * Core declares each once, with its phrase, the domain of the value it states and what it provides, so a qualifier step takes its
 * pattern from here, no other step takes the qualifier's domain or restates its phrase, and a step that requires a qualifier is
 * refused as it loads where no qualifier of that name encloses it.
 */
import type { AccessLevel } from "./access-levels.js";
import type { TAsOf } from "./value-schemas.js";
import { AUTHORITY_STEPPER, HAIBUN_STEPPER } from "../steps/domains/stepper-names.js";
import {
	DOMAIN_ACCESS_LEVEL,
	DOMAIN_AS_OF,
	DOMAIN_REQUEST_BEARER,
	DOMAIN_CONFIRMED_ACTIONS,
	DOMAIN_HELD_ACTIONS,
	DOMAIN_HOST_ID,
	DOMAIN_SIGNING_KEY,
	DOMAIN_STATEMENT,
	DOMAIN_STORE_NAME,
	DOMAIN_WRITE_LEVEL,
} from "./domains.js";

/** A qualifier: the step that states it (`stepper` and `step`), its `phrase` as a line writes it, the `slot` that holds its value, the `domain` of that value, the slot
 *  that holds the statement it wraps, and the value of the call's context it provides. */
export type TQualifier = { stepper: string; step: string; phrase: string; slot: string; domain: string; statement: string; provides: string };

export const QUALIFIER = {
	asOf: {
		stepper: HAIBUN_STEPPER,
		step: "asOf",
		phrase: "as of",
		slot: "asOf",
		domain: DOMAIN_AS_OF,
		statement: "statement",
		provides: "the step of actuality its reads read at, or the time its comparisons read as the time of verification",
	},
	atAccess: {
		stepper: HAIBUN_STEPPER,
		step: "atAccess",
		phrase: "at access",
		slot: "accessLevel",
		domain: DOMAIN_WRITE_LEVEL,
		statement: "statement",
		provides: "the level each new record a step derives is stored at",
	},
	atStore: {
		stepper: HAIBUN_STEPPER,
		step: "atStore",
		phrase: "at store",
		slot: "store",
		domain: DOMAIN_STORE_NAME,
		statement: "statement",
		provides: "the store its steps run against",
	},
	onHost: {
		stepper: HAIBUN_STEPPER,
		step: "onHost",
		phrase: "on host",
		slot: "hostId",
		domain: DOMAIN_HOST_ID,
		statement: "statement",
		provides: "the host its steps are sent to",
	},
	holdingOnly: {
		stepper: AUTHORITY_STEPPER,
		step: "holdingOnly",
		phrase: "holding only",
		slot: "actions",
		domain: DOMAIN_HELD_ACTIONS,
		statement: "what",
		provides: "the actions its steps hold, of those the caller holds",
	},
	confirming: {
		stepper: AUTHORITY_STEPPER,
		step: "confirming",
		phrase: "confirming",
		slot: "actions",
		domain: DOMAIN_CONFIRMED_ACTIONS,
		statement: "statement",
		provides: "the actions its steps take only as the call of a granted change request that a person attests",
	},
	readingAt: {
		stepper: AUTHORITY_STEPPER,
		step: "readingAt",
		phrase: "reading at",
		slot: "level",
		domain: DOMAIN_ACCESS_LEVEL,
		statement: "statement",
		provides: "the level its steps read at most, of those the caller reads",
	},
	signingAs: {
		stepper: AUTHORITY_STEPPER,
		step: "signingAs",
		phrase: "signing as",
		slot: "key",
		domain: DOMAIN_SIGNING_KEY,
		statement: "statement",
		provides: "the held key its requests to other hosts are signed with",
	},
	bearing: {
		stepper: HAIBUN_STEPPER,
		step: "bearing",
		phrase: "bearing",
		slot: "token",
		domain: DOMAIN_REQUEST_BEARER,
		statement: "statement",
		provides: "the bearer token each HTTP request its steps make sends",
	},
} as const satisfies Record<string, TQualifier>;

export type TQualifierName = keyof typeof QUALIFIER;

/** The value a call holds of each qualifier stated around it. A qualifier that isn't among them limits what the call may do or read, or sends its statement to another host. */
export type TQualifiedBy = { asOf?: TAsOf; atAccess?: AccessLevel; atStore?: string; signingAs?: string; bearing?: string };

/** A qualifier a step may require: one whose value the call in force holds, so dispatch reads whether the call states it. */
export type TRequirableQualifier = keyof TQualifiedBy;

/** The pattern of a qualifier's step: its phrase, the slot of its value in its domain, and the slot of the statement it wraps. */
export const qualifierPattern = <Q extends TQualifier>({
	phrase,
	slot,
	domain,
	statement,
}: Q): `${Q["phrase"]} {${Q["slot"]}: ${Q["domain"]}}, {${Q["statement"]}: ${typeof DOMAIN_STATEMENT}}` => `${phrase} {${slot}: ${domain}}, {${statement}: ${DOMAIN_STATEMENT}}`;
