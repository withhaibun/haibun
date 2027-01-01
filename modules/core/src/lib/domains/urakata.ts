/**
 * The declarations of urakata, the steps that run outside the feature flow: the record of a registered ticker, its id's domain,
 * and the ticker and registry a stepper implements and reads.
 */
import { MAKER } from "./domain-topology.js";
import { MADE_HERE } from "./record-identity.js";
import * as z from "zod";
import { NameSchema } from "./domains.js";
import { RECORDED_STATUS, type TSeqPath } from "./protocol.js";
import {
	Access,
	CLASS_LABEL,
	GeneratedAtTimeSchema,
	LinkRelations,
	PRINCIPAL_LABEL,
	PROPERTY_HOLDS,
	SEQ_PATH_LABEL,
	PersistedVertexSchema,
	type TDomainDefinition,
} from "./resources.js";
import { ENDED_BY_FIELD, ACTUALITY_FIELD } from "../actuality/domains/seq-path.js";
import { declareDomain } from "./declared-at.js";

export const URAKATA = "urakata";
export const URAKATA_ID_DOMAIN = "urakata-id";
/** Persisted label for a task's transition record. Individuals are upserted by id, so one row reflects the latest transition. The event stream holds the history. */
export const URAKATA_LABEL = "Urakata";
/** The level of every urakata record: the instance's own task. */
export const URAKATA_LEVEL = Access.confidential;

export const UrakataSchema = PersistedVertexSchema.extend({
	id: z.string(),
	description: z.string(),
	/** The actuality instance (world.tag.key) that ran this task. A persisted row from another instance is never running. */
	[ACTUALITY_FIELD]: z.string(),
	/** The path under which each tick runs, where the record of the ticker's work is. The step that started the ticker is the record's `wasGeneratedBy`. */
	seqPath: z.array(z.number()),
	startedAt: z.string(),
	lastTickAt: z.string().optional(),
	tickIndex: z.number(),
	errorCount: z.number(),
	/** How the task stands: running from its registration, stopped where stop() stopped it, and interrupted where its process
	 *  ended first, which the next start of the store states. */
	actionStatus: z.enum(RECORDED_STATUS),
	/** stop() sets it when the task stops cleanly. A process that exits without a clean stop leaves it unset, and the next start
	 *  of the store sets it to the latest time a record of that process states. */
	stoppedAt: z.string().optional(),
	/** The record of the start-up step that ended the task as interrupted. */
	[ENDED_BY_FIELD]: z.string().optional(),
	/** The identity of the caller that started the task, where the caller proved one. Each tick acts as that identity. */
	startedBy: z.string().optional(),
	/** The actions each tick holds. */
	holds: z.array(z.string()),
	/** The types of the records the task writes, attempts or removes. */
	targetCollection: z.array(z.string()),
	/** The reason the task stopped after its starting authority lapsed. A caller's stop doesn't set it. */
	stopReason: z.string().optional(),
	/** The universal record-time field every persisted type carries. */
	generatedAtTime: GeneratedAtTimeSchema,
});
export type TUrakata = z.infer<typeof UrakataSchema>;

/** The domain of a registered ticker's id. A stepper registers tickers at runtime, so the definition doesn't list the ids. */
declare module "./domains.js" {
	interface DomainTypes {
		[URAKATA_ID_DOMAIN]: z.output<typeof NameSchema>;
	}
}
export const urakataIdDomainDefinition: TDomainDefinition = declareDomain({
	selectors: [URAKATA_ID_DOMAIN],
	schema: NameSchema,
	description: "Active urakata id (registered ticker)",
});

/**
 * The persisted Urakata type: a task's lifecycle facts, queryable like any other individual. `actuality` is a CONTEXT
 * facet so "what ran in instance E" is a stored query; the numeric counts derive their own columns. The task's status and
 * its stoppedAt state how it stands; a start-up reads the records whose process ended before they stopped by the column of
 * stoppedAt, and ends each as interrupted.
 */
