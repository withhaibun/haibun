/**
 * The ports of actuality: the clock that times its events and its records, the source of the features it executes, and the
 * prover that proves every step.
 */
import type { TRunPolicyConfig } from "../../run-policy/domains/run-policy.js";
import type { TFeature, TFeaturesBackgrounds } from "./domains/actuality.js";
import type { TBase, TWorld } from "./domains/world.js";
import type { DispatchContext } from "./pipelines/step-dispatch.js";
import type { TFeatureStep } from "../steps/domains/stepper.js";
import type { TActionResult, TStepResult } from "../domains/protocol.js";
import type { TExceeding, TPermission } from "../domains/actions.js";
import type { TIndividualAddress } from "../domains/typed-links.js";
import type { TRecordName } from "../records/domains/unit.js";
import type { TRecordReader } from "../records/pipelines/record-reads.js";
import type { TRegisteredDomain } from "../domains/resources.js";
import type { TStaleRecordsPorts } from "../records/pipelines/stale-reads.js";
import type { TAssumedClaim } from "../records/domains/claim.js";
import type { TContractCall, TContractChecked, TContractChecking } from "../steps/domains/contract.js";

/** The time of an event or a record in milliseconds since the epoch, a wait of a number of milliseconds, and a task after a
 *  number of milliseconds, which the returned function cancels. A task that doesn't hold the process lets it exit first. */
export type TClock = { now: () => number; wait: (ms: number) => Promise<void>; after: (ms: number, task: () => void, holdsProcess: boolean) => () => void };

/** Builds the ports of the read of what a record's read states beside its fields, its staleness and its held correction to the call in
 *  force, over `store`, whose types `domains` declare. The records' composition root builds them, since the read reads whether a flagged
 *  record was written again as the instance. */
export type TRecordStatesPorts = (store: TRecordReader, domains: Readonly<Record<string, TRegisteredDomain>>) => TStaleRecordsPorts;

/** How a feature source refuses a base that doesn't hold a feature or a background. */
export const BASE_WITHOUT_FEATURES = "doesn't hold a feature or a background";

/** The features and the backgrounds of a set of bases. A feature filter selects the features, and a run policy selects
 *  the directories a run may read; the backgrounds are read whatever the filter. */
export type TFeatureSource = {
	collect: (bases: TBase, featureFilter: string[] | undefined, policyConfig: TRunPolicyConfig | undefined) => Promise<TFeaturesBackgrounds>;
	/** The backgrounds each base holds, apart from its features, as a run of statements reads them. */
	backgrounds: (bases: TBase, policyConfig: TRunPolicyConfig | undefined) => Promise<TFeature[]>;
};

/** The claims about an assumed step's records, and the checks they read, each as `checkN3` states it. */
export type TAssumedClaims = { readonly claims: readonly TAssumedClaim[]; readonly checks: readonly string[] };

/** The logic engine's entry. Every surface proves a step through it: a feature's line, a statement a step states, and a call
 *  a transport carries. The prover evaluates the step's formal reading, dispatches each call the proof needs, writes the
 *  proof's records and returns the step's result with its verdict. It also proves a permission's containment in its bound, on
 *  which a statement under a capability and a narrowed statement rest. A stepper of the configuration supplies it. */
export type TProver = {
	prove: (ctx: DispatchContext, featureStep: TFeatureStep) => Promise<TStepResult>;
	/** Proves the statements a step states, in order, as one proof under the step's record, and returns the result of the first
	 *  that isn't proved, or of the last. `targetHostId` names the host whose steps prove them, where another host does. */
	proveStatements: (ctx: DispatchContext, parent: TFeatureStep, statements: TFeatureStep[], targetHostId?: number) => Promise<TActionResult>;
	/** Returns what `candidate` holds beyond `bound`, which is empty where the bound contains it. */
	exceeding: (candidate: TPermission, bound: TPermission) => Promise<TExceeding[]>;
	/** Checks a call against statements of its step's contract, over the one rule set the prover generated from the relations of
	 *  every contract as the steps loaded, and the records the call's arguments name, read from the world's store. Returns each
	 *  statement's verdict, and EYE's proof of the check where one isn't proved. */
	checkContract: (world: TWorld, checking: TContractChecking, call: TContractCall) => Promise<TContractChecked>;
	/** Returns the records the ontology entails as members of a class expression, read from the world's store. */
	entailed: (world: TWorld, expression: string) => Promise<TEntailed>;
	/** Returns the claims about the records `written` names, which a step whose products are assumed wrote: whether each record's
	 *  facts contradict a disjointness the ontology states, and each record of the store the ontology entails is the same
	 *  individual, with each proof, and the checks the claims read, as `checkN3` states each, which the step's record holds. */
	assumedClaims: (world: TWorld, written: readonly TRecordName[]) => Promise<TAssumedClaims>;
};

/** The members a class expression entails, and the types whose reads stopped at the reasoning's ceiling, whose further
 *  records may hold more members. */
export type TEntailed = { members: TIndividualAddress[]; truncated: string[] };
