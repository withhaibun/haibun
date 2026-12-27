/**
 * A config's evidence as a repository's store of records holds it and a handoff carries it between processes: the class of machine and
 * the conditions that key it, and each feature's record from the actuality that last ran it.
 */
import * as z from "zod";
import { earlDomainDefinitions } from "../../domains/earl.js";
import { ExternalSchema, FeatureTraceSchema, type TFeatureTrace } from "./feature-trace.js";
import { influenceDomainDefinition } from "../../records/domains/influence.js";
import { seqPathDomainDefinition } from "./seq-path.js";
import { TRACE_RECORD_DOMAINS } from "./trace-records.js";

/** The types of the records of a config's evidence: the levels of actuality, their traces' records, and the test subjects and assertions they name. */
export const EVIDENCE_DEFINITIONS = [seqPathDomainDefinition, influenceDomainDefinition, ...TRACE_RECORD_DOMAINS, ...earlDomainDefinitions];

/** The class of a machine and the digest of the conditions an actuality ran under, which key a config's evidence. */
export type TEvidenceKey = { machine: string; conditions: string };

/** The class of a machine and the test subject of a config, which key the one trace the store keeps of each of the config's features. */
export type TTraceKey = { machine: string; config: string };

/** A feature's level record as a later record of the feature names it: its id and the feature's path. */
export type TTracedLevel = { id: string; path: string };

/** A file's features as the actuality that last ran them recorded them: their trace, the name of each, how it ended, how many steps ended within it, and how long it took. */
export type TRecordedFeature = { trace: TFeatureTrace; names: readonly string[]; status: string; steps: number; tookMs: number };

/** A config's evidence as the store holds it, as a handoff carries it between processes: each feature's record from the actuality that last
 *  ran it, the latest actuality's first, each in the order its actuality ran them; the latest actuality's outcome, the instant it ended, its
 *  digests, and the digest of each directory outside the repository that it left, where its launcher stated them. */
export const RecordedEvidenceSchema = z
	.object({
		features: z.array(z.object({ trace: FeatureTraceSchema, names: z.array(z.string()), status: z.string(), steps: z.number().int(), tookMs: z.number() }).strict()),
		outcome: z.string(),
		age: z.number(),
		digest: z.string(),
		external: ExternalSchema.optional(),
	})
	.strict();
export type TRecordedEvidence = Omit<z.infer<typeof RecordedEvidenceSchema>, "features"> & { features: readonly TRecordedFeature[] };