const DOMAIN_URAKATA_TASK = "urakata-task";
export const urakataTaskDomainDefinition: TDomainDefinition = declareDomain({
	noun: { singular: "ticker", plural: "tickers" },
	selectors: [DOMAIN_URAKATA_TASK],
	schema: UrakataSchema,
	description:
		"A background task (ticker) started in a run: what it is, which run instance it ran in, when it started, its tick and error counts, and when it was cleanly stopped.",
	topology: {
		persistedAs: URAKATA_LABEL,
		identity: MADE_HERE,
		writtenByEngine: true,
		accessLevel: URAKATA_LEVEL,
		id: "id",
		instrumentation: true,
		countedBy: ["actionStatus", ACTUALITY_FIELD],
		properties: {
			id: LinkRelations.IDENTIFIER.rel,
			description: LinkRelations.NAME.rel,
			[ACTUALITY_FIELD]: LinkRelations.CONTEXT.rel,
			seqPath: { rel: LinkRelations.SEQ_PATH.rel, holds: PROPERTY_HOLDS.unlinkedId },
			startedAt: LinkRelations.STARTED_AT_TIME.rel,
			lastTickAt: LinkRelations.UPDATED.rel,
			tickIndex: LinkRelations.TAG.rel,
			errorCount: LinkRelations.TAG.rel,
			actionStatus: LinkRelations.ACTION_STATUS.rel,
			stoppedAt: LinkRelations.ENDED_AT_TIME.rel,
			holds: LinkRelations.ALLOWED_ACTION.rel,
			stopReason: LinkRelations.OUTCOME_REASON.rel,
		},
		// The store may not hold the starter's record, and it holds the steps' records for a time of their own.
		edges: {
			[ENDED_BY_FIELD]: { rel: LinkRelations.WAS_ENDED_BY.rel, range: SEQ_PATH_LABEL, reference: true },
			startedBy: { rel: LinkRelations.PERFORMED_BY.rel, range: PRINCIPAL_LABEL, reference: true, maker: MAKER.signer },
			targetCollection: { rel: LinkRelations.TARGET_COLLECTION.rel, range: CLASS_LABEL, reference: true },
		},
		sortColumns: { stoppedAt: "TIMESTAMPTZ" },
	},
});

export interface IUrakataTicker {
	readonly id: string;
	readonly description: string;
	/** The types of the records each tick writes, attempts or removes: persisted types the world declares, or its instrumentation types.
	 *  The registry resolves them as it registers the ticker. */
	readonly targetCollection: TTargetCollection;
	readonly intervalMs: number;
	readonly tickTimeoutMs?: number;
	readonly keepAlive?: boolean;
	/**
	 * The actions each tick holds. The registry grants a tick these actions and doesn't grant others. The step that starts
	 * the ticker must hold every one of them, so a ticker never does more than its starter can.
	 */
	readonly needs: readonly string[];
	/** The signal aborts when the tick exceeds tickTimeoutMs or the task stops. A tick must return promptly once the signal aborts, because the registry awaits its settlement. */
	tick(ctx: { seqPath: TSeqPath; tickIndex: number; signal: AbortSignal }): void | Promise<void>;
}

export interface IUrakataRegistry {
	register(spec: IUrakataTicker): TUrakata;
	list(): readonly TUrakata[];
	get(id: string): TUrakata;
	/** Each urakata that doesn't tick as it was started to, with why: its latest tick failed, or it stopped for a reason that no step gave. */
	failures(): readonly string[];
	stop(id: string): Promise<void>;
	forget(id: string): Promise<void>;
	stopAll(): Promise<void>;
}

/** The types of a declared ticker's records where they are each type whose ended records are removed: each type that records actuality
 *  itself, its instrumentation, and each type that declares its retention by status. */
export const RETAINED_TYPES = "retained types";
/** The types of the records a declared ticker writes, attempts or removes: persisted types it names, or the retained types. */
export type TTargetCollection = readonly string[] | typeof RETAINED_TYPES;

/** What a declared ticker runs with, which reads what its stepper opens as a feature starts. */
export type TTickerRun = Pick<IUrakataTicker, "intervalMs" | "tickTimeoutMs" | "keepAlive" | "needs" | "tick">;

/** A ticker a stepper states in its concerns: its id, what it is, the types of its records, whether actuality's options start it, and
 *  its run, which reads what the stepper opens as a feature starts. The stepper that owns the registry registers each one whose options
 *  start it, once each stepper's startFeature has returned. */
export type TTickerDeclaration = {
	readonly id: string;
	readonly description: string;
	readonly targetCollection: TTargetCollection;
	readonly startsIn: () => boolean;
	readonly run: () => TTickerRun;
};

/** Marker interface for the stepper that owns the urakata registry. It has the form of IHasCycles and IHasOptions. */
export interface IHasUrakata {
	urakata(): IUrakataRegistry;
}

/** Whether `stepper` owns the urakata registry. */
export const ownsUrakata = (stepper: object): stepper is IHasUrakata => URAKATA in stepper && typeof (stepper as Record<string, unknown>)[URAKATA] === "function";
