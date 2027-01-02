/** A stage of what a view waits for: a load of the page, a call of a turn, or a step under way. */
import { STATUS } from "@haibun/core/lib/domains/protocol.js";

/** What a stage is at: it waits, it is under way, it ended, or it failed. */
export const STAGE_STATUS = { pending: STATUS.pending, running: STATUS.running, completed: STATUS.completed, failed: STATUS.failed } as const;
export type TStageStatus = (typeof STAGE_STATUS)[keyof typeof STAGE_STATUS];

/** A stage: what it does, such as the step it calls, the words that state it where that is a name that a reader doesn't read, why it is made, the values it is made with, where it is, the stages it waited for, and how long it has lasted in milliseconds, where that is measured. */
export type TStage = {
	readonly what: string;
	readonly said?: string;
	readonly why?: string;
	readonly params?: Readonly<Record<string, unknown>> | undefined;
	readonly status: TStageStatus;
	readonly after: readonly string[];
	readonly lasted?: number;
};

/** The words of the loads that every read of the page waits for. */
export const LOAD_SAID = { permissions: "your permissions", steps: "the steps you can use" } as const;

/** What a stage's mark says of it, which a reader who points at it and one who hears it are told alike. */
export const STAGE_SAID: Readonly<Record<TStageStatus, string>> = {
	[STAGE_STATUS.pending]: "waits",
	[STAGE_STATUS.running]: "under way",
	[STAGE_STATUS.completed]: "done",
	[STAGE_STATUS.failed]: "failed",
};
