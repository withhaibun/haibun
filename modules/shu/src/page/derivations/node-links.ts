/**
 * What a press on a node of a projected graph opens, by what the node stands for. One table states each kind of node with its target, so a kind that is added without one doesn't compile, and
 * a projection takes each node's link from the table.
 */
import type { TFeatureEntry } from "@haibun/core/lib/domains/goal-resolution.js";
import type { TIndividualAddress } from "@haibun/core/lib/domains/references.js";
import { producingStepRecord } from "@haibun/core/lib/seq-path.js";
import type { TNodeLink, TStepForm } from "../domains/graph.js";
import { featureAddress } from "./feature-address.js";
import { paneHref } from "./pane-kinds.js";

/** What names a node of each kind. */
// C-DECISION: a node stands for a record whatever the record's type, so a capability, a credential and a record the graph refers to without holding it are records here. A kind for each type
// would be a branch for each type, and a type a site declares would have none.
export type TNodeNames = {
	/** The step, with the arguments its form starts with. */
	step: TStepForm;
	/** The step that takes the argument, whose form a reader supplies it in. */
	argument: TStepForm;
	/** The id of the fact. */
	fact: string;
	record: TIndividualAddress;
	/** The address of a requirement, a test case, a waypoint or a watched statement. */
	criterion: string;
	feature: Pick<TFeatureEntry, "path" | "declaration">;
	/** The domain whose paths the graph draws. */
	goal: string;
	domain: string;
	composite: string;
	/** The domain the field accepts. */
	field: string;
};

/** What the page holds that a target reads: the domains the Unification view lists a goal of, the type each domain persists as, and the type a step's record is shown as. */
export type TLinkSite = { readonly goals: ReadonlySet<string>; readonly typeOf: (domain: string) => string; readonly stepShownAs: () => string };
export type TNodeTargets = { readonly [K in keyof TNodeNames]: (named: TNodeNames[K], site: TLinkSite) => TNodeLink };

/** The address of the column of the unification's entry at `address`: a criterion's address, or a goal's domain. */
export const entryHref = (address: string): string => paneHref({ paneType: "path", plan: address });
const recordLink = (address: TIndividualAddress): TNodeLink => ({ href: paneHref({ paneType: "entity", ...address }) });
const typeLink = (domain: string, { typeOf }: TLinkSite): TNodeLink => ({ href: paneHref({ paneType: "type", persistedAs: typeOf(domain) }) });
/** A domain's goal, or its type's view where it is no goal. */
const domainLink = (domain: string, site: TLinkSite): TNodeLink => (site.goals.has(domain) ? { href: entryHref(domain) } : typeLink(domain, site));

export const NODE_TARGETS: TNodeTargets = {
	step: (form) => form,
	// C-DECISION: an argument leads to the form of the step that takes it, where the reader supplies it, and not to its domain's view.
	argument: (taker) => taker,
	fact: (factId, { stepShownAs }) => recordLink({ persistedAs: stepShownAs(), id: producingStepRecord(factId) }),
	record: recordLink,
	criterion: (address) => ({ href: entryHref(address) }),
	// A feature whose file no package holds has no source to open, so it leads to the record of its waypoints.
	feature: ({ path, declaration }) => (declaration === null ? recordLink(featureAddress(path)) : { source: declaration }),
	// C-DECISION: the goal leads to its type's view, since its entry of the Unification view is where a reader opens its graph from.
	goal: typeLink,
	domain: domainLink,
	composite: domainLink,
	field: domainLink,
};

/** Returns what a press on the node of the kind `stands` that `named` names opens. */
export type TNodeLinks = <K extends keyof TNodeNames>(stands: K, named: TNodeNames[K]) => TNodeLink;
export const nodeLinks =
	(site: TLinkSite): TNodeLinks =>
	(stands, named) =>
		NODE_TARGETS[stands](named, site);
